//! A plugin writing its notes where the reader wants them (`fs:folder`): text files, in the one folder picked for it
//! and nowhere else.

use std::{
    fs,
    path::{Path, PathBuf},
};

use rusqlite::params;
use serde::Serialize;
use tauri::{AppHandle, State, WebviewWindow};

use super::{allowed, changed};
use crate::library::{err, write_atomic, Library};

const PERMISSION: &str = "fs:folder";
const MAX_FILE: usize = 10 * 1024 * 1024;
const MAX_LIST: usize = 5000;
/// Kinds of file that only hold text: nothing the system would run.
const KINDS: &[&str] = &["md", "markdown", "txt", "json", "csv", "tsv", "html", "xml", "yaml", "yml", "org", "tex", "bib", "opml"];

/// One name in a path: any letters, as in a book's title, but nothing with a meaning to the system. Not hidden files
/// either: a folder of notes may be a repository or a vault, whose own settings are not the plugin's to change.
fn is_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim().to_ascii_lowercase();
    let device = matches!(stem.as_str(), "con" | "prn" | "aux" | "nul")
        || (stem.len() == 4 && (stem.starts_with("com") || stem.starts_with("lpt")) && stem.ends_with(|c: char| c.is_ascii_digit()));
    !name.is_empty()
        && name.len() <= 240
        && !name.starts_with('.')
        && !name.ends_with(['.', ' '])
        && !name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        && !name.chars().any(char::is_control)
        && !device
}

/// Where `path` is in the picked folder. "" is the folder itself.
fn inside(root: &Path, path: &str) -> Result<PathBuf, String> {
    let names: Vec<&str> = path.split('/').filter(|_| !path.is_empty()).collect();
    if names.len() > 12 || !names.iter().all(|n| is_name(n)) {
        return Err(format!("{path:?} cannot be used as a file name"));
    }
    let root = root.canonicalize().map_err(|_| "The folder picked for the plugin is not there any more")?;
    let whole = names.iter().fold(root.clone(), |at, n| at.join(n));
    // A link in the folder may lead out of it: go by where the part that exists really is.
    let there = whole.ancestors().find(|p| p.exists()).unwrap_or(&root).canonicalize().map_err(err)?;
    if !there.starts_with(&root) {
        return Err(format!("{path:?} is outside the plugin's folder"));
    }
    Ok(whole)
}

fn text_file(root: &Path, path: &str) -> Result<PathBuf, String> {
    let kind = path.rsplit_once('.').map(|(_, k)| k.to_ascii_lowercase()).unwrap_or_default();
    if !KINDS.contains(&kind.as_str()) {
        return Err(format!("{path:?}: a plugin can only use text files ({})", KINDS.join(", ")));
    }
    inside(root, path)
}

fn folder_of(lib: &Library, id: &str) -> Result<PathBuf, String> {
    allowed(&*lib.db()?, id, PERMISSION)?.folder.map(PathBuf::from).ok_or_else(|| "No folder has been picked yet".into())
}

/// Ask the reader for the plugin's folder. Returns the one it has afterwards: the old one if they cancelled.
#[tauri::command]
pub async fn plugin_choose_folder(app: AppHandle, window: WebviewWindow, lib: State<'_, Library>, id: String) -> Result<Option<String>, String> {
    let old = allowed(&*lib.db()?, &id, PERMISSION)?.folder;
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        let dialog = app.dialog().file().set_parent(&window);
        let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_folder()).await.map_err(err)?;
        let Some(folder) = picked.and_then(|p| p.into_path().ok()) else { return Ok(old) };
        let folder = folder.to_string_lossy().into_owned();
        lib.db()?.execute("UPDATE plugins SET folder = ?2 WHERE id = ?1", params![id, folder]).map_err(err)?;
        changed(&app, &id, false);
        Ok(Some(folder))
    }
    // Android gives out folders as links that only its own calls can write to.
    #[cfg(mobile)]
    {
        let _ = (app, window, old);
        Err("Folders cannot be picked on a phone yet".into())
    }
}

