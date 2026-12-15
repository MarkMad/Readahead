//! Syncing reading data between devices.
//!
//! A sync is "read the shared document, merge it with this device's data, write
//! both sides back". The document and the merge rules live in `state`; this file
//! holds the provider interface, the engine that moves data between the database
//! and the document, and the commands the UI calls.
//!
//! A provider only has to store one small JSON file, so adding another service
//! (WebDAV, Dropbox, ...) means implementing `Provider` and teaching `provider()`
//! about it. Two exist: a plain folder (point it at Dropbox, Syncthing, a NAS...)
//! and a "Readahead" folder in Google Drive.

mod folder;
pub(crate) mod gdrive;
pub mod state;

use crate::library::{err, now, Library, Removal};
use async_trait::async_trait;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use state::{merge, BookState, BookmarkState, CatalogState, CharacterState, FolderState, HighlightState, ProgressState, SyncState, TagState, Tombstone};
use std::{
    collections::BTreeMap,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::State;

/// The file every provider stores.
pub const FILE_NAME: &str = "readahead-sync.json";
#[cfg(desktop)]
// A development build keeps its own sign-in, so disconnecting it leaves the real app's alone.
const KEYRING_SERVICE: &str = if cfg!(debug_assertions) { "dev.readahead.app.dev" } else { "dev.readahead.app" };

/// Somewhere to keep the sync document and the book files ("blobs", named like
/// `book-<id>.epub` and `cover-<id>.jpg`). All calls are whole-file: there is no
/// locking, so two devices syncing at the very same moment can overwrite each
/// other's document, but because merging is idempotent the next sync repairs it.
/// Blobs are named by content hash, so they never conflict.
#[async_trait]
pub trait Provider: Send + Sync {
    /// The stored document, or `None` if nothing has been uploaded yet.
    async fn read(&self) -> Result<Option<Vec<u8>>, String>;
    async fn write(&self, data: Vec<u8>) -> Result<(), String>;
    /// Names of all stored blobs.
    async fn list_blobs(&self) -> Result<Vec<String>, String>;
    async fn read_blob(&self, name: &str) -> Result<Vec<u8>, String>;
    async fn write_blob(&self, name: &str, data: Vec<u8>) -> Result<(), String>;
    async fn delete_blob(&self, name: &str) -> Result<(), String>;
}

// ----- settings ---------------------------------------------------------------

fn meta_get(db: &Connection, key: &str) -> Option<String> {
    db.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
        .optional()
        .ok()
        .flatten()
}

fn meta_set(db: &Connection, key: &str, value: Option<&str>) -> Result<(), String> {
    match value {
        Some(v) => db.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, v],
        ),
        None => db.execute("DELETE FROM meta WHERE key = ?1", [key]),
    }
    .map(|_| ())
    .map_err(err)
}

/// Secrets (the Google refresh token and client secret) go to the OS credential store on a
/// computer. Phones have no such store the app can reach, so there they are kept in the
/// app's private database (which other apps cannot read).
#[cfg(desktop)]
fn secret_get(_lib: &Library, name: &str) -> Option<String> {
    keyring::Entry::new(KEYRING_SERVICE, name).ok()?.get_password().ok()
}

#[cfg(desktop)]
fn secret_set(_lib: &Library, name: &str, value: &str) -> Result<(), String> {
    keyring::Entry::new(KEYRING_SERVICE, name)
        .map_err(err)?
        .set_password(value)
        .map_err(|e| format!("Could not save to the system credential store: {e}"))
}

#[cfg(desktop)]
fn secret_clear(_lib: &Library, name: &str) {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, name) {
        let _ = entry.delete_credential();
    }
}

#[cfg(mobile)]
fn secret_get(lib: &Library, name: &str) -> Option<String> {
    let db = lib.db.lock().ok()?;
    meta_get(&db, &format!("secret.{name}"))
}

#[cfg(mobile)]
fn secret_set(lib: &Library, name: &str, value: &str) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    meta_set(&db, &format!("secret.{name}"), Some(value))
}

#[cfg(mobile)]
fn secret_clear(lib: &Library, name: &str) {
    if let Ok(db) = lib.db.lock() {
        let _ = meta_set(&db, &format!("secret.{name}"), None);
    }
}

/// The Google OAuth client built into this release, if there is one. It is read from
/// the environment when the app is compiled (`READAHEAD_GOOGLE_CLIENT_ID` and
/// `READAHEAD_GOOGLE_CLIENT_SECRET`), so it never has to be committed. For a desktop
/// app Google does not treat the secret as confidential.
fn builtin_client() -> Option<(String, String)> {
    let id = option_env!("READAHEAD_GOOGLE_CLIENT_ID")?;
    let secret = option_env!("READAHEAD_GOOGLE_CLIENT_SECRET")?;
    (!id.is_empty() && !secret.is_empty()).then(|| (id.to_string(), secret.to_string()))
}

const REFRESH_TOKEN: &str = "gdrive-refresh-token";
const CLIENT_SECRET: &str = "gdrive-client-secret";

fn provider(lib: &Library) -> Result<Box<dyn Provider>, String> {
    let (kind, folder, client_id) = {
        let db = lib.db.lock().map_err(err)?;
        (meta_get(&db, "sync.provider"), meta_get(&db, "sync.folder"), meta_get(&db, "sync.gdrive.client_id"))
    };
    match kind.as_deref() {
        Some("folder") => Ok(Box::new(folder::Folder::new(folder.ok_or("No sync folder is set")?.into()))),
        Some("gdrive") => {
            // A client of the user's own (set under Advanced) takes precedence over the built-in one.
            let (id, secret) = match client_id {
                Some(id) => (id, secret_get(lib, CLIENT_SECRET).ok_or("Google Drive is not connected")?),
                None => builtin_client().ok_or("Google Drive is not set up")?,
            };
            let token = secret_get(lib, REFRESH_TOKEN).ok_or("Google Drive is not connected")?;
            Ok(Box::new(gdrive::Drive::new(id, secret, token)))
        }
        _ => Err("Sync is not set up".into()),
    }
}

