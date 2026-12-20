//! Highlights, bookmarks, and tombstone helpers.

use super::{err, now, Library};
use rusqlite::{params, Connection, Row};
use serde::Serialize;
use tauri::State;

/// A highlighted passage. `cfi` is foliate's address of the selected range.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Highlight {
    cfi: String,
    /// Index of the chapter (spine item) the passage is in.
    section: i64,
    color: String,
    /// "highlight" (filled) or "underline".
    style: String,
    text: String,
    /// 0..1 through the book where the passage starts; None until it has been worked out.
    progress: Option<f64>,
    created_at: i64,
    /// What the reader wrote about it: None if never written on, "" if taken off.
    note: Option<String>,
}

/// A highlight together with the book it belongs to, for the page of all notes.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteEntry {
    book_id: String,
    #[serde(flatten)]
    highlight: Highlight,
}

/// A bookmarked page. `cfi` is foliate's address of the page's first character.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    cfi: String,
    /// The bookmark's name; starts as the chapter title and can be renamed.
    name: String,
    section: i64,
    /// Chapter title at the time, for display.
    label: String,
    /// The first words on the page, for display.
    excerpt: String,
    /// 0..1 through the book.
    progress: f64,
    created_at: i64,
}

pub(crate) fn clear_tombstone(db: &Connection, book_id: &str, kind: &str, key: &str) -> rusqlite::Result<()> {
    db.execute(
        "DELETE FROM tombstones WHERE book_id = ?1 AND kind = ?2 AND cfi = ?3",
        params![book_id, kind, key],
    )?;
    Ok(())
}

pub(crate) fn record_tombstone(db: &Connection, book_id: &str, kind: &str, key: &str) -> rusqlite::Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, ?2, ?3, ?4)",
        params![book_id, kind, key, now()],
    )?;
    Ok(())
}

fn row_to_highlight(r: &Row, offset: usize) -> rusqlite::Result<Highlight> {
    Ok(Highlight {
        cfi: r.get(offset)?,
        section: r.get(offset + 1)?,
        color: r.get(offset + 2)?,
        style: r.get(offset + 3)?,
        text: r.get(offset + 4)?,
        progress: r.get(offset + 5)?,
        created_at: r.get(offset + 6)?,
        note: r.get(offset + 7)?,
    })
}

#[tauri::command]
pub async fn list_highlights(lib: State<'_, Library>, book_id: String) -> Result<Vec<Highlight>, String> {
    let db = lib.db()?;
    let mut stmt = db
        .prepare(
            "SELECT cfi, section, color, style, text, progress, created_at, note FROM highlights
             WHERE book_id = ?1 ORDER BY created_at",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([&book_id], |r| row_to_highlight(r, 0))
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    Ok(rows)
}

/// The highlights of every book, newest first.
#[tauri::command]
pub async fn list_all_highlights(lib: State<'_, Library>) -> Result<Vec<NoteEntry>, String> {
    let db = lib.db()?;
    let mut stmt = db
        .prepare(
            "SELECT book_id, cfi, section, color, style, text, progress, created_at, note FROM highlights
             ORDER BY created_at DESC",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(NoteEntry {
                book_id: r.get(0)?,
                highlight: row_to_highlight(r, 1)?,
            })
        })
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    Ok(rows)
}

/// Add a highlight, or change the colour, style and note of the one on the same passage. Without a `note`, the one it
/// has stays.
#[tauri::command]
pub async fn save_highlight(
    lib: State<'_, Library>,
    book_id: String,
    cfi: String,
    section: i64,
    color: String,
    style: String,
    text: String,
    progress: Option<f64>,
    note: Option<String>,
) -> Result<(), String> {
    let mut db = lib.db()?;
    let tx = db.transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO highlights (book_id, cfi, section, color, style, text, progress, created_at, updated_at, note)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9)
         ON CONFLICT(book_id, cfi) DO UPDATE SET
             color = excluded.color, style = excluded.style, updated_at = excluded.updated_at,
             note = COALESCE(excluded.note, note)",
        params![book_id, cfi, section, color, style, text, progress.map(|p| p.clamp(0.0, 1.0)), now(), note],
    )
    .map_err(err)?;
    clear_tombstone(&tx, &book_id, "highlight", &cfi).map_err(err)?;
    tx.commit().map_err(err)
}

/// Record where in the book a highlight is (for highlights saved before this was tracked).
#[tauri::command]
pub async fn set_highlight_progress(
    lib: State<'_, Library>,
    book_id: String,
    cfi: String,
    progress: f64,
) -> Result<(), String> {
    let db = lib.db()?;
    db.execute(
        "UPDATE highlights SET progress = ?3 WHERE book_id = ?1 AND cfi = ?2",
        params![book_id, cfi, progress.clamp(0.0, 1.0)],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn delete_highlight(lib: State<'_, Library>, book_id: String, cfi: String) -> Result<(), String> {
    let mut db = lib.db()?;
    let tx = db.transaction().map_err(err)?;
    tx.execute(
        "DELETE FROM highlights WHERE book_id = ?1 AND cfi = ?2",
        params![book_id, cfi],
    )
    .map_err(err)?;
    record_tombstone(&tx, &book_id, "highlight", &cfi).map_err(err)?;
    tx.commit().map_err(err)
}

#[tauri::command]
pub async fn list_bookmarks(lib: State<'_, Library>, book_id: String) -> Result<Vec<Bookmark>, String> {
    let db = lib.db()?;
    let mut stmt = db
        .prepare(
            "SELECT cfi, name, section, label, excerpt, progress, created_at FROM bookmarks
             WHERE book_id = ?1 ORDER BY created_at",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([&book_id], |r| {
            Ok(Bookmark {
                cfi: r.get(0)?,
                name: r.get(1)?,
                section: r.get(2)?,
                label: r.get(3)?,
                excerpt: r.get(4)?,
                progress: r.get(5)?,
                created_at: r.get(6)?,
            })
        })
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    Ok(rows)
}

#[tauri::command]
pub async fn save_bookmark(
    lib: State<'_, Library>,
    book_id: String,
    cfi: String,
    name: String,
    section: i64,
    label: String,
    excerpt: String,
    progress: f64,
) -> Result<(), String> {
    let mut db = lib.db()?;
    let tx = db.transaction().map_err(err)?;
    tx.execute(
        "INSERT OR REPLACE INTO bookmarks (book_id, cfi, name, section, label, excerpt, progress, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
        params![book_id, cfi, name, section, label, excerpt, progress.clamp(0.0, 1.0), now()],
    )
    .map_err(err)?;
    clear_tombstone(&tx, &book_id, "bookmark", &cfi).map_err(err)?;
    tx.commit().map_err(err)
}

#[tauri::command]
pub async fn rename_bookmark(
    lib: State<'_, Library>,
    book_id: String,
    cfi: String,
    name: String,
) -> Result<(), String> {
    let db = lib.db()?;
    db.execute(
        "UPDATE bookmarks SET name = ?3, updated_at = ?4 WHERE book_id = ?1 AND cfi = ?2",
        params![book_id, cfi, name, now()],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn delete_bookmark(lib: State<'_, Library>, book_id: String, cfi: String) -> Result<(), String> {
    let mut db = lib.db()?;
    let tx = db.transaction().map_err(err)?;
    tx.execute(
        "DELETE FROM bookmarks WHERE book_id = ?1 AND cfi = ?2",
        params![book_id, cfi],
    )
    .map_err(err)?;
    record_tombstone(&tx, &book_id, "bookmark", &cfi).map_err(err)?;
    tx.commit().map_err(err)
}
