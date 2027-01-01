//! Google Drive REST client implementing `Provider`.

#[cfg(target_os = "ios")]
pub use super::gdrive_oauth::close_sign_in_page;
#[cfg(target_os = "android")]
pub use super::gdrive_oauth::set_in_front;
pub use super::gdrive_oauth::{authorize, cancel_sign_in};

use super::{
    gdrive_oauth::{explain, failure, http, random, TokenResponse, TOKEN_URL},
    layout::{Area, LEGACY_STATE_FILE, STATE_FILE, VERSION_FILE},
    Provider,
};
use crate::library::{chain, err};
use async_trait::async_trait;
use reqwest::{
    header::{AUTHORIZATION, CONTENT_TYPE},
    Client, Method, RequestBuilder, Response, StatusCode,
};
use serde::Deserialize;
use std::{
    collections::{BTreeMap, HashMap},
    sync::LazyLock,
    time::{Duration, Instant},
};
use tokio::sync::{MappedMutexGuard, Mutex as AsyncMutex, MutexGuard};

const FILES_URL: &str = "https://www.googleapis.com/drive/v3/files";
const UPLOAD_URL: &str = "https://www.googleapis.com/upload/drive/v3/files";

#[cfg(test)]
mod tests;

const FOLDER_NAME: &str = if cfg!(debug_assertions) { "Readahead Dev" } else { "Readahead" };
const FOLDER_MIME: &str = "application/vnd.google-apps.folder";
/// Book files can be large: give their transfers far longer than small requests.
const BLOB_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// Up to this size a file goes up in one request. Drive takes no larger ones that way.
const SMALL: usize = 5 * 1024 * 1024;
/// How often a request is tried again when Google says there are too many, or cannot answer just now.
const TRIES: u32 = 5;

/// A file as Drive lists it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    id: String,
    name: String,
    #[serde(default)]
    mime_type: String,
    #[serde(default)]
    parents: Vec<String>,
    /// In bytes, as text.
    #[serde(default)]
    size: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    #[serde(default)]
    files: Vec<Entry>,
    next_page_token: Option<String>,
}

/// What the app has in this Drive. Asked for once in a sync, as every question takes Google a few tenths of a second, and
/// kept right as the sync adds and deletes files.
#[derive(Default)]
struct Listing {
    /// The "Readahead" folder.
    folder: Option<String>,
    /// The folders in it.
    areas: HashMap<Area, String>,
    /// The id and size of each file, by the folder it is in (None: "Readahead" itself) and its name.
    files: HashMap<(Option<Area>, String), (String, Option<u64>)>,
}

impl Listing {
    /// `entries`, oldest first: of two with the same name all devices take the older one.
    fn new(entries: Vec<Entry>) -> Self {
        let is_folder = |e: &&Entry| e.mime_type == FOLDER_MIME;
        let Some(root) = entries.iter().filter(is_folder).find(|e| e.name == FOLDER_NAME).map(|e| e.id.clone()) else {
            return Self::default();
        };
        let mut areas = HashMap::new();
        for area in [Area::Books, Area::Covers, Area::Edits] {
            let found = entries.iter().filter(is_folder).find(|e| e.name == area.dir_name() && e.parents.contains(&root));
            if let Some(e) = found {
                areas.insert(area, e.id.clone());
            }
        }
        let mut files = HashMap::new();
        for e in entries.into_iter().filter(|e| e.mime_type != FOLDER_MIME) {
            let area = if e.parents.contains(&root) {
                None
            } else if let Some((area, _)) = areas.iter().find(|(_, id)| e.parents.contains(id)) {
                Some(*area)
            } else {
                continue;
            };
            files.entry((area, e.name)).or_insert((e.id, e.size.and_then(|s| s.parse().ok())));
        }
        Self { folder: Some(root), areas, files }
    }

    fn names(&self, area: Option<Area>) -> Vec<String> {
        self.files.keys().filter(|(a, _)| *a == area).map(|(_, name)| name.clone()).collect()
    }
}

/// Access tokens, which last an hour, for the next sync to use too: by what they were given for, with their last moment.
static ACCESS: AsyncMutex<BTreeMap<String, (String, Instant)>> = AsyncMutex::const_new(BTreeMap::new());

/// One for all syncs, which keeps its connections open for the next.
static HTTP: LazyLock<Client> = LazyLock::new(http);