// ----- database <-> document --------------------------------------------------

/// Everything this device has to say about its books. Books with nothing to report are left out.
fn read_local(db: &Connection) -> Result<SyncState, String> {
    let mut books = BTreeMap::new();
    let mut stmt = db
        .prepare(
            "SELECT id, title, author, format, location, progress, page, total_pages, last_read_at,
                    COALESCE(sync_since, added_at), folder_id, folder_at, read, read_at, details, meta_at,
                    file_stored_at, cover, cover_at
             FROM books WHERE sync_enabled = 1",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            let location: Option<String> = r.get(4)?;
            let last: Option<i64> = r.get(8)?;
            Ok((
                r.get::<_, String>(0)?,
                BookState {
                    title: r.get(1)?,
                    author: r.get(2)?,
                    format: r.get(3)?,
                    added_at: r.get(9)?,
                    progress: location.zip(last).map(|(location, last_read_at)| ProgressState {
                        location,
                        progress: r.get(5).unwrap_or(0.0),
                        page: r.get(6).ok().flatten(),
                        total_pages: r.get(7).ok().flatten(),
                        last_read_at,
                    }),
                    folder_id: r.get(10)?,
                    folder_at: r.get(11)?,
                    read: r.get::<_, Option<i64>>(12)?.map(|v| v != 0),
                    read_at: r.get(13)?,
                    details: r.get(14)?,
                    meta_at: r.get(15)?,
                    // Only an edit that is stored for other devices to fetch: one still to upload is told after.
                    file_at: r.get(16)?,
                    cover_at: r.get(18)?,
                    cover: if r.get::<_, i64>(18)? > 0 { Some(r.get::<_, Option<String>>(17)?.unwrap_or_default()) } else { None },
                    ..Default::default()
                },
            ))
        })
        .map_err(err)?;
    for row in rows {
        let (id, mut book) = row.map_err(err)?;

        let mut q = db
            .prepare(
                "SELECT cfi, section, color, style, text, progress, created_at, updated_at, note
                 FROM highlights WHERE book_id = ?1 ORDER BY created_at",
            )
            .map_err(err)?;
        book.highlights = q
            .query_map([&id], |r| {
                Ok(HighlightState {
                    cfi: r.get(0)?,
                    section: r.get(1)?,
                    color: r.get(2)?,
                    style: r.get(3)?,
                    text: r.get(4)?,
                    progress: r.get(5)?,
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                    note: r.get(8)?,
                })
            })
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;

        let mut q = db
            .prepare(
                "SELECT cfi, name, section, label, excerpt, progress, created_at, updated_at
                 FROM bookmarks WHERE book_id = ?1 ORDER BY created_at",
            )
            .map_err(err)?;
        book.bookmarks = q
            .query_map([&id], |r| {
                Ok(BookmarkState {
                    cfi: r.get(0)?,
                    name: r.get(1)?,
                    section: r.get(2)?,
                    label: r.get(3)?,
                    excerpt: r.get(4)?,
                    progress: r.get(5)?,
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            })
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;

        let mut q = db
            .prepare(
                "SELECT id, name, aliases, about, quotes, cfi, progress, created_at, updated_at
                 FROM characters WHERE book_id = ?1 ORDER BY created_at",
            )
            .map_err(err)?;
        book.characters = q
            .query_map([&id], |r| {
                Ok(CharacterState {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    aliases: r.get(2)?,
                    about: r.get(3)?,
                    quotes: r.get(4)?,
                    cfi: r.get(5)?,
                    progress: r.get(6)?,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                })
            })
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;

        let mut q = db
            .prepare("SELECT kind, cfi, deleted_at FROM tombstones WHERE book_id = ?1 AND kind != 'book'")
            .map_err(err)?;
        book.tombstones = q
            .query_map([&id], |r| Ok(Tombstone { kind: r.get(0)?, cfi: r.get(1)?, deleted_at: r.get(2)? }))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;

        let mut q = db
            .prepare("SELECT name, removed, updated_at FROM book_tags WHERE book_id = ?1 ORDER BY key")
            .map_err(err)?;
        book.tags = q
            .query_map([&id], |r| {
                Ok(TagState { name: r.get(0)?, removed: r.get::<_, i64>(1)? != 0, updated_at: r.get(2)? })
            })
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;

        // Every book is listed, even with nothing read yet: other devices fetch it from here.
        books.insert(id, book);
    }
    // Books removed on this device, so they go from the others too.
    let mut q = db
        .prepare("SELECT book_id, deleted_at FROM tombstones WHERE kind = 'book'")
        .map_err(err)?;
    let removed = q
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    for (id, at) in removed {
        books.entry(id).or_insert_with(|| BookState { removed_at: Some(at), ..Default::default() });
    }
    let mut q = db.prepare("SELECT id, name, parent_id, deleted, updated_at FROM folders").map_err(err)?;
    let folders = q
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                FolderState { name: r.get(1)?, parent_id: r.get(2)?, deleted: r.get::<_, i64>(3)? != 0, updated_at: r.get(4)? },
            ))
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    let mut q = db.prepare("SELECT url, name, removed, updated_at FROM catalogs").map_err(err)?;
    let catalogs = q
        .query_map([], |r| {
            Ok((r.get(0)?, CatalogState { name: r.get(1)?, removed: r.get::<_, i64>(2)? != 0, updated_at: r.get(3)? }))
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    Ok(SyncState { version: 1, books, folders, catalogs })
}

/// Write the merged state into the database. Books this device doesn't have are skipped
/// (they stay in the document, and arrive when the book is imported here).
/// Returns how many books changed.
fn apply(db: &mut Connection, local: &SyncState, merged: &SyncState) -> Result<usize, String> {
    let tx = db.transaction().map_err(err)?;
    let mut changed = 0;
    // Folders and tags are only overwritten by something at least as new: they may
    // have been edited here while the sync was waiting for the network.
    for (id, f) in &merged.folders {
        tx.execute(
            "INSERT INTO folders (id, name, parent_id, deleted, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id,
                 deleted = excluded.deleted, updated_at = excluded.updated_at
             WHERE excluded.updated_at >= folders.updated_at",
            params![id, f.name, f.parent_id, f.deleted, f.updated_at],
        )
        .map_err(err)?;
    }
    for (url, c) in &merged.catalogs {
        tx.execute(
            "INSERT INTO catalogs (url, name, removed, updated_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(url) DO UPDATE SET name = excluded.name, removed = excluded.removed,
                 updated_at = excluded.updated_at
             WHERE excluded.updated_at >= catalogs.updated_at",
            params![url, c.name, c.removed, c.updated_at],
        )
        .map_err(err)?;
    }
    for url in local.catalogs.keys().filter(|url| !merged.catalogs.contains_key(*url)) {
        tx.execute("DELETE FROM catalogs WHERE url = ?1 AND removed = 1", [url]).map_err(err)?;
    }
    // Long-deleted folders that the merge has now forgotten.
    for id in local.folders.keys().filter(|id| !merged.folders.contains_key(*id)) {
        tx.execute("DELETE FROM folders WHERE id = ?1 AND deleted = 1", [id]).map_err(err)?;
    }
    for (id, book) in &merged.books {
        if book.is_removed() || local.books.get(id) == Some(book) {
            continue;
        }
        // Only books this device has and keeps in sync.
        let enabled = tx
            .query_row("SELECT sync_enabled FROM books WHERE id = ?1", [id], |r| r.get::<_, i64>(0))
            .optional()
            .map_err(err)?
            .is_some_and(|e| e != 0);
        if !enabled {
            continue;
        }
        changed += 1;

        tx.execute(
            "UPDATE books SET folder_id = ?2, folder_at = ?3 WHERE id = ?1 AND folder_at <= ?3",
            params![id, book.folder_id, book.folder_at],
        )
        .map_err(err)?;
        tx.execute(
            "UPDATE books SET read = ?2, read_at = ?3 WHERE id = ?1 AND read_at < ?3",
            params![id, book.read, book.read_at],
        )
        .map_err(err)?;
        tx.execute(
            "UPDATE books SET title = ?2, author = ?3, details = ?4, meta_at = ?5 WHERE id = ?1 AND meta_at < ?5",
            params![id, book.title, book.author, book.details, book.meta_at],
        )
        .map_err(err)?;
        for t in &book.tags {
            tx.execute(
                "INSERT INTO book_tags (book_id, key, name, removed, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(book_id, key) DO UPDATE SET name = excluded.name, removed = excluded.removed,
                     updated_at = excluded.updated_at
                 WHERE excluded.updated_at >= book_tags.updated_at",
                params![id, t.name.to_lowercase(), t.name, t.removed, t.updated_at],
            )
            .map_err(err)?;
        }

        if let Some(p) = &book.progress {
            tx.execute(
                "UPDATE books SET location = ?2, progress = ?3, page = ?4, total_pages = ?5, last_read_at = ?6
                 WHERE id = ?1",
                params![id, p.location, p.progress, p.page, p.total_pages, p.last_read_at],
            )
            .map_err(err)?;
        }

        tx.execute("DELETE FROM highlights WHERE book_id = ?1", [id]).map_err(err)?;
        for h in &book.highlights {
            tx.execute(
                "INSERT INTO highlights (book_id, cfi, section, color, style, text, progress, created_at, updated_at, note)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![id, h.cfi, h.section, h.color, h.style, h.text, h.progress, h.created_at, h.updated_at, h.note],
            )
            .map_err(err)?;
        }
        tx.execute("DELETE FROM bookmarks WHERE book_id = ?1", [id]).map_err(err)?;
        for m in &book.bookmarks {
            tx.execute(
                "INSERT INTO bookmarks (book_id, cfi, name, section, label, excerpt, progress, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![id, m.cfi, m.name, m.section, m.label, m.excerpt, m.progress, m.created_at, m.updated_at],
            )
            .map_err(err)?;
        }
        tx.execute("DELETE FROM characters WHERE book_id = ?1", [id]).map_err(err)?;
        for c in &book.characters {
            tx.execute(
                "INSERT INTO characters (book_id, id, name, aliases, about, quotes, cfi, progress, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![id, c.id, c.name, c.aliases, c.about, c.quotes, c.cfi, c.progress, c.created_at, c.updated_at],
            )
            .map_err(err)?;
        }
        tx.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind != 'book'", [id]).map_err(err)?;
        for t in &book.tombstones {
            tx.execute(
                "INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, ?2, ?3, ?4)",
                params![id, t.kind, t.cfi, t.deleted_at],
            )
            .map_err(err)?;
        }
    }
    tx.commit().map_err(err)?;
    Ok(changed)
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    /// Books on this device that changed: new reading position or notes, downloaded or removed.
    books_updated: usize,
    books_downloaded: usize,
    books_uploaded: usize,
    books_removed: usize,
    uploaded: bool,
    at: i64,
}

fn book_blob(id: &str, format: &str) -> String {
    format!("book-{id}.{format}")
}

/// The stored copy of a book's file as edited at `at`; the file as it first came when never edited.
fn edited_blob(id: &str, format: &str, at: i64) -> String {
    if at > 0 { format!("book-{id}.{at}.{format}") } else { book_blob(id, format) }
}

/// Put a file another device edited in place of this one's, keeping the file as it came the first time.
fn take_edited_file(lib: &Library, id: &str, format: &str, bytes: &[u8], at: i64) -> Result<(), String> {
    let file = lib.book_file(id, format);
    let original = lib.original_file(id, format);
    if !original.exists() && file.exists() {
        std::fs::copy(&file, &original).map_err(err)?;
    }
    std::fs::write(&file, bytes).map_err(err)?;
    let db = lib.db.lock().map_err(err)?;
    db.execute("UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1", params![id, at]).map_err(err)?;
    Ok(())
}

/// A book this device has, as it is on disk.
struct LocalBook {
    format: String,
    cover: Option<String>,
    /// Kept in sync (otherwise it stays on this device and sync leaves it alone).
    enabled: bool,
}

fn local_books(db: &Connection) -> Result<BTreeMap<String, LocalBook>, String> {
    let mut q = db.prepare("SELECT id, format, cover, sync_enabled FROM books").map_err(err)?;
    let rows = q
        .query_map([], |r| Ok((r.get::<_, String>(0)?, LocalBook { format: r.get(1)?, cover: r.get(2)?, enabled: r.get::<_, i64>(3)? != 0 })))
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err);
    rows
}

