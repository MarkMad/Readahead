//! Saving a picture from a book: to the place picked for it (a computer, which asks with a save dialog), or into
//! Downloads/Readahead (a phone, where it then shows in the Files app and the gallery).

use base64::Engine;
use std::{fs, path::PathBuf};
use tauri::{ipc::Request, AppHandle, Manager};

use crate::library::body_bytes;

/// A header's text, sent in base64 (headers carry ASCII only, and names are often in other scripts).
fn header(request: &Request<'_>, name: &str) -> Option<String> {
    let value = request.headers().get(name)?.to_str().ok()?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(value).ok()?;
    String::from_utf8(bytes).ok()
}

/// A name a file system takes: no path separators or characters Windows refuses, and not empty.
fn file_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c })
        .collect();
    let clean = clean.trim().trim_matches('.').to_owned();
    if clean.is_empty() { "picture".into() } else { clean }
}

/// `dir/name`, or `name (2)`, `name (3)`… when that is taken.
fn free_path(dir: &std::path::Path, name: &str) -> PathBuf {
    let path = dir.join(name);
    if !path.exists() {
        return path;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (name, String::new()),
    };
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .expect("some number is free")
}

/// Writes the request's bytes to `x-path`, or, without one, to Downloads/Readahead as `x-name`. Returns where.
#[tauri::command]
pub async fn save_picture(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let bytes = body_bytes(request.body())?;
    let path = match header(&request, "x-path") {
        Some(path) => PathBuf::from(path),
        None => {
            let name = file_name(&header(&request, "x-name").ok_or("Missing x-name header")?);
            let dir = app.path().download_dir().map_err(|e| e.to_string())?.join("Readahead");
            fs::create_dir_all(&dir).map_err(|e| format!("Couldn't make {}: {e}", dir.display()))?;
            free_path(&dir, &name)
        }
    };
    fs::write(&path, &bytes).map_err(|e| format!("Couldn't save {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Writes an image into the app's share cache for Android's share sheet, keeping only the latest shared file.
#[tauri::command]
pub async fn share_picture(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let bytes = body_bytes(request.body())?;
    let name = file_name(&header(&request, "x-name").unwrap_or_else(|| "quote.png".into()));
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("share");
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't make {}: {e}", dir.display()))?;
    let path = dir.join(&name);
    fs::write(&path, &bytes).map_err(|e| format!("Couldn't save {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_made_safe() {
        assert_eq!(file_name("Анна: глава 1/рис?.png"), "Анна_ глава 1_рис_.png");
        assert_eq!(file_name("  ..  "), "picture");
    }

    #[test]
    fn a_taken_name_gets_a_number() {
        let dir = std::env::temp_dir().join(format!("readahead-pictures-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.png"), b"x").unwrap();
        fs::write(dir.join("a (2).png"), b"x").unwrap();
        assert_eq!(free_path(&dir, "a.png"), dir.join("a (3).png"));
        assert_eq!(free_path(&dir, "b.png"), dir.join("b.png"));
        fs::remove_dir_all(&dir).unwrap();
    }
}