#[tauri::command]
pub async fn plugin_folder_write(lib: State<'_, Library>, id: String, path: String, text: String) -> Result<(), String> {
    if text.len() > MAX_FILE {
        return Err(format!("A file can be up to {} MB", MAX_FILE / 1024 / 1024));
    }
    write_atomic(&text_file(&folder_of(&lib, &id)?, &path)?, text.as_bytes())
}

/// The text of a file, or None if there is no such file.
#[tauri::command]
pub async fn plugin_folder_read(lib: State<'_, Library>, id: String, path: String) -> Result<Option<String>, String> {
    let file = text_file(&folder_of(&lib, &id)?, &path)?;
    let Ok(about) = fs::metadata(&file) else { return Ok(None) };
    if about.len() > MAX_FILE as u64 {
        return Err(format!("{path:?} is over {} MB", MAX_FILE / 1024 / 1024));
    }
    fs::read(file).map(|b| Some(String::from_utf8_lossy(&b).into_owned())).map_err(err)
}

#[derive(Serialize)]
pub struct Entry {
    name: String,
    folder: bool,
}

/// What is in a folder inside the plugin's: the files it could use, and folders.
#[tauri::command]
pub async fn plugin_folder_list(lib: State<'_, Library>, id: String, path: String) -> Result<Vec<Entry>, String> {
    let dir = inside(&folder_of(&lib, &id)?, &path)?;
    let Ok(entries) = fs::read_dir(dir) else { return Ok(Vec::new()) };
    let mut list: Vec<Entry> = entries
        .filter_map(|e| {
            let e = e.ok()?;
            Some(Entry { name: e.file_name().into_string().ok()?, folder: e.file_type().ok()?.is_dir() })
        })
        .filter(|e| is_name(&e.name) && (e.folder || text_kind(&e.name)))
        .take(MAX_LIST)
        .collect();
    list.sort_by(|a, b| b.folder.cmp(&a.folder).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(list)
}

fn text_kind(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, k)| KINDS.contains(&k.to_ascii_lowercase().as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::package::tests::temp;

    #[test]
    fn a_plugin_stays_in_its_folder() {
        let root = temp("folder");
        for good in ["Notes.md", "Лев Толстой/Анна Каренина.md", "a/b/c.txt", "What a day!.md"] {
            assert!(text_file(&root, good).unwrap().starts_with(root.canonicalize().unwrap()), "{good}");
        }
        for bad in [
            "../up.md", "a/../../up.md", "/etc/up.md", "C:/up.md", "C:up.md", "..\\up.md", "a\\..\\up.md", "", ".git/hooks/x.txt", ".hidden.md",
            "run.bat", "run.exe", "app.js", "a.lnk", "noending", "con.md", "NUL.txt", "com1.md", "a//b.md", "file.md:stream", "x.md ", "x.md.",
        ] {
            assert!(text_file(&root, bad).is_err(), "{bad:?}");
        }
        assert!(inside(&root, "").is_ok(), "the folder itself can be listed");
        let _ = fs::remove_dir_all(root);
    }

    #[cfg(windows)]
    #[test]
    fn a_link_out_of_the_folder_is_not_followed() {
        let root = temp("link");
        let (inner, outer) = (root.join("inner"), root.join("outer"));
        fs::create_dir_all(&inner).unwrap();
        fs::create_dir_all(&outer).unwrap();
        // A junction: unlike a symbolic link, anyone can make one.
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(inner.join("out")).arg(&outer).output().unwrap();
        assert!(made.status.success());
        assert!(text_file(&inner, "out/x.md").unwrap_err().contains("outside"));
        let _ = fs::remove_dir(inner.join("out"));
        let _ = fs::remove_dir_all(root);
    }
}
