//! A plugin talking to a website the reader allowed it (`network:<domain>`), or to the one server whose address they
//! typed for it (`server:own`). Its frame has no network of its own, so this is the only way, and every step of a
//! redirect is held to the same list.

use std::{collections::BTreeMap, time::Duration};

use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{redirect::Policy, Method, Url};
use serde::{Deserialize, Serialize};
use rusqlite::params;
use tauri::{AppHandle, State};

use super::{allowed, changed, manifest::allows_host, row};
use crate::{
    library::{chain, err, Library},
    sync::webdav::parse_address,
};

const OWN_SERVER: &str = "server:own";

const MAX_ANSWER: usize = 10 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
/// Headers that say where a request goes or how it is sent: not the plugin's to set.
const OURS: &[&str] = &["host", "connection", "content-length", "transfer-encoding", "upgrade", "te", "trailer", "expect"];

#[derive(Deserialize)]
pub struct Ask {
    url: String,
    #[serde(default)]
    method: Option<String>,
    #[serde(default)]
    headers: BTreeMap<String, String>,
    #[serde(default)]
    body: Option<String>,
}

#[derive(Serialize)]
pub struct Answer {
    url: String,
    status: u16,
    headers: BTreeMap<String, String>,
    /// In base64: it may be a picture as well as text.
    body: String,
}

/// Whether a plugin with these permissions may ask `url`: over https, on its usual port, and only the names allowed.
pub(super) fn may_ask(granted: &[String], url: &Url) -> Result<(), String> {
    let host = url.host_str().unwrap_or_default();
    if url.scheme() != "https" || url.port().is_some() {
        return Err(format!("{url}: only plain https:// addresses can be used"));
    }
    if !allows_host(granted, host) {
        return Err(format!("{host} is not allowed: the plugin needs the permission network:{host}"));
    }
    Ok(())
}

/// Whether `url` is on the reader's own server: the same scheme, name and port, in the folder they typed or below it. Such
/// a server is often at home, so unlike a website it may have no https, and a port or an address of its own.
fn on_own_server(server: Option<&Url>, url: &Url) -> bool {
    server.is_some_and(|s| url.origin() == s.origin() && url.path().starts_with(s.path()))
}

/// The address of the reader's own server for a plugin, as they typed it; "" for none. Only the app's page can call
/// this: a plugin can have the reader asked, and not choose for them.
#[tauri::command]
pub async fn plugin_set_server(app: AppHandle, lib: State<'_, Library>, id: String, address: String) -> Result<Option<String>, String> {
    let address = match address.trim() {
        "" => None,
        typed => Some(parse_address(typed)?.to_string()),
    };
    {
        let db = lib.db()?;
        allowed(&db, &id, OWN_SERVER)?;
        db.execute("UPDATE plugins SET server = ?2 WHERE id = ?1", params![id, address]).map_err(err)?;
    }
    changed(&app, &id, false);
    Ok(address)
}

#[tauri::command]
pub async fn plugin_fetch(lib: State<'_, Library>, id: String, ask: Ask) -> Result<Answer, String> {
    let row = row(&*lib.db()?, &id)?;
    if !row.enabled {
        return Err(format!("{id} is off"));
    }
    let url = Url::parse(&ask.url).map_err(|_| format!("{:?} is not a web address", ask.url))?;
    let server = row.server.filter(|_| row.granted.iter().any(|p| p == OWN_SERVER)).and_then(|s| Url::parse(&s).ok());
    let own = on_own_server(server.as_ref(), &url);
    if !own {
        may_ask(&row.granted, &url)?;
    }
    let method = Method::from_bytes(ask.method.as_deref().unwrap_or("GET").to_ascii_uppercase().as_bytes())
        .map_err(|_| "That is not a request method")?;

    let granted = row.granted;
    let client = reqwest::Client::builder()
        .user_agent(concat!("Readahead/", env!("CARGO_PKG_VERSION")))
        .https_only(!own)
        .redirect(Policy::custom(move |next| {
            if next.previous().len() > MAX_REDIRECTS {
                return next.error("too many redirects");
            }
            if own && on_own_server(server.as_ref(), next.url()) {
                return next.follow();
            }
            match may_ask(&granted, next.url()) {
                Ok(()) => next.follow(),
                Err(e) => next.error(e),
            }
        }))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| chain(&e))?;

    let host = url.host_str().unwrap_or_default().to_string();
    let mut request = client.request(method, url);
    for (name, value) in &ask.headers {
        if !OURS.contains(&name.to_ascii_lowercase().as_str()) {
            request = request.header(name, value);
        }
    }
    if let Some(body) = ask.body {
        request = request.body(body);
    }
    let mut response = request.send().await.map_err(|e| match e.is_connect() || e.is_timeout() {
        // In the words the page knows a home network that Android blocks by (homeNetwork.ts).
        true => format!("Could not reach {host}: {}", chain(&e)),
        false => chain(&e),
    })?;
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| chain(&e))? {
        if body.len() + chunk.len() > MAX_ANSWER {
            return Err(format!("The answer is over {} MB", MAX_ANSWER / 1024 / 1024));
        }
        body.extend_from_slice(&chunk);
    }
    Ok(Answer {
        url: response.url().to_string(),
        status: response.status().as_u16(),
        headers: response
            .headers()
            .iter()
            .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_string())))
            .collect(),
        body: STANDARD.encode(body),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_allowed_websites_over_https() {
        let granted = vec!["network:api.example.com".to_string()];
        let ask = |url: &str| may_ask(&granted, &Url::parse(url).unwrap());
        assert!(ask("https://api.example.com/words?q=1").is_ok());
        assert!(ask("https://API.example.com:443/").is_ok());
        for url in [
            "http://api.example.com/", "https://example.com/", "https://api.example.com.evil.com/", "https://api.example.com:8443/",
            "https://api.example.com@evil.com/", "https://127.0.0.1/", "file:///etc/passwd", "https://evil.com/#api.example.com",
        ] {
            assert!(ask(url).is_err(), "{url}");
        }
    }

    #[test]
    fn the_readers_own_server_and_nothing_beside_it() {
        let server = parse_address("http://192.168.1.5:7200/sync").unwrap();
        let on = |url: &str| on_own_server(Some(&server), &Url::parse(url).unwrap());
        assert!(on("http://192.168.1.5:7200/sync/users/auth"));
        for url in [
            "http://192.168.1.5:7200/", "http://192.168.1.5:7200/synced", "http://192.168.1.5:7200/sync/../admin",
            "http://192.168.1.5:7200/sync/%2e%2e/admin", "http://192.168.1.5/sync/", "http://192.168.1.5:7201/sync/",
            "https://192.168.1.5:7200/sync/", "http://192.168.1.50:7200/sync/", "http://192.168.1.5:7200@evil.com/sync/",
            "http://evil.com/sync/#192.168.1.5:7200",
        ] {
            assert!(!on(url), "{url}");
        }
        assert!(!on_own_server(None, &server));
        // The usual port is the same with and without its number, and capitals make no other name.
        let named = parse_address("Books.Example.com").unwrap();
        assert!(on_own_server(Some(&named), &Url::parse("https://books.example.com:443/syncs").unwrap()));
    }
}
