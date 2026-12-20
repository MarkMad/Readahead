//! The characters of a book, as the reader describes them: who is who, to come back to later.

use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::library::{clear_tombstone, err, now, record_tombstone, Library};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Character {
    /// Made up by the app; the same on every device.
    id: String,
    name: String,
    /// Other names they go by ("Lizzy", "Miss Bennet"), one per line.
    #[serde(default)]
    aliases: String,
    /// Who they are, in the reader's words.
    #[serde(default)]
    about: String,
    /// Passages of the book added to them, as JSON: [{cfi, text, progress}]. Kept as the app wrote it.
    #[serde(default)]
    quotes: String,
    /// Where in the book they were added from; None if added from the list.
    #[serde(default)]
    cfi: Option<String>,
    /// 0..1 through the book at that place.
    #[serde(default)]
    progress: Option<f64>,
    #[serde(default)]
    created_at: i64,
    #[serde(default)]
    updated_at: i64,
}

#[tauri::command]
pub async fn list_characters(lib: State<'_, Library>, book_id: String) -> Result<Vec<Character>, String> {
    let db = lib.db()?;
    let mut stmt = db
        .prepare(
            "SELECT id, name, aliases, about, quotes, cfi, progress, created_at, updated_at FROM characters
             WHERE book_id = ?1 ORDER BY created_at",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([&book_id], |r| {
            Ok(Character {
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
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    Ok(rows)
}

/// Add a character, or change the one with the same id. Where they were first added stays.
#[tauri::command]
pub async fn save_character(lib: State<'_, Library>, book_id: String, character: Character) -> Result<(), String> {
    let c = character;
    let name = c.name.trim();
    if name.is_empty() {
        return Err("A character needs a name".into());
    }
    let at = now();
    let mut db = lib.db()?;
    let tx = db.transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO characters (book_id, id, name, aliases, about, quotes, cfi, progress, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(book_id, id) DO UPDATE SET
             name = excluded.name, aliases = excluded.aliases, about = excluded.about, quotes = excluded.quotes,
             updated_at = excluded.updated_at",
        params![
            book_id,
            c.id,
            name,
            c.aliases.trim(),
            c.about.trim(),
            c.quotes,
            c.cfi,
            c.progress.map(|p| p.clamp(0.0, 1.0)),
            if c.created_at > 0 { c.created_at } else { at },
            at
        ],
    )
    .map_err(err)?;
    clear_tombstone(&tx, &book_id, "character", &c.id).map_err(err)?;
    tx.commit().map_err(err)
}

#[tauri::command]
pub async fn delete_character(lib: State<'_, Library>, book_id: String, id: String) -> Result<(), String> {
    let mut db = lib.db()?;
    let tx = db.transaction().map_err(err)?;
    tx.execute("DELETE FROM characters WHERE book_id = ?1 AND id = ?2", params![book_id, id]).map_err(err)?;
    // A tombstone's address column holds the character's id.
    record_tombstone(&tx, &book_id, "character", &id).map_err(err)?;
    tx.commit().map_err(err)
}
