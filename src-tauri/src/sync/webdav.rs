//! Sync through a WebDAV server of the user's own (Nextcloud, a NAS, Apache...): a
//! "Readahead" folder at the address they give, with the same layout inside as the others.

use super::{
    layout::{validate_file_name, Area, LEGACY_BLOBS_DIR},
    Provider,
};
use crate::library::{chain, err};
use async_trait::async_trait;
use bytes::Bytes;
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use reqwest::{header, redirect, Client, Method, RequestBuilder, Response, StatusCode, Url};
use std::{
    collections::HashSet,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};

#[cfg(test)]
mod tests;

const FOLDER_NAME: &str = if cfg!(debug_assertions) { "Readahead Dev" } else { "Readahead" };
/// The sync folder itself, beside the names of the folders in it.
const ROOT: &str = "";
/// Book files can be large and home connections slow: give them far longer than small requests.
const BLOB_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// All but letters, digits and "-._~" is escaped: some servers refuse the brackets in "Title [id].epub" as they are.
const ESCAPED: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'.').remove(b'_').remove(b'~');
const ASK_KIND: &str =
    r#"<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>"#;

pub struct Dav {
    /// The app's folder on the server, ending in "/".
    root: Url,
    user: String,
    password: String,
    http: Client,
    /// Tells this device's unfinished uploads from those of others, so two can upload at once.
    id: String,
    /// The numbers of the uploads going on.
    uploads: Mutex<HashSet<usize>>,
    /// Held while the folders are made, so that two uploads do not both try.
    making: tokio::sync::Mutex<()>,
    /// Folders known to be on the server.
    found: Mutex<HashSet<&'static str>>,
    /// Whether the server can rename. Cleared the first time it refuses.
    renames: AtomicBool,
}

struct Unfinished<'a> {
    dav: &'a Dav,
    n: usize,
}
impl std::fmt::Display for Unfinished<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self.n {
            0 => write!(f, "upload-{}.tmp", self.dav.id),
            n => write!(f, "upload-{}-{n}.tmp", self.dav.id),
        }
    }
}
impl Drop for Unfinished<'_> {
    fn drop(&mut self) {
        self.dav.uploads.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.n);
    }
}

/// Redirects are not followed: a redirected upload would be sent again as a plain GET, and seem to have worked.
fn http() -> Client {
    Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(60))
        .redirect(redirect::Policy::none())
        .user_agent(concat!("Readahead/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("HTTP client")
}

/// The address as typed, made whole: "https://" when it has no scheme, a "/" at the end, and no name or password in it.
pub(crate) fn parse_address(text: &str) -> Result<Url, String> {
    let text = text.trim();
    if text.is_empty() {
        return Err("Enter the address of the WebDAV server".into());
    }
    let whole = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let bad = || format!("“{text}” is not a web address");
    let mut url = Url::parse(&whole).map_err(|_| bad())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("The address has to start with https:// or http://".into());
    }
    url.set_username("").map_err(|_| bad())?;
    url.set_password(None).map_err(|_| bad())?;
    url.set_query(None);
    url.set_fragment(None);
    if !url.path().ends_with('/') {
        url.set_path(&format!("{}/", url.path()));
    }
    Ok(url)
}

/// `dir` or a file in it, below `base`. `name` may be empty, for the folder itself.
fn below(base: &Url, dir: &str, name: &str) -> Url {
    let mut path = base.path().to_string();
    if !dir.is_empty() {
        path.push_str(&utf8_percent_encode(dir, ESCAPED).to_string());
        path.push('/');
    }
    path.push_str(&utf8_percent_encode(name, ESCAPED).to_string());
    let mut url = base.clone();
    url.set_path(&path);
    url
}

/// The app's folder at `address`, which may already be the address of that folder.
fn app_folder(address: &Url) -> Url {
    let last = address.path().trim_end_matches('/').rsplit('/').next().unwrap_or("");
    if percent_decode_str(last).decode_utf8_lossy() == FOLDER_NAME {
        address.clone()
    } else {
        below(address, FOLDER_NAME, "")
    }
}

fn location(from: &Url, res: &Response) -> Option<Url> {
    from.join(res.headers().get(header::LOCATION)?.to_str().ok()?).ok()
}