pub struct Drive {
    files: String,
    upload: String,
    token_url: String,
    client_id: String,
    client_secret: String,
    refresh_token: String,
    /// None until it is needed. It is locked while a folder is made, so that two uploads do not make one each.
    listing: AsyncMutex<Option<Listing>>,
}

impl Drive {
    pub fn new(client_id: String, client_secret: String, refresh_token: String) -> Self {
        Self {
            files: FILES_URL.into(),
            upload: UPLOAD_URL.into(),
            token_url: TOKEN_URL.into(),
            client_id,
            client_secret,
            refresh_token,
            listing: AsyncMutex::new(None),
        }
    }

    #[cfg(test)]
    fn at(address: &str, refresh_token: &str) -> Self {
        let mut drive = Self::new("id".into(), "secret".into(), format!("{refresh_token} {address}"));
        drive.files = format!("{address}/files");
        drive.upload = format!("{address}/upload");
        drive.token_url = format!("{address}/token");
        drive
    }

    async fn access_token(&self) -> Result<String, String> {
        let mut access = ACCESS.lock().await;
        if let Some((token, _)) = access.get(&self.refresh_token).filter(|(_, until)| Instant::now() < *until) {
            return Ok(token.clone());
        }
        let res = HTTP
            .post(&self.token_url)
            .form(&[
                ("client_id", self.client_id.as_str()),
                ("client_secret", &self.client_secret),
                ("refresh_token", &self.refresh_token),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .await
            .map_err(|e| format!("Could not reach Google: {}", chain(&e)))?;
        if !res.status().is_success() {
            return Err(failure("Signing in to Google", res).await);
        }
        let given = res.json::<TokenResponse>().await.map_err(err)?;
        let until = Instant::now() + Duration::from_secs(given.expires_in.saturating_sub(120));
        access.insert(self.refresh_token.clone(), (given.access_token.clone(), until));
        Ok(given.access_token)
    }

    /// Google does not take `token` after all: the next request gets another.
    async fn drop_token(&self, token: &str) {
        let mut access = ACCESS.lock().await;
        if access.get(&self.refresh_token).is_some_and(|(known, _)| known == token) {
            access.remove(&self.refresh_token);
        }
    }

    async fn send(&self, what: &str, req: RequestBuilder, allow_not_found: bool) -> Result<Response, String> {
        let req = req.build().map_err(err)?;
        let mut renewed = false;
        let mut tries = 0;
        loop {
            let token = self.access_token().await?;
            let mut this = req.try_clone().ok_or("The request cannot be sent again")?;
            this.headers_mut().insert(AUTHORIZATION, format!("Bearer {token}").parse().map_err(err)?);
            let res = HTTP
                .execute(this)
                .await
                .map_err(|e| format!("Could not reach Google Drive: {}", chain(&e)))?;
            let status = res.status();
            if status.is_success() || (allow_not_found && status == StatusCode::NOT_FOUND) {
                return Ok(res);
            }
            if status == StatusCode::UNAUTHORIZED && !renewed {
                renewed = true;
                self.drop_token(&token).await;
                continue;
            }
            let body = res.text().await.unwrap_or_default();
            // A file that was being made when the server failed may be there: making it again would leave two.
            let busy = status == StatusCode::TOO_MANY_REQUESTS
                || (status == StatusCode::FORBIDDEN && body.to_ascii_lowercase().contains("ratelimitexceeded"))
                || (status.is_server_error() && req.method() != Method::POST);
            tries += 1;
            if !busy || tries == TRIES {
                return Err(explain(what, status, &body));
            }
            // Twice as long each time, and not the same for all that were turned away together.
            tokio::time::sleep(Duration::from_millis((500 << tries) + rand::random_range(0..500))).await;
        }
    }

    /// What is in the Drive, asked for if it is not known yet. The app sees only the files it made itself.
    async fn listing(&self) -> Result<MappedMutexGuard<'_, Listing>, String> {
        let mut listing = self.listing.lock().await;
        if listing.is_none() {
            let mut entries = vec![];
            let mut page: Option<String> = None;
            loop {
                let mut query = vec![
                    ("q", "trashed = false"),
                    ("fields", "nextPageToken, files(id, name, mimeType, parents, size)"),
                    ("orderBy", "createdTime"),
                    ("pageSize", "1000"),
                ];
                if let Some(p) = &page {
                    query.push(("pageToken", p));
                }
                let res = self.send("Listing the synced files", HTTP.get(&self.files).query(&query), false).await?;
                let next: Page = res.json().await.map_err(err)?;
                entries.extend(next.files);
                page = next.next_page_token;
                if page.is_none() {
                    break;
                }
            }
            *listing = Some(Listing::new(entries));
        }
        Ok(MutexGuard::map(listing, |l| l.get_or_insert_default()))
    }

    async fn make_folder(&self, name: &str, parent: Option<&str>) -> Result<String, String> {
        let mut about = serde_json::json!({ "name": name, "mimeType": FOLDER_MIME });
        if let Some(parent) = parent {
            about["parents"] = serde_json::json!([parent]);
        }
        let what = format!("Creating the {name} folder");
        let res = self.send(&what, HTTP.post(&self.files).json(&about), false).await?;
        let made: serde_json::Value = res.json().await.map_err(err)?;
        made["id"].as_str().map(str::to_string).ok_or_else(|| format!("Could not create the {name} folder"))
    }

    /// The "Readahead" folder, or one in it. Made if it is not there.
    async fn folder_id(&self, area: Option<Area>) -> Result<String, String> {
        let mut listing = self.listing().await?;
        let root = match &listing.folder {
            Some(id) => id.clone(),
            None => {
                let id = self.make_folder(FOLDER_NAME, None).await?;
                listing.folder = Some(id.clone());
                id
            }
        };
        let Some(area) = area else { return Ok(root) };
        if let Some(id) = listing.areas.get(&area) {
            return Ok(id.clone());
        }
        let id = self.make_folder(area.dir_name(), Some(&root)).await?;
        listing.areas.insert(area, id.clone());
        Ok(id)
    }

    async fn id_of(&self, area: Option<Area>, name: &str) -> Result<Option<String>, String> {
        Ok(self.listing().await?.files.get(&(area, name.to_string())).map(|(id, _)| id.clone()))
    }

    async fn download_in(&self, area: Option<Area>, name: &str) -> Result<Option<Vec<u8>>, String> {
        let Some(id) = self.id_of(area, name).await? else { return Ok(None) };
        let req = HTTP.get(format!("{}/{id}", self.files)).query(&[("alt", "media")]).timeout(BLOB_TIMEOUT);
        let res = self.send(&format!("Downloading {name}"), req, false).await?;
        Ok(Some(res.bytes().await.map_err(err)?.to_vec()))
    }

    /// Create or replace a file: in one request if it is small, or else with one that opens the upload and one that sends
    /// the bytes, which works for any size.
    async fn upload_in(&self, area: Option<Area>, name: &str, data: Vec<u8>) -> Result<(), String> {
        let (mime, size) = (mime_of(name), data.len());
        let (start, about) = match self.id_of(area, name).await? {
            Some(id) => (HTTP.patch(format!("{}/{id}", self.upload)), serde_json::json!({})),
            None => (HTTP.post(&self.upload), serde_json::json!({ "name": name, "parents": [self.folder_id(area).await?] })),
        };
        let what = format!("Uploading {name}");
        let res = if size <= SMALL {
            let mark = format!("readahead-{}", random(40));
            let mut body = format!(
                "--{mark}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{about}\r\n--{mark}\r\nContent-Type: {mime}\r\n\r\n"
            )
            .into_bytes();
            body.extend(data);
            body.extend(format!("\r\n--{mark}--").into_bytes());
            let req = start
                .query(&[("uploadType", "multipart")])
                .header(CONTENT_TYPE, format!("multipart/related; boundary={mark}"))
                .body(body)
                .timeout(BLOB_TIMEOUT);
            self.send(&what, req, false).await?
        } else {
            let req = start
                .query(&[("uploadType", "resumable")])
                .json(&about)
                .header("X-Upload-Content-Type", mime)
                .header("X-Upload-Content-Length", size);
            let opened = self.send(&what, req, false).await?;
            let session = opened
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .ok_or("Google Drive did not start the upload")?;
            self.send(&what, HTTP.put(session).header(CONTENT_TYPE, mime).body(data).timeout(BLOB_TIMEOUT), false).await?
        };
        let made = res.json::<serde_json::Value>().await.ok();
        if let Some(id) = made.as_ref().and_then(|v| v["id"].as_str()) {
            self.listing().await?.files.insert((area, name.to_string()), (id.to_string(), Some(size as u64)));
        }
        Ok(())
    }

    async fn delete_in(&self, area: Option<Area>, name: &str) -> Result<(), String> {
        let Some(id) = self.id_of(area, name).await? else { return Ok(()) };
        self.send(&format!("Deleting {name}"), HTTP.delete(format!("{}/{id}", self.files)), true).await?;
        self.listing().await?.files.remove(&(area, name.to_string()));
        Ok(())
    }

    /// Move & rename a legacy v1 file from the root `Readahead/` folder into a v2 subfolder
    /// using a metadata-only Drive PATCH (zero bytes downloaded or re-uploaded).
    async fn move_legacy_file(&self, legacy_name: &str, area: Area, new_name: &str) -> Result<(), String> {
        let file_id = self
            .id_of(None, legacy_name)
            .await?
            .ok_or_else(|| format!("{legacy_name} is not in Google Drive"))?;
        let (root, dest) = (self.folder_id(None).await?, self.folder_id(Some(area)).await?);
        self.send(
            &format!("Moving {legacy_name}"),
            HTTP.patch(format!("{}/{file_id}", self.files))
                .query(&[("addParents", dest.as_str()), ("removeParents", root.as_str())])
                .json(&serde_json::json!({ "name": new_name })),
            false,
        )
        .await?;
        let mut listing = self.listing().await?;
        if let Some(file) = listing.files.remove(&(None, legacy_name.to_string())) {
            listing.files.insert((Some(area), new_name.to_string()), file);
        }
        Ok(())
    }
}

/// A content type from the file name, so Drive can preview what it can.
fn mime_of(name: &str) -> &'static str {
    match name.rsplit('.').next().unwrap_or("") {
        "json" => "application/json",
        "epub" => "application/epub+zip",
        "pdf" => "application/pdf",
        "txt" => "text/plain",
        "rtf" => "application/rtf",
        "csv" => "text/csv",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "md" | "markdown" => "text/markdown",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "djvu" | "djv" => "image/vnd.djvu",
        "cbz" | "fbz" => "application/zip",
        "cbr" => "application/vnd.rar",
        "cb7" => "application/x-7z-compressed",
        _ => "application/octet-stream",
    }
}