/// Fetch a book (and its cover) that another device added, and put it in the catalogue.
async fn download_book(
    lib: &Library,
    provider: &dyn Provider,
    id: &str,
    book: &BookState,
    blobs: &[String],
) -> Result<(), String> {
    // The book as last edited, if it was and that is stored; else as it came.
    let edited = edited_blob(id, &book.format, book.file_at);
    let (name, at) = if book.file_at > 0 && blobs.contains(&edited) { (edited, book.file_at) } else { (book_blob(id, &book.format), 0) };
    let bytes = provider.read_blob(&name).await?;
    std::fs::write(lib.book_file(id, &book.format), bytes).map_err(err)?;
    let cover_prefix = format!("cover-{id}.");
    let mut cover = None;
    if let Some(name) = blobs.iter().find(|n| n.starts_with(&cover_prefix)) {
        // A missing cover is no reason to fail the book.
        if let Ok(bytes) = provider.read_blob(name).await {
            let file = name["cover-".len()..].to_string();
            if std::fs::write(lib.root.join("covers").join(&file), bytes).is_ok() {
                cover = Some(file);
            }
        }
    }
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "INSERT OR IGNORE INTO books (id, title, author, format, cover, added_at, synced_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, if book.title.is_empty() { "Untitled" } else { &book.title }, book.author, book.format, cover, book.added_at.max(1), now()],
    )
    .map_err(err)?;
    db.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'book'", [id]).map_err(err)?;
    if at > 0 {
        db.execute("UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1", params![id, at]).map_err(err)?;
    }
    Ok(())
}

