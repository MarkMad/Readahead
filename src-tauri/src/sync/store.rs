//! Database <-> SyncState marshalling.

use super::state::{
    BookState, BookmarkState, CatalogState, CharacterState, FolderState, HighlightState, ProgressState, RulesState,
    SyncState, TagState, Tombstone,
};
use crate::library::err;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{BTreeMap, HashMap};

/// A book this device has, as it is on disk.
pub(super) struct LocalBook {
    pub title: String,
    pub author: String,
    pub format: String,
    pub cover: Option<String>,
    /// Kept in sync (otherwise it stays on this device and sync leaves it alone).
    pub enabled: bool,
}

pub(super) fn local_books(db: &Connection) -> Result<BTreeMap<String, LocalBook>, String> {
    let mut q = db
        .prepare("SELECT id, title, author, format, cover, sync_enabled FROM books")
        .map_err(err)?;
    let rows = q
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                LocalBook {
                    title: r.get(1)?,
                    author: r.get(2)?,
                    format: r.get(3)?,
                    cover: r.get(4)?,
                    enabled: r.get::<_, i64>(5)? != 0,
                },
            ))
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err);
    rows
}

fn load_grouped<T>(
    db: &Connection,
    sql: &str,
    mut parse: impl FnMut(&rusqlite::Row<'_>) -> rusqlite::Result<(String, T)>,
) -> Result<HashMap<String, Vec<T>>, String> {
    let mut stmt = db.prepare(sql).map_err(err)?;
    let mut map: HashMap<String, Vec<T>> = HashMap::new();
    let rows = stmt.query_map([], |r| parse(r)).map_err(err)?;
    for row in rows {
        let (book_id, item) = row.map_err(err)?;
        map.entry(book_id).or_default().push(item);
    }
    Ok(map)
}

/// Everything this device has to say about its books.
pub(super) fn read_local(db: &Connection) -> Result<SyncState, String> {
    let mut highlights_by_book = load_grouped(
        db,
        "SELECT book_id, cfi, section, color, style, text, progress, created_at, updated_at, note
         FROM highlights ORDER BY created_at",
        |r| {
            Ok((
                r.get(0)?,
                HighlightState {
                    cfi: r.get(1)?,
                    section: r.get(2)?,
                    color: r.get(3)?,
                    style: r.get(4)?,
                    text: r.get(5)?,
                    progress: r.get(6)?,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                    note: r.get(9)?,
                },
            ))
        },
    )?;
    let mut bookmarks_by_book = load_grouped(
        db,
        "SELECT book_id, cfi, name, section, label, excerpt, progress, created_at, updated_at
         FROM bookmarks ORDER BY created_at",
        |r| {
            Ok((
                r.get(0)?,
                BookmarkState {
                    cfi: r.get(1)?,
                    name: r.get(2)?,
                    section: r.get(3)?,
                    label: r.get(4)?,
                    excerpt: r.get(5)?,
                    progress: r.get(6)?,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                },
            ))
        },
    )?;
    let mut characters_by_book = load_grouped(
        db,
        "SELECT book_id, id, name, aliases, about, quotes, cfi, progress, created_at, updated_at
         FROM characters ORDER BY created_at",
        |r| {
            Ok((
                r.get(0)?,
                CharacterState {
                    id: r.get(1)?,
                    name: r.get(2)?,
                    aliases: r.get(3)?,
                    about: r.get(4)?,
                    quotes: r.get(5)?,
                    cfi: r.get(6)?,
                    progress: r.get(7)?,
                    created_at: r.get(8)?,
                    updated_at: r.get(9)?,
                },
            ))
        },
    )?;
    let mut tombstones_by_book = load_grouped(
        db,
        "SELECT book_id, kind, cfi, deleted_at FROM tombstones WHERE kind NOT IN ('book', 'left')",
        |r| {
            Ok((
                r.get(0)?,
                Tombstone {
                    kind: r.get(1)?,
                    cfi: r.get(2)?,
                    deleted_at: r.get(3)?,
                },
            ))
        },
    )?;
    let mut tags_by_book = load_grouped(
        db,
        "SELECT book_id, name, removed, updated_at FROM book_tags ORDER BY key",
        |r| {
            Ok((
                r.get(0)?,
                TagState {
                    name: r.get(1)?,
                    removed: r.get::<_, i64>(2)? != 0,
                    updated_at: r.get(3)?,
                },
            ))
        },
    )?;

    let mut books = BTreeMap::new();
    let mut stmt = db
        .prepare(
            "SELECT id, title, author, format, location, progress, page, total_pages, last_read_at,
                    COALESCE(sync_since, added_at), folder_id, folder_at, read, read_at, details, meta_at,
                    file_stored_at, cover, cover_at, sort_order, sort_at
             FROM books WHERE sync_enabled = 1",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            let location: Option<String> = r.get(4)?;
            let last: Option<i64> = r.get(8)?;
            let cover_at: i64 = r.get(18)?;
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
                    cover_at,
                    cover: if cover_at > 0 {
                        Some(r.get::<_, Option<String>>(17)?.unwrap_or_default())
                    } else {
                        None
                    },
                    sort_order: r.get(19)?,
                    sort_at: r.get(20)?,
                    ..Default::default()
                },
            ))
        })
        .map_err(err)?;
    for row in rows {
        let (id, mut book) = row.map_err(err)?;
        book.highlights = highlights_by_book.remove(&id).unwrap_or_default();
        book.bookmarks = bookmarks_by_book.remove(&id).unwrap_or_default();
        book.characters = characters_by_book.remove(&id).unwrap_or_default();
        book.tombstones = tombstones_by_book.remove(&id).unwrap_or_default();
        book.tags = tags_by_book.remove(&id).unwrap_or_default();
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
    // Books taken out of sync, here or on a device this one followed, so they go from every place and stay out.
    let mut q = db
        .prepare("SELECT book_id, deleted_at FROM tombstones WHERE kind = 'left'")
        .map_err(err)?;
    let left = q
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    for (id, at) in left {
        books.entry(id).or_default().left_at = at;
    }
    let mut q = db
        .prepare("SELECT id, name, parent_id, deleted, updated_at, sort_order, sort_at FROM folders")
        .map_err(err)?;
    let folders = q
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                FolderState {
                    name: r.get(1)?,
                    parent_id: r.get(2)?,
                    deleted: r.get::<_, i64>(3)? != 0,
                    updated_at: r.get(4)?,
                    sort_order: r.get(5)?,
                    sort_at: r.get(6)?,
                },
            ))
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    let mut q = db
        .prepare("SELECT url, name, removed, updated_at FROM catalogs")
        .map_err(err)?;
    let catalogs = q
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                CatalogState {
                    name: r.get(1)?,
                    removed: r.get::<_, i64>(2)? != 0,
                    updated_at: r.get(3)?,
                },
            ))
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err)?;
    let rules_json = db
        .query_row("SELECT value FROM meta WHERE key = 'rules.json'", [], |r| r.get::<_, String>(0))
        .optional()
        .map_err(err)?;
    let rules_at = db
        .query_row("SELECT value FROM meta WHERE key = 'rules.at'", [], |r| r.get::<_, String>(0))
        .optional()
        .map_err(err)?
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
    let rules = rules_json.filter(|_| rules_at > 0).map(|rules| RulesState { rules, updated_at: rules_at });
    Ok(SyncState { version: 1, books, folders, catalogs, rules })
}