#[async_trait]
impl Provider for Drive {
    async fn begin(&self) {
        *self.listing.lock().await = None;
    }

    async fn size_of(&self, area: Area, name: &str) -> Option<u64> {
        self.listing().await.ok()?.files.get(&(Some(area), name.to_string()))?.1
    }

    async fn read_root(&self, name: &str) -> Result<Option<Vec<u8>>, String> {
        self.download_in(None, name).await
    }

    async fn write_root(&self, name: &str, data: Vec<u8>) -> Result<(), String> {
        self.upload_in(None, name, data).await
    }

    async fn list_area(&self, area: Area) -> Result<Vec<String>, String> {
        Ok(self.listing().await?.names(Some(area)))
    }

    async fn read_area(&self, area: Area, name: &str) -> Result<Vec<u8>, String> {
        self.download_in(Some(area), name)
            .await?
            .ok_or_else(|| format!("{name} is not in Google Drive"))
    }

    async fn write_area(&self, area: Area, name: &str, data: Vec<u8>) -> Result<(), String> {
        self.upload_in(Some(area), name, data).await
    }

    async fn delete_area(&self, area: Area, name: &str) -> Result<(), String> {
        self.delete_in(Some(area), name).await
    }

    async fn list_legacy_blobs(&self) -> Result<Vec<String>, String> {
        let mut names = self.listing().await?.names(None);
        names.retain(|n| n != LEGACY_STATE_FILE && n != STATE_FILE && n != VERSION_FILE);
        Ok(names)
    }

    async fn read_legacy_blob(&self, name: &str) -> Result<Vec<u8>, String> {
        self.download_in(None, name)
            .await?
            .ok_or_else(|| format!("{name} is not in Google Drive"))
    }

    async fn delete_legacy_blob(&self, name: &str) -> Result<(), String> {
        self.delete_in(None, name).await
    }

    async fn move_legacy_blob(&self, legacy_name: &str, area: Area, new_name: &str) -> Result<(), String> {
        self.move_legacy_file(legacy_name, area, new_name).await
    }
}
