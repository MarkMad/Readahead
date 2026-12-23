//! Google Drive OAuth PKCE browser flow and localhost redirect server.

use crate::library::{chain, err};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::{distr::Alphanumeric, Rng};
use reqwest::{Client, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use tauri_plugin_opener::OpenerExt;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    time::timeout,
};

const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub(super) const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(180);
const EXCHANGE_TIMEOUT: Duration = Duration::from_secs(30);

/// Set by the Cancel button to stop waiting for the browser.
static CANCEL: AtomicBool = AtomicBool::new(false);

pub fn cancel_sign_in() {
    CANCEL.store(true, Ordering::SeqCst);
}

#[cfg(mobile)]
static IN_FRONT: AtomicBool = AtomicBool::new(true);

/// Told by the app's event loop when Android pauses or resumes the activity.
#[cfg(mobile)]
pub fn set_in_front(in_front: bool) {
    IN_FRONT.store(in_front, Ordering::SeqCst);
}

#[derive(Deserialize)]
pub(super) struct TokenResponse {
    pub access_token: String,
    pub refresh_token: Option<String>,
}

pub(super) fn random(n: usize) -> String {
    rand::rng().sample_iter(Alphanumeric).take(n).map(char::from).collect()
}

pub(super) fn http() -> Client {
    Client::builder().timeout(Duration::from_secs(60)).build().expect("HTTP client")
}

/// Explain a failed Google response in a sentence a person can act on.
pub(super) async fn failure(what: &str, res: reqwest::Response) -> String {
    let status = res.status();
    let body = res.text().await.unwrap_or_default();
    let reason = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| {
            v["error_description"]
                .as_str()
                .or_else(|| v["error"]["message"].as_str())
                .or_else(|| v["error"].as_str())
                .map(str::to_string)
        })
        .unwrap_or_default();
    if body.contains("invalid_grant")
        || body.contains("insufficientPermissions")
        || body.contains("ACCESS_TOKEN_SCOPE_INSUFFICIENT")
    {
        return "Google no longer accepts this sign-in (or it lacks the permission to use your Drive folder). Disconnect and connect again.".into();
    }
    format!(
        "{what} failed ({status}){}",
        if reason.is_empty() { String::new() } else { format!(": {reason}") }
    )
}

/// Run the browser sign-in and return a refresh token.
pub async fn authorize(app: &tauri::AppHandle, client_id: &str, client_secret: &str) -> Result<String, String> {
    let deadline = Instant::now() + SIGN_IN_TIMEOUT;
    let verifier = random(64);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = random(24);

    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(err)?;
    let redirect = format!("http://127.0.0.1:{}", listener.local_addr().map_err(err)?.port());

    let url = Url::parse_with_params(
        AUTH_URL,
        [
            ("client_id", client_id),
            ("redirect_uri", &redirect),
            ("response_type", "code"),
            ("scope", SCOPE),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
            ("state", &state),
            ("access_type", "offline"),
            ("prompt", "consent"),
        ],
    )
    .map_err(err)?;
    CANCEL.store(false, Ordering::SeqCst);
    open_sign_in_page(app, url.as_str())?;

    #[cfg(target_os = "android")]
    let back_to_app = Some(format!(
        "intent://signed-in#Intent;scheme=readahead;package={};end",
        app.config().identifier
    ));
    #[cfg(not(target_os = "android"))]
    let back_to_app: Option<String> = None;
    let code = wait_for_code(&listener, &state, back_to_app.as_deref(), deadline).await?;
    #[cfg(mobile)]
    wait_until_in_front(deadline.max(Instant::now() + Duration::from_secs(10))).await?;

    let exchange = async {
        let mut attempt = 0;
        loop {
            attempt += 1;
            let sent = http()
                .post(TOKEN_URL)
                .form(&[
                    ("code", code.as_str()),
                    ("client_id", client_id),
                    ("client_secret", client_secret),
                    ("redirect_uri", &redirect),
                    ("grant_type", "authorization_code"),
                    ("code_verifier", &verifier),
                ])
                .send()
                .await;
            match sent {
                Ok(res) => break Ok(res),
                Err(e) if cfg!(mobile) && e.is_connect() && attempt < 3 => {
                    tokio::time::sleep(Duration::from_secs(1)).await
                }
                Err(e) => break Err(format!("Could not reach Google: {}", chain(&e))),
            }
        }
    };
    let res = timeout(EXCHANGE_TIMEOUT, exchange)
        .await
        .map_err(|_| "Google did not answer in time. Check the internet connection and try again.".to_string())??;
    if !res.status().is_success() {
        return Err(failure("Signing in", res).await);
    }
    let token: TokenResponse = res.json().await.map_err(err)?;
    token.refresh_token.ok_or_else(|| {
        "Google did not return a refresh token. Remove the app's access in your Google account and try again.".into()
    })
}

fn open_sign_in_page(app: &tauri::AppHandle, url: &str) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        use tauri::Emitter;
        app.emit("open-sign-in-page", url).map_err(err)
    }
    #[cfg(not(target_os = "android"))]
    {
        // iOS: in a browser sheet over the app. Safari itself would suspend the app, and with it the server Google
        // answers to.
        let with = cfg!(target_os = "ios").then_some("inAppBrowser");
        app.opener()
            .open_url(url, with)
            .map_err(|e| format!("Could not open the browser: {e}"))
    }
}