/// Where the server says `address` really is. Only the same server is believed, and never from https to http.
fn moved_to(address: &Url, res: &Response) -> Result<Url, String> {
    let to = location(address, res).ok_or("The server redirects this address, but does not say where to")?;
    if to.host_str() != address.host_str() || (address.scheme() == "https" && to.scheme() != "https") {
        return Err(format!("This address redirects to {to}. If you trust that one, enter it instead."));
    }
    parse_address(to.as_str())
}

/// The names of the files in a folder, from the answer to a PROPFIND.
fn file_names(xml: &str) -> Result<Vec<String>, String> {
    const DAV: &str = "DAV:";
    let bad = || "The server's list of files could not be read. Is this a WebDAV address?".to_string();
    let doc = roxmltree::Document::parse(xml.trim_start_matches('\u{feff}').trim_start()).map_err(|_| bad())?;
    if !doc.root_element().has_tag_name((DAV, "multistatus")) {
        return Err(bad());
    }
    Ok(doc
        .root_element()
        .children()
        .filter(|n| n.has_tag_name((DAV, "response")))
        .filter_map(|response| {
            let href = response.children().find(|n| n.has_tag_name((DAV, "href")))?.text()?.trim();
            let folder = href.ends_with('/') || response.descendants().any(|n| n.has_tag_name((DAV, "collection")));
            let name = percent_decode_str(href.rsplit('/').next()?).decode_utf8().ok()?.into_owned();
            // A ".tmp" is an upload that is not complete (as in a plain sync folder).
            (!folder && !name.is_empty() && !name.ends_with(".tmp")).then_some(name)
        })
        .collect())
}

/// Explain an answer that isn't a success, in a sentence a person can act on.
fn refusal(what: &str, from: &Url, res: &Response) -> String {
    let status = res.status();
    if status.is_redirection() {
        return match location(from, res) {
            Some(to) => format!("{what} failed: the server has moved to {to}. Disconnect and connect with its new address."),
            None => format!("{what} failed ({status})"),
        };
    }
    match status {
        StatusCode::UNAUTHORIZED => {
            let ways: Vec<String> = res
                .headers()
                .get_all(header::WWW_AUTHENTICATE)
                .iter()
                .filter_map(|v| Some(v.to_str().ok()?.to_ascii_lowercase()))
                .collect();
            if !ways.is_empty() && !ways.iter().any(|w| w.contains("basic")) {
                "This server does not take a plain username and password (Basic sign-in), the only way Readahead can sign in.".into()
            } else {
                "The WebDAV server did not accept the username and password".into()
            }
        }
        StatusCode::FORBIDDEN => format!("{what} failed: the server does not allow this account to do that"),
        StatusCode::INSUFFICIENT_STORAGE => format!("{what} failed: the server is out of space"),
        StatusCode::PAYLOAD_TOO_LARGE => format!("{what} failed: the server does not take files this large"),
        _ => format!("{what} failed ({status})"),
    }
}

fn unreachable(e: reqwest::Error) -> String {
    // The address is left out: it would make the sentence too long to read.
    let why = chain(&e.without_url());
    if why.contains("UnknownIssuer") {
        return "The WebDAV server's certificate is not from a known authority (it may be self-signed), so the connection is not safe to use".into();
    }
    format!("Could not reach the WebDAV server: {why}")
}

/// Check that a WebDAV server answers at `address` and takes this name and password, and make the app's folder there.
/// Returns the address to keep: where the server really is, if it redirects.
pub async fn connect(address: &str, user: &str, password: &str) -> Result<Url, String> {
    let mut address = parse_address(address)?;
    // Asked without the password first, so that one is never sent to an address that only redirects to a safe one.
    let http = http();
    for _ in 0..5 {
        let res = ask_kind(&http, &address, "0").send().await.map_err(unreachable)?;
        if !res.status().is_redirection() {
            break;
        }
        address = moved_to(&address, &res)?;
    }
    let dav = Dav::new(&address, user, password, "connect");
    if dav.root != address && !dav.exists(&address).await? {
        return Err("There is no folder at this address. Check all of it, with the part after the server's name.".into());
    }
    dav.ensure(ROOT).await?;
    Ok(address)
}

