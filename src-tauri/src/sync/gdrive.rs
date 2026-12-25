//! Google Drive REST client implementing `Provider`.

#[cfg(target_os = "ios")]
pub use super::gdrive_oauth::close_sign_in_page;
#[cfg(target_os = "android")]
pub use super::gdrive_oauth::set_in_front;
pub use super::gdrive_oauth::{authorize, cancel_sign_in};

use super::{
    gdrive_oauth::{failure, http, TokenResponse, TOKEN_URL},
    layout::{Area, LEGACY_STATE_FILE, STATE_FILE, VERSION_FILE},
    Provider,
};
use crate::library::{chain, err};
use async_trait::async_trait;
use reqwest::{Client, RequestBuilder, Response, StatusCode};
use std::{collections::HashMap, sync::Mutex, time::Duration};

const FILES_URL: &str = "https://www.googleapis.com/drive/v3/files";
const UPLOAD_URL: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_NAME: &str = if cfg!(debug_assertions) { "Readahead Dev" } else { "Readahead" };
const FOLDER_MIME: &str = "application/vnd.google-apps.folder";
/// Book files can be large: give their transfers far longer than small requests.
const BLOB_TIMEOUT: Duration = Duration::from_secs(30 * 60);

pub struct Drive {
    client_id: String,
    client_secret: String,
    refresh_token: String,
    http: Client,
    /// Access token for this sync (they last an hour; a sync is one Drive object).
    token: Mutex<Option<String>>,
    /// File ids by `(parent_area, name)`, from the last listing of each folder.
    ids: Mutex<HashMap<(Option<Area>, String), String>>,
    /// The id of the "Readahead" folder, once found or created.
    folder: Mutex<Option<String>>,
    /// Ids of the v2 subfolders (`books`, `covers`, `edits`), once found or created.
    areas: Mutex<HashMap<Area, String>>,
}

impl Drive {
    pub fn new(client_id: String, client_secret: String, refresh_token: String) -> Self {
        Self {
            client_id,
            client_secret,
            refresh_token,
            http: http(),
            token: Mutex::new(None),
            ids: Mutex::new(HashMap::new()),
            folder: Mutex::new(None),
            areas: Mutex::new(HashMap::new()),
        }
    }

    async fn access_token(&self) -> Result<String, String> {
        if let Some(t) = self.token.lock().map_err(err)?.clone() {
            return Ok(t);
        }
        let res = self
            .http
            .post(TOKEN_URL)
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
        let token = res.json::<TokenResponse>().await.map_err(err)?.access_token;
        *self.token.lock().map_err(err)? = Some(token.clone());
        Ok(token)
    }