#[cfg(mobile)]
async fn wait_until_in_front(deadline: Instant) -> Result<(), String> {
    while !IN_FRONT.load(Ordering::SeqCst) {
        if CANCEL.swap(false, Ordering::SeqCst) {
            return Err("Sign-in cancelled.".into());
        }
        if Instant::now() >= deadline {
            return Err(
                "Signed in, but Readahead was not opened again to finish. Close the browser tab and try again.".into(),
            );
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Ok(())
}

async fn wait_for_code(
    listener: &TcpListener,
    state: &str,
    back_to_app: Option<&str>,
    deadline: Instant,
) -> Result<String, String> {
    loop {
        let accepted = timeout(Duration::from_millis(500), listener.accept()).await;
        if CANCEL.swap(false, Ordering::SeqCst) {
            return Err("Sign-in cancelled.".into());
        }
        if Instant::now() >= deadline {
            return Err(format!(
                "Sign-in timed out after {} minutes. Try again; if Google showed an error page instead, that needs fixing first.",
                SIGN_IN_TIMEOUT.as_secs() / 60
            ));
        }
        let Ok(accepted) = accepted else { continue };
        let (mut socket, _) = accepted.map_err(err)?;
        let mut buf = vec![0u8; 8192];
        let n = match timeout(Duration::from_secs(1), socket.read(&mut buf)).await {
            Ok(Ok(n)) if n > 0 => n,
            _ => continue,
        };
        let request = String::from_utf8_lossy(&buf[..n]);
        let path = request.lines().next().and_then(|l| l.split_whitespace().nth(1)).unwrap_or("/");
        let params: Vec<(String, String)> = Url::parse(&format!("http://127.0.0.1{path}"))
            .map(|u| u.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect())
            .unwrap_or_default();
        let get = |k: &str| params.iter().find(|(key, _)| key == k).map(|(_, v)| v.clone());

        if get("code").is_none() && get("error").is_none() {
            let _ = socket
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                .await;
            continue;
        }
        let result = if get("state").as_deref() != Some(state) {
            Err("The sign-in response did not match the request. Try again.".to_string())
        } else if let Some(e) = get("error") {
            Err(if e == "access_denied" {
                "Access was not granted.".into()
            } else {
                format!("Google refused: {e}")
            })
        } else {
            Ok(get("code").unwrap_or_default())
        };
        if let (Ok(_), Some(link)) = (&result, back_to_app) {
            let reply = format!("HTTP/1.1 302 Found\r\nLocation: {link}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            let _ = socket.write_all(reply.as_bytes()).await;
            return result;
        }
        let message = if result.is_ok() {
            "Signed in. You can close this tab and go back to Readahead."
        } else {
            "Signing in did not work. You can close this tab."
        };
        let body = format!(
            "<!doctype html><meta charset=utf-8><title>Readahead</title>\
             <body style=\"font:16px system-ui;margin:4rem auto;max-width:28rem\"><p>{message}</p>"
        );
        let _ = socket
            .write_all(
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
                .as_bytes(),
            )
            .await;
        return result;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn redirect_is_served_even_after_an_idle_connection() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = listener.local_addr().unwrap();
            let client = std::thread::spawn(move || {
                let _idle = std::net::TcpStream::connect(addr).unwrap();
                let mut real = std::net::TcpStream::connect(addr).unwrap();
                real.write_all(b"GET /?code=abc&state=xyz HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
                let mut reply = String::new();
                real.read_to_string(&mut reply).unwrap();
                reply
            });
            let code = wait_for_code(&listener, "xyz", None, Instant::now() + SIGN_IN_TIMEOUT).await;
            assert_eq!(code.as_deref(), Ok("abc"));
            assert!(client.join().unwrap().contains("Signed in"));
        });
    }

    #[test]
    fn a_sign_in_that_never_comes_back_times_out() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let started = Instant::now();
            let code = wait_for_code(&listener, "xyz", None, started + Duration::from_millis(300)).await;
            assert!(code.unwrap_err().contains("timed out"));
            assert!(started.elapsed() < Duration::from_secs(2));
        });
    }

    #[test]
    fn a_phone_is_sent_back_to_the_app() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let addr = listener.local_addr().unwrap();
            let client = std::thread::spawn(move || {
                let mut real = std::net::TcpStream::connect(addr).unwrap();
                real.write_all(b"GET /?code=abc&state=xyz HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
                let mut reply = String::new();
                real.read_to_string(&mut reply).unwrap();
                reply
            });
            let link = "intent://signed-in#Intent;scheme=readahead;package=dev.readahead.app;end";
            let code = wait_for_code(&listener, "xyz", Some(link), Instant::now() + SIGN_IN_TIMEOUT).await;
            assert_eq!(code.as_deref(), Ok("abc"));
            assert_eq!(
                client.join().unwrap(),
                format!("HTTP/1.1 302 Found\r\nLocation: {link}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            );
        });
    }
}
