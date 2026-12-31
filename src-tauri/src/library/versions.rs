//! Saved checkpoints ("versions") of an edited book, kept beside the book's files under `books/versions/<id>/`.
//! Each version is a full copy of the book file with a user-chosen label and timestamp, so the reader can snapshot
//! progress, compare or export older drafts, and roll back without losing newer work.

use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use serde::{Deserialize, Serialize};
use tauri::{
    ipc::{Request, Response},
    State,
};

use super::{
    body_bytes, err,
    format::{percent_decode, safe_file_name},
    now, write_atomic, Library,
};

static SEQ: AtomicU64 = AtomicU64::new(0);
const MAX_LABEL: usize = 120;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BookVersion {
    pub id: String,
    pub label: String,
    pub saved_at: i64,
    pub size: u64,
}

impl BookVersion {
    pub(crate) fn is_safe(&self) -> bool {
        is_safe_id(&self.id)
    }
}

fn is_safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

impl Library {
    pub(crate) fn versions_dir(&self, book_id: &str) -> PathBuf {
        self.root.join("books").join("versions").join(safe_file_name(book_id))
    }

    fn versions_index(&self, book_id: &str) -> PathBuf {
        self.versions_dir(book_id).join("index.json")
    }

    pub(crate) fn version_file(&self, book_id: &str, version_id: &str, format: &str) -> PathBuf {
        self.versions_dir(book_id).join(format!("{version_id}.{format}"))
    }

    pub(crate) fn load_versions(&self, book_id: &str) -> Result<Vec<BookVersion>, String> {
        let index = self.versions_index(book_id);
        if !index.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(&index).map_err(err)?;
        serde_json::from_str(&raw).map_err(err)
    }

    pub(crate) fn store_versions(&self, book_id: &str, versions: &[BookVersion]) -> Result<(), String> {
        let dir = self.versions_dir(book_id);
        if versions.is_empty() {
            let _ = fs::remove_dir_all(&dir);
            return Ok(());
        }
        fs::create_dir_all(&dir).map_err(err)?;
        let json = serde_json::to_vec_pretty(versions).map_err(err)?;
        write_atomic(&self.versions_index(book_id), &json)
    }

    pub fn list_versions(&self, book_id: &str) -> Result<Vec<BookVersion>, String> {
        let format = self.format_of(book_id)?;
        let mut list = self.load_versions(book_id)?;
        // Drop entries whose backing file disappeared outside the app.
        list.retain(|v| is_safe_id(&v.id) && self.version_file(book_id, &v.id, &format).exists());
        Ok(list)
    }

    pub fn save_version(&self, book_id: &str, label: &str, bytes: &[u8]) -> Result<BookVersion, String> {
        if bytes.is_empty() {
            return Err("The book version is empty".into());
        }
        let format = self.format_of(book_id)?;
        let dir = self.versions_dir(book_id);
        fs::create_dir_all(&dir).map_err(err)?;
        let saved_at = now();
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let id = format!("v-{saved_at}-{n}");
        let clean_label: String = label.trim().chars().take(MAX_LABEL).collect();
        let entry = BookVersion {
            id: id.clone(),
            label: clean_label,
            saved_at,
            size: bytes.len() as u64,
        };
        write_atomic(&self.version_file(book_id, &id, &format), bytes)?;
        let mut all = self.load_versions(book_id)?;
        all.insert(0, entry.clone());
        self.store_versions(book_id, &all)?;
        Ok(entry)
    }

    pub fn read_version(&self, book_id: &str, version_id: &str) -> Result<Vec<u8>, String> {
        if !is_safe_id(version_id) {
            return Err("Invalid version id".into());
        }
        let format = self.format_of(book_id)?;
        fs::read(self.version_file(book_id, version_id, &format))
            .map_err(|e| format!("Could not read book version: {e}"))
    }

    pub fn delete_version(&self, book_id: &str, version_id: &str) -> Result<(), String> {
        if !is_safe_id(version_id) {
            return Err("Invalid version id".into());
        }
        let format = self.format_of(book_id)?;
        let _ = fs::remove_file(self.version_file(book_id, version_id, &format));
        let mut all = self.load_versions(book_id)?;
        all.retain(|v| v.id != version_id);
        self.store_versions(book_id, &all)
    }

    pub(crate) fn remove_all_versions(&self, book_id: &str) {
        let _ = fs::remove_dir_all(self.versions_dir(book_id));
    }
}

#[tauri::command]
pub async fn list_book_versions(lib: State<'_, Library>, id: String) -> Result<Vec<BookVersion>, String> {
    lib.list_versions(&id)
}

/// Save a named snapshot of a book. Raw body = the book bytes; headers `x-book-id` and optional `x-version-label` (percent-encoded).
#[tauri::command]
pub async fn save_book_version(lib: State<'_, Library>, request: Request<'_>) -> Result<BookVersion, String> {
    let bytes = body_bytes(request.body())?;
    let id = request
        .headers()
        .get("x-book-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing x-book-id header")?;
    let label = request
        .headers()
        .get("x-version-label")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .unwrap_or_default();
    lib.save_version(id, &label, &bytes)
}

#[tauri::command]
pub async fn read_book_version(lib: State<'_, Library>, id: String, version_id: String) -> Result<Response, String> {
    lib.read_version(&id, &version_id).map(Response::new)
}

#[tauri::command]
pub async fn delete_book_version(lib: State<'_, Library>, id: String, version_id: String) -> Result<(), String> {
    lib.delete_version(&id, &version_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::Removal;

    #[test]
    fn versions_save_list_read_delete_and_clean_up_with_book() {
        let root = std::env::temp_dir().join(format!("readahead-versions-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let lib = Library::open(root.clone()).unwrap();
        let added = lib.add_book(b"initial epub bytes", "epub", "Draft Book").unwrap();
        let id = &added.book.id;

        assert!(lib.list_versions(id).unwrap().is_empty());

        let v1 = lib.save_version(id, "Draft 1", b"version one bytes").unwrap();
        let v2 = lib.save_version(id, "Draft 2", b"version two bytes!").unwrap();
        let list = lib.list_versions(id).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].id, v2.id);
        assert_eq!(list[1].id, v1.id);
        assert_eq!(lib.read_version(id, &v1.id).unwrap(), b"version one bytes");
        assert!(lib.read_version(id, "../escape").is_err());

        lib.delete_version(id, &v1.id).unwrap();
        assert_eq!(lib.list_versions(id).unwrap().len(), 1);

        lib.remove(id, Removal::ThisDevice).unwrap();
        assert!(!lib.versions_dir(id).exists());
        let _ = fs::remove_dir_all(&root);
    }
}