/// Write the merged state into the database. Books this device doesn't have are skipped.
/// Returns how many books changed.
pub(super) fn apply(db: &mut Connection, local: &SyncState, merged: &SyncState) -> Result<usize, String> {
    let tx = db.transaction().map_err(err)?;
    let mut changed = 0;
    for (id, f) in &merged.folders {
        tx.execute(
            "INSERT INTO folders (id, name, parent_id, deleted, updated_at, sort_order, sort_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                 name = CASE WHEN excluded.updated_at >= folders.updated_at THEN excluded.name ELSE folders.name END,
                 parent_id = CASE WHEN excluded.updated_at >= folders.updated_at THEN excluded.parent_id ELSE folders.parent_id END,
                 deleted = CASE WHEN excluded.updated_at >= folders.updated_at THEN excluded.deleted ELSE folders.deleted END,
                 updated_at = MAX(excluded.updated_at, folders.updated_at),
                 sort_order = CASE WHEN excluded.sort_at >= folders.sort_at THEN excluded.sort_order ELSE folders.sort_order END,
                 sort_at = MAX(excluded.sort_at, folders.sort_at)",
            params![id, f.name, f.parent_id, f.deleted, f.updated_at, f.sort_order, f.sort_at],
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
    for id in local.folders.keys().filter(|id| !merged.folders.contains_key(*id)) {
        tx.execute("DELETE FROM folders WHERE id = ?1 AND deleted = 1", [id]).map_err(err)?;
    }
    if let Some(r) = &merged.rules {
        let local_at = tx
            .query_row("SELECT value FROM meta WHERE key = 'rules.at'", [], |row| row.get::<_, String>(0))
            .optional()
            .map_err(err)?
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(0);
        if r.updated_at >= local_at && r.updated_at > 0 {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('rules.json', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [&r.rules],
            )
            .map_err(err)?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('rules.at', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [r.updated_at.to_string()],
            )
            .map_err(err)?;
        }
    }
    for (id, book) in &merged.books {
        // One that left sync has nothing in the document: what is here must not be replaced by that.
        if book.is_gone() || local.books.get(id) == Some(book) {
            continue;
        }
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
            "UPDATE books SET sort_order = ?2, sort_at = ?3 WHERE id = ?1 AND sort_at <= ?3",
            params![id, book.sort_order, book.sort_at],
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
                 WHERE id = ?1 AND (last_read_at IS NULL OR last_read_at <= ?6)",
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
        tx.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind NOT IN ('book', 'left')", [id]).map_err(err)?;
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
