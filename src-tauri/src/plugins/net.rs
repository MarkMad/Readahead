//! A plugin talking to a website the reader allowed it (`network:<domain>`). Its frame has no network of its own, so
//! this is the only way, and every step of a redirect is held to the same list.

use std::{collections::BTreeMap, time::Duration};

use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{redirect::Policy, Method, Url};
use serde::{Deserialize, Serialize};
use tauri::State;

use super::{manifest::allows_host, row};
use crate::library::{chain, Library};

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

#[tauri::command]
pub async fn plugin_fetch(lib: State<'_, Library>, id: String, ask: Ask) -> Result<Answer, String> {
    let row = row(&*lib.db()?, &id)?;
    if !row.enabled {
        return Err(format!("{id} is off"));
    }
    let url = Url::parse(&ask.url).map_err(|_| format!("{:?} is not a web address", ask.url))?;
    may_ask(&row.granted, &url)?;
    let method = Method::from_bytes(ask.method.as_deref().unwrap_or("GET").to_ascii_uppercase().as_bytes())
        .map_err(|_| "That is not a request method")?;

    let granted = row.granted;
    let client = reqwest::Client::builder()
        .user_agent(concat!("Readahead/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .redirect(Policy::custom(move |next| {
            if next.previous().len() > MAX_REDIRECTS {
                return next.error("too many redirects");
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

    let mut request = client.request(method, url);
    for (name, value) in &ask.headers {
        if !OURS.contains(&name.to_ascii_lowercase().as_str()) {
            request = request.header(name, value);
        }
    }
    if let Some(body) = ask.body {
        request = request.body(body);
    }
    let mut response = request.send().await.map_err(|e| chain(&e))?;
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
}