/// One full sync through `provider`. Problems with single book files are collected
/// and reported at the end, so one bad file doesn't stop the rest from syncing.
async fn run(lib: &Library, provider: &dyn Provider) -> Result<SyncReport, String> {
    let local = {
        let db = lib.db.lock().map_err(err)?;
        read_local(&db)?
    };
    let remote = match provider.read().await? {
        Some(bytes) => serde_json::from_slice::<SyncState>(&bytes)
            // Never overwrite a file we can't read: it may come from a newer version of the app.
            .map_err(|e| format!("The synced file could not be read ({e}). Nothing was changed."))?,
        None => SyncState::default(),
    };
    let at = now();
    let merged = merge(&local, &remote, at);
    let blobs = provider.list_blobs().await?;
    let mut report = SyncReport { at, ..Default::default() };
    let mut problems: Vec<String> = vec![];

    // Books another device added that this one lacks (and that weren't deleted from here on purpose).
    let (have, excluded) = {
        let db = lib.db.lock().map_err(err)?;
        let mut q = db.prepare("SELECT book_id FROM excluded").map_err(err)?;
        let excluded = q.query_map([], |r| r.get::<_, String>(0)).map_err(err)?.collect::<Result<Vec<_>, _>>().map_err(err)?;
        (local_books(&db)?, excluded)
    };
    for (id, book) in &merged.books {
        if book.is_removed() || have.contains_key(id) || excluded.contains(id) || book.format.is_empty() {
            continue;
        }
        if !blobs.contains(&book_blob(id, &book.format)) {
            continue; // its device hasn't uploaded it yet
        }
        match download_book(lib, provider, id, book, &blobs).await {
            Ok(()) => report.books_downloaded += 1,
            Err(e) => problems.push(format!("“{}”: {e}", book.title)),
        }
    }

    // Books another device removed (unless this one keeps that book to itself).
    for (id, book) in &merged.books {
        if book.is_removed() && have.get(id).is_some_and(|b| b.enabled) {
            match lib.remove(id, Removal::Follow) {
                Ok(()) => report.books_removed += 1,
                Err(e) => problems.push(e),
            }
        }
    }

    // Book files edited here: stored before the sync document tells other devices about them.
    let edits: Vec<(String, String, i64)> = {
        let db = lib.db.lock().map_err(err)?;
        let mut q = db
            .prepare("SELECT id, format, file_at FROM books WHERE sync_enabled = 1 AND file_at > file_stored_at")
            .map_err(err)?;
        let rows = q.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
        rows
    };
    let mut merged = merged;
    for (id, format, at) in edits {
        if merged.books.get(&id).is_none_or(|b| b.is_removed() || b.file_at > at) {
            continue; // removed, or edited later elsewhere: that edit wins below
        }
        match std::fs::read(lib.book_file(&id, &format)) {
            Ok(bytes) => match provider.write_blob(&edited_blob(&id, &format, at), bytes).await {
                Ok(()) => {
                    let db = lib.db.lock().map_err(err)?;
                    db.execute("UPDATE books SET file_stored_at = ?2 WHERE id = ?1", params![id, at]).map_err(err)?;
                    if let Some(b) = merged.books.get_mut(&id) {
                        b.file_at = b.file_at.max(at);
                    }
                    report.books_uploaded += 1;
                }
                Err(e) => problems.push(e),
            },
            Err(e) => problems.push(format!("Could not read the edited book: {e}")),
        }
    }
    let blobs = provider.list_blobs().await?;

    // Book files and covers another device changed later than this one did.
    for (id, book) in &merged.books {
        if book.is_removed() || !have.get(id).is_some_and(|b| b.enabled) || (book.file_at == 0 && book.cover_at == 0) {
            continue;
        }
        let (local_at, cover_at) = {
            let db = lib.db.lock().map_err(err)?;
            db.query_row("SELECT file_at, cover_at FROM books WHERE id = ?1", [id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
                .map_err(err)?
        };
        let name = edited_blob(id, &book.format, book.file_at);
        if book.file_at > local_at && blobs.contains(&name) {
            match provider.read_blob(&name).await {
                Ok(bytes) => match take_edited_file(lib, id, &book.format, &bytes, book.file_at) {
                    Ok(()) => report.books_updated += 1,
                    Err(e) => problems.push(e),
                },
                Err(e) => problems.push(e),
            }
        }
        if book.cover_at > cover_at {
            let cover = book.cover.clone().filter(|c| !c.is_empty());
            let fetched = match &cover {
                Some(c) => match provider.read_blob(&format!("cover-{c}")).await {
                    Ok(bytes) => std::fs::write(lib.root.join("covers").join(c), bytes).map_err(err),
                    Err(e) => Err(e),
                },
                None => Ok(()),
            };
            match fetched {
                Ok(()) => {
                    let db = lib.db.lock().map_err(err)?;
                    db.execute("UPDATE books SET cover = ?2, cover_at = ?3 WHERE id = ?1", params![id, cover, book.cover_at]).map_err(err)?;
                }
                // Not stored yet by the device that chose it: the next sync tries again.
                Err(e) => problems.push(e),
            }
        }
    }

    // Reading positions and notes.
    let changed = {
        let mut db = lib.db.lock().map_err(err)?;
        let n = apply(&mut db, &local, &merged)?;
        meta_set(&db, "sync.last", Some(&at.to_string()))?;
        n
    };
    report.books_updated = changed + report.books_removed;
    report.uploaded = merged != remote;
    if report.uploaded {
        provider.write(serde_json::to_vec(&merged).map_err(err)?).await?;
    }

    // This device's books that aren't stored yet, and stored files of removed books.
    for (id, b) in &have {
        if !b.enabled || merged.books.get(id).is_some_and(BookState::is_removed) {
            continue;
        }
        let name = book_blob(id, &b.format);
        let mut stored = blobs.contains(&name);
        if !stored {
            match std::fs::read(lib.book_file(id, &b.format)) {
                Ok(bytes) => match provider.write_blob(&name, bytes).await {
                    Ok(()) => {
                        report.books_uploaded += 1;
                        stored = true;
                    }
                    Err(e) => problems.push(e),
                },
                Err(e) => problems.push(format!("Could not read {name}: {e}")),
            }
        }
        if stored {
            let db = lib.db.lock().map_err(err)?;
            db.execute("UPDATE books SET synced_at = ?2 WHERE id = ?1", params![id, now()]).map_err(err)?;
        }
        if let Some(cover) = &b.cover {
            let name = format!("cover-{cover}");
            if !blobs.contains(&name) {
                if let Ok(bytes) = std::fs::read(lib.root.join("covers").join(cover)) {
                    if let Err(e) = provider.write_blob(&name, bytes).await {
                        problems.push(e);
                    }
                }
            }
        }
    }
    for name in &blobs {
        let id = name.split_once('-').and_then(|(_, rest)| rest.split('.').next()).unwrap_or("");
        // An edited file older than the latest edit, once that is stored.
        let parts: Vec<&str> = name.split('.').collect();
        if let (Some(book), true) = (merged.books.get(id), name.starts_with("book-") && parts.len() == 3) {
            let at: i64 = parts[1].parse().unwrap_or(i64::MAX);
            if at < book.file_at && blobs.contains(&edited_blob(id, &book.format, book.file_at)) {
                if let Err(e) = provider.delete_blob(name).await {
                    problems.push(e);
                }
                continue;
            }
        }
        if merged.books.get(id).is_some_and(BookState::is_removed) {
            if let Err(e) = provider.delete_blob(name).await {
                problems.push(e);
            }
        }
    }

    if !problems.is_empty() {
        let more = if problems.len() > 1 { format!(" (and {} more problems)", problems.len() - 1) } else { String::new() };
        return Err(format!("Synced, but: {}{more}", problems[0]));
    }
    Ok(report)
}

// ----- commands ---------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    /// "folder", "gdrive" or none.
    provider: Option<String>,
    folder: Option<String>,
    /// The user's own Google client, if they use one.
    gdrive_client_id: Option<String>,
    /// Whether this build has a Google client of its own, so signing in needs no setup.
    gdrive_builtin: bool,
    /// Books deleted from this device only, which syncing therefore skips.
    excluded: i64,
    last_sync: Option<i64>,
    /// Turned off for now: still set up (signed in, folder kept), but nothing syncs until it is turned on again.
    paused: bool,
}

#[tauri::command]
pub async fn sync_status(lib: State<'_, Library>) -> Result<SyncStatus, String> {
    let db = lib.db.lock().map_err(err)?;
    Ok(SyncStatus {
        provider: meta_get(&db, "sync.provider"),
        folder: meta_get(&db, "sync.folder"),
        gdrive_client_id: meta_get(&db, "sync.gdrive.client_id"),
        gdrive_builtin: builtin_client().is_some(),
        excluded: db.query_row("SELECT COUNT(*) FROM excluded", [], |r| r.get(0)).unwrap_or(0),
        last_sync: meta_get(&db, "sync.last").and_then(|s| s.parse().ok()),
        paused: meta_get(&db, "sync.paused").is_some(),
    })
}

/// Turn syncing off for now, or on again. Unlike disconnecting, the sign-in and the folder are kept.
#[tauri::command]
pub async fn sync_set_paused(lib: State<'_, Library>, paused: bool) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    meta_set(&db, "sync.paused", paused.then_some("1"))
}

/// Sync through a folder (for example one that Dropbox, OneDrive or Syncthing keeps in step).
#[tauri::command]
pub async fn sync_use_folder(lib: State<'_, Library>, path: String) -> Result<(), String> {
    if !std::path::Path::new(&path).is_dir() {
        return Err("That folder does not exist".into());
    }
    let db = lib.db.lock().map_err(err)?;
    meta_set(&db, "sync.provider", Some("folder"))?;
    meta_set(&db, "sync.folder", Some(&path))?;
    meta_set(&db, "sync.last", None)
}

/// Sign in to Google in the browser and keep Drive as the sync target. With no client
/// given, the one built into the app is used.
#[tauri::command]
pub async fn sync_connect_gdrive(
    app: tauri::AppHandle,
    lib: State<'_, Library>,
    client_id: Option<String>,
    client_secret: Option<String>,
) -> Result<(), String> {
    let clean = |s: Option<String>| s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let own = match (clean(client_id), clean(client_secret)) {
        (Some(id), Some(secret)) => Some((id, secret)),
        (None, None) => None,
        _ => return Err("Enter both the client ID and the client secret".into()),
    };
    let (id, secret) = match &own {
        Some(c) => c.clone(),
        None => builtin_client()
            .ok_or("This build has no Google client built in. Use your own client under Advanced.")?,
    };
    let refresh = gdrive::authorize(&app, &id, &secret).await?;
    secret_set(&lib, REFRESH_TOKEN, &refresh)?;
    if own.is_some() {
        secret_set(&lib, CLIENT_SECRET, &secret)?;
    } else {
        secret_clear(&lib, CLIENT_SECRET);
    }
    let db = lib.db.lock().map_err(err)?;
    meta_set(&db, "sync.provider", Some("gdrive"))?;
    meta_set(&db, "sync.gdrive.client_id", own.as_ref().map(|(id, _)| id.as_str()))?;
    meta_set(&db, "sync.last", None)
}

/// Let syncing download the books that were deleted from this device only.
#[tauri::command]
pub async fn sync_restore_excluded(lib: State<'_, Library>) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    db.execute("DELETE FROM excluded", []).map_err(err)?;
    Ok(())
}

/// Stop waiting for the browser during a Google sign-in.
#[tauri::command]
pub fn sync_cancel_sign_in() {
    gdrive::cancel_sign_in();
}

/// Stop syncing. The data already on this device and in the cloud is left alone.
#[tauri::command]
pub async fn sync_disconnect(lib: State<'_, Library>) -> Result<(), String> {
    secret_clear(&lib, REFRESH_TOKEN);
    secret_clear(&lib, CLIENT_SECRET);
    let db = lib.db.lock().map_err(err)?;
    for key in ["sync.provider", "sync.folder", "sync.gdrive.client_id", "sync.last", "sync.paused"] {
        meta_set(&db, key, None)?;
    }
    Ok(())
}

static RUNNING: AtomicBool = AtomicBool::new(false);

struct Running;
impl Drop for Running {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
pub async fn sync_now(lib: State<'_, Library>) -> Result<SyncReport, String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("A sync is already running".into());
    }
    let _running = Running;
    if meta_get(&*lib.db.lock().map_err(err)?, "sync.paused").is_some() {
        return Err("Sync is turned off".into());
    }
    let provider = provider(&lib)?;
    run(&lib, provider.as_ref()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    /// A provider that keeps the document in memory.
    #[derive(Default)]
    struct Memory(Mutex<Option<Vec<u8>>>, Mutex<BTreeMap<String, Vec<u8>>>);

    #[async_trait]
    impl Provider for Memory {
        async fn read(&self) -> Result<Option<Vec<u8>>, String> {
            Ok(self.0.lock().unwrap().clone())
        }
        async fn write(&self, data: Vec<u8>) -> Result<(), String> {
            *self.0.lock().unwrap() = Some(data);
            Ok(())
        }
        async fn list_blobs(&self) -> Result<Vec<String>, String> {
            Ok(self.1.lock().unwrap().keys().cloned().collect())
        }
        async fn read_blob(&self, name: &str) -> Result<Vec<u8>, String> {
            self.1.lock().unwrap().get(name).cloned().ok_or_else(|| "missing".into())
        }
        async fn write_blob(&self, name: &str, data: Vec<u8>) -> Result<(), String> {
            self.1.lock().unwrap().insert(name.into(), data);
            Ok(())
        }
        async fn delete_blob(&self, name: &str) -> Result<(), String> {
            self.1.lock().unwrap().remove(name);
            Ok(())
        }
    }

    fn device(name: &str) -> Library {
        let root = std::env::temp_dir().join(format!("readahead-sync-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        Library::open(root).unwrap()
    }

    fn add_book(lib: &Library, id: &str) {
        std::fs::write(lib.book_file(id, "epub"), format!("contents of {id}")).unwrap();
        lib.db
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO books (id, title, format, added_at) VALUES (?1, 'T', 'epub', 1)",
                [id],
            )
            .unwrap();
    }

    fn highlights(lib: &Library, id: &str) -> Vec<String> {
        let db = lib.db.lock().unwrap();
        let mut q = db.prepare("SELECT cfi FROM highlights WHERE book_id = ?1 ORDER BY cfi").unwrap();
        q.query_map([id], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
    }

    fn block_on<F: std::future::Future>(f: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
    }

    #[test]
    fn two_devices_converge_and_deletions_travel() {
        let (a, b, cloud) = (device("a"), device("b"), Memory::default());
        add_book(&a, "book");
        add_book(&b, "book");
        let save = |lib: &Library, cfi: &str| {
            lib.db
                .lock()
                .unwrap()
                .execute(
                    "INSERT INTO highlights (book_id, cfi, section, color, style, text, created_at, updated_at)
                     VALUES ('book', ?1, 0, 'yellow', 'highlight', 't', ?2, ?2)",
                    params![cfi, now()],
                )
                .unwrap();
        };

        save(&a, "one");
        save(&b, "two");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(highlights(&a, "book"), ["one", "two"]);
        assert_eq!(highlights(&b, "book"), ["one", "two"]);

        // Delete on A (as the app does: remove the row, leave a tombstone), sync both.
        {
            let db = a.db.lock().unwrap();
            db.execute("DELETE FROM highlights WHERE cfi = 'one'", []).unwrap();
            db.execute(
                "INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES ('book', 'highlight', 'one', ?1)",
                [now() + 1000],
            )
            .unwrap();
        }
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(highlights(&b, "book"), ["two"]);

        // A second sync with nothing new uploads nothing.
        let report = block_on(run(&b, &cloud)).unwrap();
        assert!(!report.uploaded);
    }

    /** Each character on a device: name, description and quotes. */
    #[test]
    fn edited_details_travel_and_the_latest_edit_wins() {
        let (a, b, cloud) = (device("details-a"), device("details-b"), Memory::default());
        add_book(&a, "book");
        add_book(&b, "book");
        let edit = |lib: &Library, title: &str, series: &str, at: i64| {
            let details = crate::library::BookDetails { series: series.into(), ..Default::default() };
            lib.db
                .lock()
                .unwrap()
                .execute(
                    "UPDATE books SET title = ?1, details = ?2, meta_at = ?3 WHERE id = 'book'",
                    params![title, details.to_json(), at],
                )
                .unwrap();
        };
        let read = |lib: &Library| -> (String, String) {
            let db = lib.db.lock().unwrap();
            let (title, details): (String, Option<String>) =
                db.query_row("SELECT title, details FROM books WHERE id = 'book'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
            (title, crate::library::BookDetails::from_json(details).series)
        };

        edit(&a, "War and Peace", "Tolstoy", 100);
        edit(&b, "Older edit", "Old", 50);
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(read(&a), ("War and Peace".into(), "Tolstoy".into()));
        assert_eq!(read(&b), ("War and Peace".into(), "Tolstoy".into()));
    }

    #[test]
    fn an_edited_book_and_a_chosen_cover_reach_the_other_device() {
        let (a, b, cloud) = (device("file-a"), device("file-b"), Memory::default());
        add_book(&a, "book");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(std::fs::read(b.book_file("book", "epub")).unwrap(), b"contents of book");

        a.replace_file("book", b"edited once").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        a.replace_file("book", b"edited twice").unwrap();
        a.change_cover("book", "png", b"a picture").unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(std::fs::read(b.book_file("book", "epub")).unwrap(), b"edited twice");
        // The other device can go back to the file as it came, too.
        assert_eq!(std::fs::read(b.original_file("book", "epub")).unwrap(), b"contents of book");
        let cover: String = b.db.lock().unwrap().query_row("SELECT cover FROM books WHERE id = 'book'", [], |r| r.get(0)).unwrap();
        assert_eq!(std::fs::read(b.root.join("covers").join(&cover)).unwrap(), b"a picture");
        // Only the latest edit is kept in the cloud, beside the file as it came.
        let books: Vec<String> = cloud.1.lock().unwrap().keys().filter(|k| k.starts_with("book-")).cloned().collect();
        assert_eq!(books.len(), 2, "{books:?}");

        // Edited back on the other device: the first gets that.
        b.replace_file("book", b"edited on b").unwrap();
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(std::fs::read(a.book_file("book", "epub")).unwrap(), b"edited on b");
    }

    fn characters(lib: &Library) -> Vec<(String, String, String)> {
        let db = lib.db.lock().unwrap();
        let mut q = db.prepare("SELECT name, about, quotes FROM characters WHERE book_id = 'book' ORDER BY name").unwrap();
        q.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn characters_and_their_quotes_travel_and_deletions_follow() {
        let (a, b, cloud) = (device("chars-a"), device("chars-b"), Memory::default());
        add_book(&a, "book");
        add_book(&b, "book");
        let save = |lib: &Library, id: &str, name: &str, about: &str, at: i64| {
            lib.db
                .lock()
                .unwrap()
                .execute(
                    "INSERT OR REPLACE INTO characters (book_id, id, name, about, quotes, created_at, updated_at)
                     VALUES ('book', ?1, ?2, ?3, '[{\"cfi\":\"x\",\"text\":\"q\",\"progress\":0.5}]', 1, ?4)",
                    params![id, name, about, at],
                )
                .unwrap();
        };
        save(&a, "anna", "Anna", "Stiva's sister", now());
        save(&b, "levin", "Levin", "", now());
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        let both = characters(&a);
        assert_eq!(both.len(), 2);
        assert_eq!(both, characters(&b));
        assert!(both[0].2.contains("\"text\":\"q\""), "the quotes came along");

        // Edited on B, deleted on A: both arrive.
        save(&b, "anna", "Anna", "Married to Karenin", now() + 1000);
        {
            let db = a.db.lock().unwrap();
            db.execute("DELETE FROM characters WHERE id = 'levin'", []).unwrap();
            db.execute(
                "INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES ('book', 'character', 'levin', ?1)",
                [now() + 1000],
            )
            .unwrap();
        }
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(characters(&a), characters(&b));
        assert_eq!(characters(&b).len(), 1);
        assert_eq!(characters(&b)[0].1, "Married to Karenin");
    }

    fn book_ids(lib: &Library) -> Vec<String> {
        let db = lib.db.lock().unwrap();
        let mut q = db.prepare("SELECT id FROM books ORDER BY id").unwrap();
        q.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn books_travel_between_devices_and_removals_follow() {
        let (a, b, cloud) = (device("books-a"), device("books-b"), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            let r = run(&a, &cloud).await.unwrap();
            assert_eq!(r.books_uploaded, 1);
            let r = run(&b, &cloud).await.unwrap();
            assert_eq!(r.books_downloaded, 1);
        });
        assert_eq!(book_ids(&b), ["novel"]);
        assert_eq!(std::fs::read_to_string(b.book_file("novel", "epub")).unwrap(), "contents of novel");

        // Removed on B: gone from A and from the cloud after both sync.
        b.remove("novel", Removal::Everywhere).unwrap();
        block_on(async {
            run(&b, &cloud).await.unwrap();
            let r = run(&a, &cloud).await.unwrap();
            assert_eq!(r.books_removed, 1);
        });
        assert!(book_ids(&a).is_empty());
        assert!(cloud.1.lock().unwrap().is_empty());

        // Added again on A: it comes back to B.
        add_book(&a, "novel");
        a.db.lock().unwrap().execute("UPDATE books SET added_at = ?1", [now() + 10]).unwrap();
        a.db.lock().unwrap().execute("DELETE FROM tombstones WHERE kind = 'book'", []).unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(book_ids(&b), ["novel"]);
    }

    fn set_enabled(lib: &Library, id: &str, on: bool) {
        lib.db.lock().unwrap().execute("UPDATE books SET sync_enabled = ?2 WHERE id = ?1", params![id, on]).unwrap();
    }

    fn synced_at(lib: &Library, id: &str) -> Option<i64> {
        lib.db.lock().unwrap().query_row("SELECT synced_at FROM books WHERE id = ?1", [id], |r| r.get(0)).unwrap()
    }

    #[test]
    fn a_book_that_is_not_synced_stays_on_this_device() {
        let (a, b, cloud) = (device("local-a"), device("local-b"), Memory::default());
        add_book(&a, "private");
        set_enabled(&a, "private", false);
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert!(cloud.1.lock().unwrap().is_empty(), "nothing is uploaded");
        assert!(book_ids(&b).is_empty());
        assert_eq!(synced_at(&a, "private"), None);

        // Switching it on uploads it and marks it synced.
        set_enabled(&a, "private", true);
        block_on(run(&a, &cloud)).unwrap();
        assert!(synced_at(&a, "private").is_some());
        assert_eq!(cloud.1.lock().unwrap().len(), 1);
    }

    #[test]
    fn a_book_removed_elsewhere_is_kept_when_it_is_not_synced_here() {
        let (a, b, cloud) = (device("keep-a"), device("keep-b"), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        set_enabled(&b, "novel", false);
        a.remove("novel", Removal::Everywhere).unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(book_ids(&b), ["novel"]);
    }

    #[test]
    fn deleting_a_book_only_here_leaves_it_elsewhere_and_it_is_not_downloaded_again() {
        let (a, b, cloud) = (device("here-a"), device("here-b"), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        b.remove("novel", Removal::ThisDevice).unwrap();
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert!(book_ids(&b).is_empty(), "not downloaded again");
        assert_eq!(book_ids(&a), ["novel"], "still on the other device");
        assert_eq!(cloud.1.lock().unwrap().len(), 1, "still in the store");

        // Restoring lets the next sync bring it back.
        b.db.lock().unwrap().execute("DELETE FROM excluded", []).unwrap();
        block_on(run(&b, &cloud)).unwrap();
        assert_eq!(book_ids(&b), ["novel"]);
    }

    #[test]
    fn a_book_removed_elsewhere_can_come_back_when_it_is_added_again() {
        let (a, b, cloud) = (device("back-a"), device("back-b"), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        a.remove("novel", Removal::Everywhere).unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert!(book_ids(&b).is_empty());

        // Added again on A, later: B must take it, having only followed the removal.
        add_book(&a, "novel");
        a.db.lock().unwrap().execute("UPDATE books SET added_at = ?1", [now() + 10]).unwrap();
        a.db.lock().unwrap().execute("DELETE FROM tombstones WHERE kind = 'book'", []).unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(book_ids(&b), ["novel"]);
    }

    #[test]
    fn folders_and_tags_travel_with_the_books() {
        let (a, b, cloud) = (device("folders-a"), device("folders-b"), Memory::default());
        add_book(&a, "novel");
        {
            let db = a.db.lock().unwrap();
            db.execute("INSERT INTO folders (id, name, updated_at) VALUES ('f', 'Fiction', 5)", []).unwrap();
            db.execute("UPDATE books SET folder_id = 'f', folder_at = 5", []).unwrap();
            db.execute("INSERT INTO book_tags (book_id, key, name, updated_at) VALUES ('novel', 'classic', 'Classic', 5)", [])
                .unwrap();
        }
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        let read = |lib: &Library| {
            lib.db
                .lock()
                .unwrap()
                .query_row(
                    "SELECT f.name, t.name, t.removed FROM books
                     JOIN folders f ON f.id = books.folder_id JOIN book_tags t ON t.book_id = books.id",
                    [],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)),
                )
                .unwrap()
        };
        assert_eq!(read(&b), ("Fiction".into(), "Classic".into(), 0));

        // Catalogs travel both ways, and a removal is not undone by the other device's older copy.
        {
            let db = a.db.lock().unwrap();
            db.execute("INSERT INTO catalogs (url, name, updated_at) VALUES ('https://x/opds', 'Mine', ?1)", [now()]).unwrap();
        }
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        let catalog = |lib: &Library| {
            lib.db
                .lock()
                .unwrap()
                .query_row("SELECT name, removed FROM catalogs", [], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
                .unwrap()
        };
        assert_eq!(catalog(&b), ("Mine".into(), 0));
        {
            let db = b.db.lock().unwrap();
            db.execute("UPDATE catalogs SET removed = 1, updated_at = updated_at + 1", []).unwrap();
        }
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(catalog(&a).1, 1);

        // A rename and a removed tag on B reach A.
        {
            let db = b.db.lock().unwrap();
            db.execute("UPDATE folders SET name = 'Novels', updated_at = ?1", [now()]).unwrap();
            db.execute("UPDATE book_tags SET removed = 1, updated_at = ?1", [now()]).unwrap();
        }
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(read(&a), ("Novels".into(), "Classic".into(), 1));
        assert!(!block_on(run(&a, &cloud)).unwrap().uploaded, "nothing left to send");
    }

    #[test]
    fn an_unreadable_remote_file_is_never_overwritten() {
        let (a, cloud) = (device("c"), Memory::default());
        *cloud.0.lock().unwrap() = Some(b"not json".to_vec());
        assert!(block_on(run(&a, &cloud)).is_err());
        assert_eq!(cloud.0.lock().unwrap().as_deref(), Some(&b"not json"[..]));
    }
}
