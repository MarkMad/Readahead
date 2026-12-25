//! Device-local binary cache for plugins (models, indexes, large assets that do not belong in the 5 MB JSON data store
//! or sync). Each plugin gets its own folder under `plugin-cache/<id>/`, separate from its code folder (which may be a
//! developer's folder and must never be written to), and removed when the plugin is uninstalled.

use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};

use reqwest::{redirect::Policy, Url};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{
    ipc::{Request, Response},
    State,
};

use super::{manifest::is_id, net::may_ask, row};
use crate::library::{body_bytes, chain, err, write_atomic, Library};

const MAX_KEYS: usize = 2000;
const MAX_FILE: u64 = 64 * 1024 * 1024;
const MAX_TOTAL: u64 = 512 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct CacheEntry {
    pub key: String,
    pub size: u64,
}

/// Safe flat cache key: maps directly to a file inside `plugin-cache/<id>/`.
pub fn is_key(key: &str) -> bool {
    if key.is_empty() || key.len() > 120 || key.starts_with('.') || key.ends_with('.') || key.contains("..") {
        return false;
    }
    if !key.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-')) {
        return false;
    }
    let stem = key.split('.').next().unwrap_or_default().to_ascii_lowercase();
    let device = matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        || (stem.len() == 4
            && (stem.starts_with("com") || stem.starts_with("lpt"))
            && stem.ends_with(|c: char| c.is_ascii_digit()));
    !device
}

fn dir_of(root: &Path, id: &str) -> Result<PathBuf, String> {
    if !is_id(id) {
        return Err(format!("There is no plugin called {id}"));
    }
    Ok(root.join("plugin-cache").join(id))
}

fn file_of(root: &Path, id: &str, key: &str) -> Result<PathBuf, String> {
    if !is_key(key) {
        return Err(format!("{key:?} cannot be used as a cache key"));
    }
    Ok(dir_of(root, id)?.join(key))
}

fn active_row(lib: &Library, id: &str) -> Result<super::Row, String> {
    let r = row(&*lib.db()?, id)?;
    if !r.enabled {
        return Err(format!("{id} is off"));
    }
    Ok(r)
}

fn entries_in(dir: &Path) -> Result<Vec<CacheEntry>, String> {
    let Ok(read) = fs::read_dir(dir) else { return Ok(Vec::new()) };
    let mut out = Vec::new();
    for entry in read {
        let Ok(entry) = entry else { continue };
        let Ok(kind) = entry.file_type() else { continue };
        if !kind.is_file() {
            continue;
        }
        let Ok(key) = entry.file_name().into_string() else { continue };
        if !is_key(&key) {
            continue;
        }
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        out.push(CacheEntry { key, size });
    }
    out.sort_by(|a, b| a.key.cmp(&b.key));
    Ok(out)
}

fn check_quota(dir: &Path, key: &str, size: u64) -> Result<(), String> {
    if size > MAX_FILE {
        return Err(format!("A cached file can be up to {} MB", MAX_FILE / 1024 / 1024));
    }
    let existing = entries_in(dir)?;
    let replacing = existing.iter().find(|e| e.key == key);
    if replacing.is_none() && existing.len() >= MAX_KEYS {
        return Err(format!("A plugin can cache up to {MAX_KEYS} files"));
    }
    let current: u64 = existing.iter().map(|e| e.size).sum();
    let without = current.saturating_sub(replacing.map(|e| e.size).unwrap_or(0));
    if without.saturating_add(size) > MAX_TOTAL {
        return Err(format!("A plugin can cache up to {} MB in all", MAX_TOTAL / 1024 / 1024));
    }
    Ok(())
}

/// Remove every cached file of `id`. Called when a plugin is removed.
pub fn remove_cache(root: &Path, id: &str) {
    if let Ok(dir) = dir_of(root, id) {
        if dir.exists() {
            let _ = fs::remove_dir_all(dir);
        }
    }
}

#[tauri::command]
pub async fn plugin_cache_list(lib: State<'_, Library>, id: String) -> Result<Vec<CacheEntry>, String> {
    active_row(&lib, &id)?;
    entries_in(&dir_of(&lib.root, &id)?)
}

#[tauri::command]
pub async fn plugin_cache_get(lib: State<'_, Library>, id: String, key: String) -> Result<Response, String> {
    active_row(&lib, &id)?;
    let path = file_of(&lib.root, &id, &key)?;
    match fs::read(&path) {
        Ok(bytes) => Ok(Response::new(bytes)),
        Err(e) if e.kind() == ErrorKind::NotFound => Err("NOT_FOUND".into()),
        Err(e) => Err(err(e)),
    }
}