fn ask_kind(http: &Client, url: &Url, depth: &str) -> RequestBuilder {
    http.request(Method::from_bytes(b"PROPFIND").expect("a method"), url.clone())
        .header("Depth", depth)
        .header(header::CONTENT_TYPE, "application/xml; charset=utf-8")
        .body(ASK_KIND)
}

impl Dav {
    /// `address` as `connect` returned it. `id` tells this device's unfinished uploads from those of others.
    pub fn new(address: &Url, user: &str, password: &str, id: &str) -> Self {
        Self {
            root: app_folder(address),
            user: user.into(),
            password: password.into(),
            http: http(),
            id: id.into(),
            uploads: Mutex::new(HashSet::new()),
            making: tokio::sync::Mutex::new(()),
            found: Mutex::new(HashSet::new()),
            renames: AtomicBool::new(true),
        }
    }

    async fn send(&self, req: RequestBuilder) -> Result<Response, String> {
        let req = if self.user.is_empty() && self.password.is_empty() {
            req
        } else {
            req.basic_auth(&self.user, Some(&self.password))
        };
        req.send().await.map_err(unreachable)
    }

    /// The answer to a PROPFIND, or none if nothing is at `url`.
    async fn look(&self, what: &str, url: &Url, depth: &str) -> Result<Option<String>, String> {
        let res = self.send(ask_kind(&self.http, url, depth)).await?;
        match res.status() {
            StatusCode::MULTI_STATUS => Ok(Some(res.text().await.map_err(unreachable)?)),
            StatusCode::NOT_FOUND => Ok(None),
            // A web page, or a server that doesn't know the question.
            s if s.is_success() || s == StatusCode::METHOD_NOT_ALLOWED || s == StatusCode::NOT_IMPLEMENTED => {
                Err("This address does not answer as a WebDAV server. Check all of it, with the part after the server's name.".into())
            }
            _ => Err(refusal(what, url, &res)),
        }
    }

    async fn exists(&self, url: &Url) -> Result<bool, String> {
        match self.look("Looking for the folder", url, "0").await? {
            Some(xml) => file_names(&xml).map(|_| true),
            None => Ok(false),
        }
    }

    /// Make the sync folder, and `dir` in it, where they are missing.
    async fn ensure(&self, dir: &'static str) -> Result<(), String> {
        let _making = self.making.lock().await;
        for dir in if dir == ROOT { vec![ROOT] } else { vec![ROOT, dir] } {
            if self.found.lock().map_err(err)?.contains(dir) {
                continue;
            }
            let url = below(&self.root, dir, "");
            if !self.exists(&url).await? {
                let res = self
                    .send(self.http.request(Method::from_bytes(b"MKCOL").expect("a method"), url.clone()))
                    .await?;
                // Not allowed when it is there: another device was quicker.
                if !res.status().is_success() && res.status() != StatusCode::METHOD_NOT_ALLOWED {
                    return Err(refusal("Making the Readahead folder", &url, &res));
                }
            }
            self.found.lock().map_err(err)?.insert(dir);
        }
        Ok(())
    }

    async fn list(&self, dir: &'static str) -> Result<Vec<String>, String> {
        let Some(xml) = self.look("Listing the synced files", &below(&self.root, dir, ""), "1").await? else {
            return Ok(vec![]);
        };
        let names = file_names(&xml)?;
        self.found.lock().map_err(err)?.extend([ROOT, dir]);
        Ok(names)
    }

    async fn get(&self, dir: &str, name: &str) -> Result<Option<Vec<u8>>, String> {
        validate_file_name(name)?;
        let url = below(&self.root, dir, name);
        // A proxy's old copy of the sync document would bring back what was changed since.
        let req = self.http.get(url.clone()).header(header::CACHE_CONTROL, "no-cache").timeout(BLOB_TIMEOUT);
        let res = self.send(req).await?;
        match res.status() {
            StatusCode::OK => Ok(Some(res.bytes().await.map_err(unreachable)?.to_vec())),
            StatusCode::NOT_FOUND => Ok(None),
            _ => Err(refusal(&format!("Downloading {name}"), &url, &res)),
        }
    }