    async fn send(&self, what: &str, req: RequestBuilder, allow_not_found: bool) -> Result<Response, String> {
        let token = self.access_token().await?;
        let res = req
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| format!("Could not reach Google Drive: {}", chain(&e)))?;
        if !res.status().is_success() && !(allow_not_found && res.status() == StatusCode::NOT_FOUND) {
            return Err(failure(what, res).await);
        }
        Ok(res)
    }

    /// The "Readahead" folder: found if the app made it earlier, created if `create`.
    async fn folder_id(&self, create: bool) -> Result<Option<String>, String> {
        if let Some(id) = self.folder.lock().map_err(err)?.clone() {
            return Ok(Some(id));
        }
        let res = self
            .send(
                "Looking for the Readahead folder",
                self.http.get(FILES_URL).query(&[
                    ("q", format!("name = '{FOLDER_NAME}' and mimeType = '{FOLDER_MIME}' and trashed = false")),
                    ("fields", "files(id)".to_string()),
                    ("orderBy", "createdTime".to_string()),
                    ("pageSize", "1".to_string()),
                ]),
                false,
            )
            .await?;
        let v: serde_json::Value = res.json().await.map_err(err)?;
        let mut id = v["files"][0]["id"].as_str().map(str::to_string);
        if id.is_none() && create {
            let res = self
                .send(
                    "Creating the Readahead folder",
                    self.http
                        .post(FILES_URL)
                        .json(&serde_json::json!({ "name": FOLDER_NAME, "mimeType": FOLDER_MIME })),
                    false,
                )
                .await?;
            let v: serde_json::Value = res.json().await.map_err(err)?;
            id = v["id"].as_str().map(str::to_string);
        }
        *self.folder.lock().map_err(err)? = id.clone();
        Ok(id)
    }

    /// A v2 subfolder (`books`, `covers`, `edits`) inside the "Readahead" folder.
    async fn area_folder_id(&self, area: Area, create: bool) -> Result<Option<String>, String> {
        if let Some(id) = self.areas.lock().map_err(err)?.get(&area).cloned() {
            return Ok(Some(id));
        }
        let Some(root) = self.folder_id(create).await? else {
            return Ok(None);
        };
        let dir = area.dir_name();
        let res = self
            .send(
                &format!("Looking for the {dir} folder"),
                self.http.get(FILES_URL).query(&[
                    (
                        "q",
                        format!("name = '{dir}' and '{root}' in parents and mimeType = '{FOLDER_MIME}' and trashed = false"),
                    ),
                    ("fields", "files(id)".to_string()),
                    ("orderBy", "createdTime".to_string()),
                    ("pageSize", "1".to_string()),
                ]),
                false,
            )
            .await?;
        let v: serde_json::Value = res.json().await.map_err(err)?;
        let mut id = v["files"][0]["id"].as_str().map(str::to_string);
        if id.is_none() && create {
            let res = self
                .send(
                    &format!("Creating the {dir} folder"),
                    self.http.post(FILES_URL).json(&serde_json::json!({
                        "name": dir,
                        "mimeType": FOLDER_MIME,
                        "parents": [root],
                    })),
                    false,
                )
                .await?;
            let v: serde_json::Value = res.json().await.map_err(err)?;
            id = v["id"].as_str().map(str::to_string);
        }
        if let Some(ref found) = id {
            self.areas.lock().map_err(err)?.insert(area, found.clone());
        }
        Ok(id)
    }

    async fn parent_id(&self, area: Option<Area>, create: bool) -> Result<Option<String>, String> {
        match area {
            None => self.folder_id(create).await,
            Some(a) => self.area_folder_id(a, create).await,
        }
    }

    /// Every non-folder file in the root or in an area subfolder, as `(name, id)`.
    async fn list_in(&self, area: Option<Area>) -> Result<Vec<(String, String)>, String> {
        let Some(folder) = self.parent_id(area, false).await? else {
            self.ids.lock().map_err(err)?.retain(|(a, _), _| *a != area);
            return Ok(vec![]);
        };
        let mut out = vec![];
        let mut page: Option<String> = None;
        loop {
            let mut query = vec![
                ("q", format!("'{folder}' in parents and mimeType != '{FOLDER_MIME}' and trashed = false")),
                ("fields", "nextPageToken, files(id, name)".to_string()),
                ("pageSize", "1000".to_string()),
            ];
            if let Some(p) = &page {
                query.push(("pageToken", p.clone()));
            }
            let res = self
                .send("Listing the synced files", self.http.get(FILES_URL).query(&query), false)
                .await?;
            let v: serde_json::Value = res.json().await.map_err(err)?;
            for f in v["files"].as_array().into_iter().flatten() {
                if let (Some(name), Some(id)) = (f["name"].as_str(), f["id"].as_str()) {
                    out.push((name.to_string(), id.to_string()));
                }
            }
            match v["nextPageToken"].as_str() {
                Some(p) => page = Some(p.to_string()),
                None => break,
            }
        }
        let mut ids = self.ids.lock().map_err(err)?;
        ids.retain(|(a, _), _| *a != area);
        for (name, id) in &out {
            ids.insert((area, name.clone()), id.clone());
        }
        Ok(out)
    }

    /// The id of a file in `area`, listing that folder if it isn't known yet.
    async fn id_of(&self, area: Option<Area>, name: &str) -> Result<Option<String>, String> {
        if let Some(id) = self.ids.lock().map_err(err)?.get(&(area, name.to_string())) {
            return Ok(Some(id.clone()));
        }
        Ok(self.list_in(area).await?.into_iter().find(|(n, _)| n == name).map(|(_, id)| id))
    }

    pub(super) async fn download_in(&self, area: Option<Area>, name: &str) -> Result<Option<Vec<u8>>, String> {
        let Some(id) = self.id_of(area, name).await? else { return Ok(None) };
        let res = self
            .send(
                &format!("Downloading {name}"),
                self.http
                    .get(format!("{FILES_URL}/{id}"))
                    .query(&[("alt", "media")])
                    .timeout(BLOB_TIMEOUT),
                false,
            )
            .await?;
        Ok(Some(res.bytes().await.map_err(err)?.to_vec()))
    }

    /// Create or replace a file via resumable upload (works for any file size).
    pub(super) async fn upload_in(&self, area: Option<Area>, name: &str, data: Vec<u8>) -> Result<(), String> {
        let mime = mime_of(name);
        let start = match self.id_of(area, name).await? {
            Some(id) => self.http.patch(format!("{UPLOAD_URL}/{id}")).json(&serde_json::json!({})),
            None => {
                let folder = self.parent_id(area, true).await?.ok_or("Could not create the Readahead folder")?;
                self.http
                    .post(UPLOAD_URL)
                    .json(&serde_json::json!({ "name": name, "parents": [folder] }))
            }
        };
        let what = format!("Uploading {name}");
        let res = self
            .send(
                &what,
                start
                    .query(&[("uploadType", "resumable")])
                    .header("X-Upload-Content-Type", mime)
                    .header("X-Upload-Content-Length", data.len()),
                false,
            )
            .await?;
        let session = res
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
            .ok_or("Google Drive did not start the upload")?
            .to_string();
        let res = self
            .send(
                &what,
                self.http.put(session).header("Content-Type", mime).body(data).timeout(BLOB_TIMEOUT),
                false,
            )
            .await?;
        if let Some(id) = res
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|v| v["id"].as_str().map(str::to_string))
        {
            self.ids.lock().map_err(err)?.insert((area, name.to_string()), id);
        }
        Ok(())
    }

    pub(super) async fn delete_in(&self, area: Option<Area>, name: &str) -> Result<(), String> {
        let Some(id) = self.id_of(area, name).await? else { return Ok(()) };
        self.send(&format!("Deleting {name}"), self.http.delete(format!("{FILES_URL}/{id}")), true)
            .await?;
        self.ids.lock().map_err(err)?.remove(&(area, name.to_string()));
        Ok(())
    }

    /// List legacy v1 blobs stored flat in the root `Readahead/` folder.
    pub(super) async fn list_legacy(&self) -> Result<Vec<String>, String> {
        Ok(self
            .list_in(None)
            .await?
            .into_iter()
            .map(|(n, _)| n)
            .filter(|n| n != LEGACY_STATE_FILE && n != STATE_FILE && n != VERSION_FILE)
            .collect())
    }

    pub(super) async fn list_area_files(&self, area: Area) -> Result<Vec<String>, String> {
        Ok(self.list_in(Some(area)).await?.into_iter().map(|(n, _)| n).collect())
    }

    /// Move & rename a legacy v1 file from the root `Readahead/` folder into a v2 subfolder
    /// using a metadata-only Drive PATCH (zero bytes downloaded or re-uploaded).
    pub(super) async fn move_legacy_file(&self, legacy_name: &str, area: Area, new_name: &str) -> Result<(), String> {
        let file_id = self
            .id_of(None, legacy_name)
            .await?
            .ok_or_else(|| format!("{legacy_name} is not in Google Drive"))?;
        let root = self
            .folder_id(false)
            .await?
            .ok_or("Could not find the Readahead folder")?;
        let dest = self
            .area_folder_id(area, true)
            .await?
            .ok_or_else(|| format!("Could not create the {} folder", area.dir_name()))?;
        self.send(
            &format!("Moving {legacy_name}"),
            self.http
                .patch(format!("{FILES_URL}/{file_id}"))
                .query(&[("addParents", dest.as_str()), ("removeParents", root.as_str())])
                .json(&serde_json::json!({ "name": new_name })),
            false,
        )
        .await?;
        let mut ids = self.ids.lock().map_err(err)?;
        ids.remove(&(None, legacy_name.to_string()));
        ids.insert((Some(area), new_name.to_string()), file_id);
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
    async fn read_root(&self, name: &str) -> Result<Option<Vec<u8>>, String> {
        self.download_in(None, name).await
    }

    async fn write_root(&self, name: &str, data: Vec<u8>) -> Result<(), String> {
        self.upload_in(None, name, data).await
    }

    async fn list_area(&self, area: Area) -> Result<Vec<String>, String> {
        self.list_area_files(area).await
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
        self.list_legacy().await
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