#[tauri::command]
pub async fn plugin_cache_set(lib: State<'_, Library>, request: Request<'_>) -> Result<(), String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
            .ok_or_else(|| format!("Missing {name} header"))
    };
    let id = header("x-plugin-id")?;
    let key = header("x-cache-key")?;
    active_row(&lib, &id)?;
    let bytes = body_bytes(request.body())?;
    let dir = dir_of(&lib.root, &id)?;
    let path = file_of(&lib.root, &id, &key)?;
    check_quota(&dir, &key, bytes.len() as u64)?;
    fs::create_dir_all(&dir).map_err(err)?;
    write_atomic(&path, &bytes)
}

#[tauri::command]
pub async fn plugin_cache_remove(lib: State<'_, Library>, id: String, key: String) -> Result<(), String> {
    active_row(&lib, &id)?;
    let path = file_of(&lib.root, &id, &key)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(err(e)),
    }
}

/// Download a file directly into the plugin's cache, enforcing `network:<domain>` on every redirect,
/// streaming to disk with quota and optional SHA-256 verification.
#[tauri::command]
pub async fn plugin_cache_fetch(
    lib: State<'_, Library>,
    id: String,
    key: String,
    url: String,
    sha256: Option<String>,
) -> Result<CacheEntry, String> {
    let r = active_row(&lib, &id)?;
    let dir = dir_of(&lib.root, &id)?;
    let dest = file_of(&lib.root, &id, &key)?;
    let parsed = Url::parse(&url).map_err(|_| format!("{url:?} is not a web address"))?;
    may_ask(&r.granted, &parsed)?;

    let expected_hash = match sha256 {
        Some(h) if !h.is_empty() => {
            let clean = h.trim().to_ascii_lowercase();
            if clean.len() != 64 || !clean.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("sha256 must be 64 hex characters".into());
            }
            Some(clean)
        }
        _ => None,
    };

    let granted = r.granted;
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
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| chain(&e))?;

    let mut response = client.get(parsed).send().await.map_err(|e| chain(&e))?;
    if !response.status().is_success() {
        return Err(format!("The server answered with {}", response.status().as_u16()));
    }
    if let Some(len) = response.content_length() {
        check_quota(&dir, &key, len)?;
    }

    fs::create_dir_all(&dir).map_err(err)?;
    let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = dir.join(format!(".part-{}-{seq}", std::process::id()));

    let result: Result<u64, String> = async {
        let mut file = fs::File::create(&tmp).map_err(err)?;
        let mut hasher = Sha256::new();
        let mut total: u64 = 0;
        while let Some(chunk) = response.chunk().await.map_err(|e| chain(&e))? {
            total = total.saturating_add(chunk.len() as u64);
            if total > MAX_FILE {
                return Err(format!("The download is over {} MB", MAX_FILE / 1024 / 1024));
            }
            file.write_all(&chunk).map_err(err)?;
            hasher.update(&chunk);
        }
        file.flush().map_err(err)?;
        drop(file);
        check_quota(&dir, &key, total)?;
        if let Some(expected) = expected_hash {
            let actual: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
            if actual != expected {
                return Err("The downloaded file did not match its expected checksum".into());
            }
        }
        #[cfg(windows)]
        if dest.exists() {
            let _ = fs::remove_file(&dest);
        }
        fs::rename(&tmp, &dest).map_err(err)?;
        Ok(total)
    }
    .await;

    match result {
        Ok(size) => Ok(CacheEntry { key, size }),
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::package::tests::temp;

    #[test]
    fn keys_stay_flat_and_safe() {
        for good in ["en-ru.model.bin", "vocab_enru.spm", "v2.0-lex.s2t.bin", "a"] {
            assert!(is_key(good), "{good}");
        }
        for bad in ["", "../x", "a/b", "a\\b", ".hidden", "end.", "a..b", "CON.bin", "nul", "com1.txt", "has space.bin"] {
            assert!(!is_key(bad), "{bad:?}");
        }
    }

    #[test]
    fn cache_entries_and_quota_work() {
        let root = temp("cache");
        let dir = dir_of(&root, "MyPlugin").unwrap();
        fs::create_dir_all(&dir).unwrap();
        assert!(entries_in(&dir).unwrap().is_empty());
        write_atomic(&file_of(&root, "MyPlugin", "m.bin").unwrap(), b"hello").unwrap();
        let list = entries_in(&dir).unwrap();
        assert_eq!(list, vec![CacheEntry { key: "m.bin".into(), size: 5 }]);
        assert!(check_quota(&dir, "big.bin", MAX_FILE + 1).is_err());
        assert!(check_quota(&dir, "ok.bin", 1024).is_ok());
        remove_cache(&root, "MyPlugin");
        assert!(!dir.exists());
        let _ = fs::remove_dir_all(root);
    }
}