    /// What an upload is called until it is complete. The lowest number that is free: a leftover of an upload that was cut
    /// off is replaced by a later one.
    fn unfinished(&self) -> Unfinished<'_> {
        let mut uploads = self.uploads.lock().unwrap_or_else(|e| e.into_inner());
        let n = (0..).find(|n| !uploads.contains(n)).unwrap_or_default();
        uploads.insert(n);
        Unfinished { dav: self, n }
    }

    async fn upload(&self, what: &str, url: &Url, data: Bytes) -> Result<(), String> {
        let req = self
            .http
            .put(url.clone())
            .header(header::CONTENT_TYPE, "application/octet-stream")
            .body(data)
            .timeout(BLOB_TIMEOUT);
        let res = self.send(req).await?;
        if !res.status().is_success() {
            return Err(refusal(what, url, &res));
        }
        Ok(())
    }

    /// Create or replace a file. It goes up under another name first: many servers write as the bytes arrive, and a
    /// connection lost half-way would leave half a file where every device expects a whole one.
    async fn put(&self, dir: &'static str, name: &str, data: Vec<u8>) -> Result<(), String> {
        validate_file_name(name)?;
        self.ensure(dir).await?;
        let what = format!("Uploading {name}");
        let (data, url) = (Bytes::from(data), below(&self.root, dir, name));
        if self.renames.load(Ordering::Relaxed) {
            let name = self.unfinished();
            let temp = below(&self.root, dir, &name.to_string());
            self.upload(&what, &temp, data.clone()).await?;
            let rename = self
                .http
                .request(Method::from_bytes(b"MOVE").expect("a method"), temp.clone())
                .header("Destination", url.as_str())
                .header("Overwrite", "T");
            if matches!(self.send(rename).await?.status(), StatusCode::CREATED | StatusCode::NO_CONTENT | StatusCode::OK) {
                return Ok(());
            }
            // Some servers can't rename, often because a proxy before them speaks https and they don't.
            self.renames.store(false, Ordering::Relaxed);
            let _ = self.send(self.http.delete(temp)).await;
        }
        self.upload(&what, &url, data).await
    }

    async fn delete(&self, dir: &str, name: &str) -> Result<(), String> {
        validate_file_name(name)?;
        let url = below(&self.root, dir, name);
        let res = self.send(self.http.delete(url.clone())).await?;
        // 207 is a success too, but lists what could not be deleted.
        let gone = matches!(res.status(), StatusCode::NOT_FOUND | StatusCode::GONE);
        if gone || (res.status().is_success() && res.status() != StatusCode::MULTI_STATUS) {
            return Ok(());
        }
        Err(refusal(&format!("Deleting {name}"), &url, &res))
    }
}

fn missing(name: &str) -> String {
    format!("{name} is not on the WebDAV server")
}

#[async_trait]
impl Provider for Dav {
    async fn read_root(&self, name: &str) -> Result<Option<Vec<u8>>, String> {
        self.get(ROOT, name).await
    }

    async fn write_root(&self, name: &str, data: Vec<u8>) -> Result<(), String> {
        self.put(ROOT, name, data).await
    }

    async fn list_area(&self, area: Area) -> Result<Vec<String>, String> {
        self.list(area.dir_name()).await
    }

    async fn read_area(&self, area: Area, name: &str) -> Result<Vec<u8>, String> {
        self.get(area.dir_name(), name).await?.ok_or_else(|| missing(name))
    }

    async fn write_area(&self, area: Area, name: &str, data: Vec<u8>) -> Result<(), String> {
        self.put(area.dir_name(), name, data).await
    }

    async fn delete_area(&self, area: Area, name: &str) -> Result<(), String> {
        self.delete(area.dir_name(), name).await
    }

    // WebDAV came after v1, but the folder may be one that an older version synced as a plain folder and that
    // something else (the Nextcloud app, say) put on the server. Its emptied `readahead-books/` is left there:
    // WebDAV deletes a folder with whatever is in it.
    async fn list_legacy_blobs(&self) -> Result<Vec<String>, String> {
        self.list(LEGACY_BLOBS_DIR).await
    }

    async fn read_legacy_blob(&self, name: &str) -> Result<Vec<u8>, String> {
        self.get(LEGACY_BLOBS_DIR, name).await?.ok_or_else(|| missing(name))
    }

    async fn delete_legacy_blob(&self, name: &str) -> Result<(), String> {
        self.delete(LEGACY_BLOBS_DIR, name).await
    }
}
