//! A page of the web, for the reader to keep as a book (src/lib/articles). The webview cannot read other websites itself
//! (they send no CORS headers), so Rust fetches the page, and the pictures in it.

use std::time::Duration;

use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{
    header::{ACCEPT, CONTENT_TYPE, REFERER},
    redirect::Policy,
    Url,
};
use serde::Serialize;

use crate::library::chain;

/// The address may be of a book, such as a PDF, as well as of a page.
const MAX_PAGE: usize = 100 * 1024 * 1024;
const MAX_PICTURE: usize = 15 * 1024 * 1024;
const MAX_REDIRECTS: usize = 10;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fetched {
    /// Where it came from after any redirects: links in it are relative to this.
    url: String,
    content_type: String,
    /// In base64: the page's own encoding is worked out by whoever reads it.
    body: String,
}

fn web_address(url: &str) -> Result<Url, String> {
    let url = Url::parse(url).map_err(|_| "That is not a web address")?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("Web addresses start with http:// or https://".into());
    }
    Ok(url)
}

/// Fetch a page, or with `page` a picture that is on that page.
#[tauri::command]
pub async fn article_fetch(url: String, page: Option<String>) -> Result<Fetched, String> {
    let url = web_address(&url)?;
    let site = url.host_str().unwrap_or_default().to_string();
    let client = reqwest::Client::builder()
        .user_agent(concat!("Mozilla/5.0 (compatible; Readahead/", env!("CARGO_PKG_VERSION"), ")"))
        .redirect(Policy::limited(MAX_REDIRECTS))
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| chain(&e))?;
    let (accept, limit) = match page {
        Some(_) => ("image/avif,image/webp,image/*;q=0.9,*/*;q=0.5", MAX_PICTURE),
        None => ("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", MAX_PAGE),
    };
    let mut request = client.get(url).header(ACCEPT, accept);
    // Some websites give their pictures only to their own pages. The website is enough, not which page it was.
    if let Some(from) = page.as_deref().and_then(|p| web_address(p).ok()) {
        request = request.header(REFERER, format!("{}/", from.origin().ascii_serialization()));
    }
    let mut response = request.send().await.map_err(|e| format!("Could not reach {site}: {}", chain(&e)))?;
    let status = response.status();
    if matches!(status.as_u16(), 401 | 402 | 403) {
        return Err(format!("{site} did not let Readahead read this page ({})", status.as_u16()));
    }
    if !status.is_success() {
        return Err(format!("{site} answered with an error ({status})"));
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| format!("The download stopped: {}", chain(&e)))? {
        if body.len() + chunk.len() > limit {
            return Err("That is too large to download".into());
        }
        body.extend_from_slice(&chunk);
    }
    let content_type = response.headers().get(CONTENT_TYPE).and_then(|t| t.to_str().ok()).unwrap_or_default().to_string();
    Ok(Fetched { url: response.url().to_string(), content_type, body: STANDARD.encode(body) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_addresses_of_the_web() {
        assert!(web_address("https://example.com/a?b=1").is_ok());
        assert!(web_address("http://192.168.1.5:8080/post").is_ok());
        for url in ["file:///etc/passwd", "example.com", "ftp://example.com/", "javascript:alert(1)", "data:text/html,hi", ""] {
            assert!(web_address(url).is_err(), "{url}");
        }
    }
}
