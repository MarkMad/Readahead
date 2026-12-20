//! Sync orchestration engine: downloads, removals, file/cover updates, state merge, and blob pruning.

use super::{
    config::meta_set,
    state::{merge, BookState, SyncState},
    store::{apply, local_books, read_local},
    Provider,
};
use crate::library::{err, now, write_atomic, Library, Removal};
use rusqlite::params;
use serde::Serialize;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    /// Books on this device that changed: new reading position or notes, downloaded or removed.
    pub(super) books_updated: usize,
    pub(super) books_downloaded: usize,
    pub(super) books_uploaded: usize,
    pub(super) books_removed: usize,
    pub(super) uploaded: bool,
    pub(super) at: i64,
}

fn book_blob(id: &str, format: &str) -> String {
    format!("book-{id}.{format}")
}

/// The stored copy of a book's file as edited at `at`; the file as it first came when never edited.
fn edited_blob(id: &str, format: &str, at: i64) -> String {
    if at > 0 {
        format!("book-{id}.{at}.{format}")
    } else {
        book_blob(id, format)
    }
}

/// Put a file another device edited in place of this one's, keeping the file as it came the first time.
fn take_edited_file(lib: &Library, id: &str, format: &str, bytes: &[u8], at: i64) -> Result<(), String> {
    let file = lib.book_file(id, format);
    let original = lib.original_file(id, format);
    if !original.exists() && file.exists() {
        std::fs::copy(&file, &original).map_err(err)?;
    }
    write_atomic(&file, bytes)?;
    let db = lib.db()?;
    db.execute("UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1", params![id, at])
        .map_err(err)?;
    Ok(())
}

/// Fetch a book (and its cover) that another device added, and put it in the catalogue.
async fn download_book(
    lib: &Library,
    provider: &dyn Provider,
    id: &str,
    book: &BookState,
    blobs: &[String],
) -> Result<(), String> {
    let edited = edited_blob(id, &book.format, book.file_at);
    let (name, at) = if book.file_at > 0 && blobs.contains(&edited) {
        (edited, book.file_at)
    } else {
        (book_blob(id, &book.format), 0)
    };
    let bytes = provider.read_blob(&name).await?;
    write_atomic(&lib.book_file(id, &book.format), &bytes)?;
    let preferred_cover = book
        .cover
        .as_deref()
        .filter(|c| !c.is_empty())
        .map(|c| format!("cover-{c}"))
        .filter(|n| blobs.contains(n));
    let cover_prefix = format!("cover-{id}.");
    let cover_blob = preferred_cover.or_else(|| blobs.iter().find(|n| n.starts_with(&cover_prefix)).cloned());
    let mut cover = None;
    if let Some(name) = cover_blob {
        if let Ok(bytes) = provider.read_blob(&name).await {
            let file = name["cover-".len()..].to_string();
            if std::fs::write(lib.root.join("covers").join(&file), bytes).is_ok() {
                cover = Some(file);
            }
        }
    }
    let db = lib.db()?;
    db.execute(
        "INSERT OR IGNORE INTO books (id, title, author, format, cover, added_at, synced_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            id,
            if book.title.is_empty() { "Untitled" } else { &book.title },
            book.author,
            book.format,
            cover,
            book.added_at.max(1),
            now()
        ],
    )
    .map_err(err)?;
    db.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'book'", [id])
        .map_err(err)?;
    if at > 0 {
        db.execute("UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1", params![id, at])
            .map_err(err)?;
    }
    Ok(())
}

