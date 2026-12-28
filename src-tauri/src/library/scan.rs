//! Finding the books in a folder and the folders inside it, to import them together. Nothing is read or changed here:
//! the page shows what there is, and imports what the reader picks (src/lib/library/importFolder.ts).

use std::collections::VecDeque;
use std::fs;
use std::path::Path;

use serde::Serialize;
use tauri::State;

use super::format::SUPPORTED;
use super::Library;

/// Somebody may pick a whole disk: this is where looking stops.
const MAX_FILES: usize = 20_000;
const MAX_LEVELS: usize = 20;

#[derive(Serialize, Debug, PartialEq)]
pub struct Found {
    path: String,
    name: String,
    /// The folders it is in, from the picked one down (without that one).
    dirs: Vec<String>,
    size: u64,
}

#[derive(Serialize)]
pub struct FoundFolder {
    root: String,
    name: String,
    files: Vec<Found>,
    /// There was more than is looked at.
    more: bool,
}

/// `skip` is the app's own library, which holds copies of the books that are in it already.
fn scan(root: &Path, skip: &Path, max: usize) -> Result<FoundFolder, String> {
    if !root.is_dir() {
        return Err("That is not a folder".into());
    }
    let skip = skip.canonicalize().ok();
    let mut found = FoundFolder {
        root: root.to_string_lossy().into_owned(),
        name: root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        files: vec![],
        more: false,
    };
    let mut waiting = VecDeque::from([(root.to_path_buf(), Vec::<String>::new())]);
    while let Some((dir, dirs)) = waiting.pop_front() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            // The picked one has to open; one inside it that is not ours to read is passed by.
            Err(e) if dirs.is_empty() => return Err(format!("Could not open the folder: {e}")),
            Err(_) => continue,
        };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            // Links are not followed: one can lead back to where it is.
            let Ok(kind) = entry.file_type() else { continue };
            if name.starts_with('.') || kind.is_symlink() {
                continue;
            }
            let path = entry.path();
            if kind.is_dir() {
                if dirs.len() < MAX_LEVELS && (skip.is_none() || path.canonicalize().ok() != skip) {
                    waiting.push_back((path, dirs.iter().cloned().chain([name]).collect()));
                }
                continue;
            }
            let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
            if !SUPPORTED.contains(&ext.as_str()) {
                continue;
            }
            if found.files.len() == max {
                found.more = true;
                return Ok(found);
            }
            let size = entry.metadata().map(|m| m.len()).unwrap_or_default();
            found.files.push(Found { path: path.to_string_lossy().into_owned(), name, dirs: dirs.clone(), size });
        }
    }
    Ok(found)
}

#[tauri::command]
pub async fn scan_folder(lib: State<'_, Library>, path: String) -> Result<FoundFolder, String> {
    let skip = lib.root.clone();
    tauri::async_runtime::spawn_blocking(move || scan(Path::new(&path), &skip, MAX_FILES)).await.map_err(super::err)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn books_are_found_in_folders_inside_folders() {
        let root = std::env::temp_dir().join(format!("readahead-scan-{}", std::process::id())).join("Books");
        let _ = fs::remove_dir_all(&root);
        for file in ["loose.EPUB", "Asimov/Robots/i robot.fb2", "Asimov/foundation.pdf", "Asimov/cover.jpg", ".hidden/x.epub", "Asimov/._foundation.pdf", "own/books/copy.epub"] {
            let path = root.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "book").unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(&root, root.join("Asimov/around")).unwrap();
        let own = root.join("own");
        let found = scan(&root, &own, 100).unwrap();
        assert_eq!(found.name, "Books");
        let seen: Vec<_> = found.files.iter().map(|f| (f.dirs.join("/"), f.name.as_str(), f.size)).collect();
        assert_eq!(seen, [("".into(), "loose.EPUB", 4), ("Asimov".into(), "foundation.pdf", 4), ("Asimov/Robots".into(), "i robot.fb2", 4)]);
        assert!(!found.more);
        let some = scan(&root, &own, 2).unwrap();
        assert_eq!((some.files.len(), some.more), (2, true));
        assert!(scan(&root.join("loose.EPUB"), &own, 9).is_err());
        assert!(scan(&root.join("gone"), &own, 9).is_err());
    }
}
