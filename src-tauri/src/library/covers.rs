//! Cover image storage and Tauri commands.

use super::{body_bytes, err, now, Library};
use rusqlite::{params, OptionalExtension};
use std::fs;
use tauri::{ipc::Request, State};

impl Library {
    /// Keep a picture as a book's cover; returns where it is.
    pub fn set_cover(&self, id: &str, ext: &str, bytes: &[u8]) -> Result<String, String> {
        self.keep_cover(format!("{id}.{ext}"), id, bytes)
    }

    /// A cover the reader picked: under a new name, so the page shows it at once rather than the old one it has kept.
    pub fn change_cover(&self, id: &str, ext: &str, bytes: &[u8]) -> Result<String, String> {
        // "<id>.<time>.<ext>": sync finds a book's covers by their name starting with its id and a dot.
        let at = now();
        let path = self.keep_cover(format!("{id}.{at}.{ext}"), id, bytes)?;
        let db = self.db()?;
        db.execute("UPDATE books SET cover_at = ?2 WHERE id = ?1", params![id, at]).map_err(err)?;
        Ok(path)
    }

    /// The cover of a book whose file changed, under a new name too. One that the reader picked stays.
    pub fn renew_cover(&self, id: &str, ext: &str, bytes: &[u8]) -> Result<String, String> {
        let (cover, picked): (Option<String>, Option<i64>) = self
            .db()?
            .query_row("SELECT cover, cover_at FROM books WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(err)?;
        if picked.is_some() {
            return Ok(cover.map(|c| self.root.join("covers").join(c).to_string_lossy().into_owned()).unwrap_or_default());
        }
        self.keep_cover(format!("{id}.{}.{ext}", now()), id, bytes)
    }

    fn keep_cover(&self, name: String, id: &str, bytes: &[u8]) -> Result<String, String> {
        let db = self.db()?;
        // Only a book in the library has a cover: the id is in the file's name, so this also keeps the file in covers/.
        let old: Option<String> = db
            .query_row("SELECT cover FROM books WHERE id = ?1", [id], |r| r.get(0))
            .optional()
            .map_err(err)?
            .ok_or("No such book")?;
        let path = self.root.join("covers").join(&name);
        fs::write(&path, bytes).map_err(err)?;
        db.execute("UPDATE books SET cover = ?2 WHERE id = ?1", params![id, name])
            .map_err(err)?;
        if let Some(old) = old.filter(|o| *o != name) {
            let _ = fs::remove_file(self.root.join("covers").join(old));
        }
        Ok(path.to_string_lossy().into_owned())
    }

    pub fn remove_cover(&self, id: &str) -> Result<(), String> {
        let db = self.db()?;
        let old: Option<String> = db
            .query_row("SELECT cover FROM books WHERE id = ?1", [id], |r| r.get(0))
            .optional()
            .map_err(err)?
            .flatten();
        db.execute("UPDATE books SET cover = NULL, cover_at = ?2 WHERE id = ?1", params![id, now()])
            .map_err(err)?;
        if let Some(old) = old {
            let _ = fs::remove_file(self.root.join("covers").join(old));
        }
        Ok(())
    }
}

/// Store a cover image. Raw body = image bytes; headers carry the book id and MIME type.
#[tauri::command]
pub async fn save_cover(lib: State<'_, Library>, request: Request<'_>) -> Result<String, String> {
    let bytes = body_bytes(request.body())?;
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)
    };
    let id = header("x-book-id").ok_or("Missing x-book-id header")?;
    let ext = match header("content-type").as_deref() {
        Some("image/png") => "png",
        Some("image/webp") => "webp",
        Some("image/gif") => "gif",
        Some("image/svg+xml") => "svg",
        _ => "jpg",
    };
    // "x-cover-edit": the reader picked it, rather than it being read from the book.
    if header("x-cover-edit").is_some() {
        lib.change_cover(&id, ext, &bytes)
    } else if header("x-cover-renew").is_some() {
        lib.renew_cover(&id, ext, &bytes)
    } else {
        lib.set_cover(&id, ext, &bytes)
    }
}

/// Take a book's cover away (the library then draws one from its title).
#[tauri::command]
pub async fn remove_cover(lib: State<'_, Library>, id: String) -> Result<(), String> {
    lib.remove_cover(&id)
}