/// One full sync through `provider`. Problems with single book files are collected
/// and reported at the end, so one bad file doesn't stop the rest from syncing.
pub(super) async fn run(lib: &Library, provider: &dyn Provider) -> Result<SyncReport, String> {
    let local = {
        let db = lib.db()?;
        read_local(&db)?
    };
    let remote = match provider.read().await? {
        Some(bytes) => serde_json::from_slice::<SyncState>(&bytes)
            // Never overwrite a file we can't read: it may come from a newer version of the app.
            .map_err(|e| format!("The synced file could not be read ({e}). Nothing was changed."))?,
        None => SyncState::default(),
    };
    let at = now();
    let mut merged = merge(&local, &remote, at);
    let blobs = provider.list_blobs().await?;
    let mut report = SyncReport { at, ..Default::default() };
    let mut problems: Vec<String> = vec![];

    // 1. Books another device added that this one lacks (and that weren't deleted from here on purpose).
    let (have, excluded) = {
        let db = lib.db()?;
        let mut q = db.prepare("SELECT book_id FROM excluded").map_err(err)?;
        let excluded = q
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(err)?;
        (local_books(&db)?, excluded)
    };
    for (id, book) in &merged.books {
        if book.is_removed() || have.contains_key(id) || excluded.contains(id) || book.format.is_empty() {
            continue;
        }
        if !blobs.contains(&book_blob(id, &book.format)) {
            continue;
        }
        match download_book(lib, provider, id, book, &blobs).await {
            Ok(()) => report.books_downloaded += 1,
            Err(e) => problems.push(format!("“{}”: {e}", book.title)),
        }
    }

    // 2. Books another device removed (unless this one keeps that book to itself).
    for (id, book) in &merged.books {
        if book.is_removed() && have.get(id).is_some_and(|b| b.enabled) {
            match lib.remove(id, Removal::Follow) {
                Ok(()) => report.books_removed += 1,
                Err(e) => problems.push(e),
            }
        }
    }

    // 3. Book files edited here: stored before the sync document tells other devices about them.
    let edits: Vec<(String, String, i64)> = {
        let db = lib.db()?;
        let mut q = db
            .prepare("SELECT id, format, file_at FROM books WHERE sync_enabled = 1 AND file_at > file_stored_at")
            .map_err(err)?;
        let rows = q
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        rows
    };
    for (id, format, edit_at) in edits {
        if merged.books.get(&id).is_none_or(|b| b.is_removed() || b.file_at > edit_at) {
            continue;
        }
        match std::fs::read(lib.book_file(&id, &format)) {
            Ok(bytes) => match provider.write_blob(&edited_blob(&id, &format, edit_at), bytes).await {
                Ok(()) => {
                    let db = lib.db()?;
                    db.execute("UPDATE books SET file_stored_at = ?2 WHERE id = ?1", params![id, edit_at])
                        .map_err(err)?;
                    if let Some(b) = merged.books.get_mut(&id) {
                        b.file_at = b.file_at.max(edit_at);
                    }
                    report.books_uploaded += 1;
                }
                Err(e) => problems.push(e),
            },
            Err(e) => problems.push(format!("Could not read the edited book: {e}")),
        }
    }
    let blobs = provider.list_blobs().await?;

    // 4. Book files and covers another device changed later than this one did.
    for (id, book) in &merged.books {
        if book.is_removed() || !have.get(id).is_some_and(|b| b.enabled) || (book.file_at == 0 && book.cover_at == 0) {
            continue;
        }
        let (local_at, cover_at) = {
            let db = lib.db()?;
            db.query_row("SELECT file_at, cover_at FROM books WHERE id = ?1", [id], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
            })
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
                    let db = lib.db()?;
                    let old: Option<String> = db
                        .query_row("SELECT cover FROM books WHERE id = ?1", [id], |r| r.get(0))
                        .ok()
                        .flatten();
                    db.execute("UPDATE books SET cover = ?2, cover_at = ?3 WHERE id = ?1", params![id, cover, book.cover_at])
                        .map_err(err)?;
                    if let Some(old) = old.filter(|o| cover.as_deref() != Some(o.as_str())) {
                        let _ = std::fs::remove_file(lib.root.join("covers").join(old));
                    }
                }
                Err(e) => problems.push(e),
            }
        }
    }

    // 5. Reading positions and notes.
    let changed = {
        let mut db = lib.db()?;
        let n = apply(&mut db, &local, &merged)?;
        meta_set(&db, "sync.last", Some(&at.to_string()))?;
        n
    };
    report.books_updated += changed + report.books_removed;
    report.uploaded = merged != remote;
    if report.uploaded {
        provider.write(serde_json::to_vec(&merged).map_err(err)?).await?;
    }

    // 6. Upload missing local books/covers and prune removed or superseded blobs.
    let current = {
        let db = lib.db()?;
        local_books(&db)?
    };
    for (id, b) in &current {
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
            let db = lib.db()?;
            db.execute("UPDATE books SET synced_at = ?2 WHERE id = ?1", params![id, now()])
                .map_err(err)?;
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
            let file_at: i64 = parts[1].parse().unwrap_or(i64::MAX);
            if file_at < book.file_at && blobs.contains(&edited_blob(id, &book.format, book.file_at)) {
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
        let more = if problems.len() > 1 {
            format!(" (and {} more problems)", problems.len() - 1)
        } else {
            String::new()
        };
        return Err(format!("Synced, but: {}{more}", problems[0]));
    }
    Ok(report)
}
