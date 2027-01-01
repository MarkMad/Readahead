//! The book library: a SQLite catalogue plus the book files and covers.
//!
//! Layout under the app data dir:
//!   library.db          catalogue (books table)
//!   books/<id>.<ext>    imported copies of the book files; a linked book (`books.linked`) has none until it is edited
//!   covers/<id>.<ext>   cover images, served to the webview via the asset protocol
//!
//! A book's id is the SHA-256 of its bytes, so importing the same file twice
//! finds the existing entry instead of duplicating it.

pub mod annotations;
pub mod covers;
pub mod versions;
pub(crate) mod format;
mod schema;
pub mod scan;

pub(crate) use annotations::{clear_tombstone, record_tombstone};
pub(crate) use format::{sniff_format, SUPPORTED};
pub(crate) use schema::open_db;

use crate::organize::{self, Tree};
use format::{name_parts, safe_file_name, UNTITLED};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    borrow::Cow,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    State,
};

pub struct Library {
    pub(crate) db: Mutex<Connection>,
    pub(crate) root: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    id: String,
    title: String,
    author: String,
    format: String,
    /// Absolute path of the cover image, if there is one.
    cover_path: Option<String>,
    added_at: i64,
    last_read_at: Option<i64>,
    /// foliate CFI of the last reading position.
    location: Option<String>,
    /// 0..1 through the book.
    progress: f64,
    page: Option<i64>,
    total_pages: Option<i64>,
    /// Whether this device keeps the book in sync (false: it stays on this device only).
    sync_enabled: bool,
    /// When the book was last confirmed to be in the sync store; none if not yet.
    synced_at: Option<i64>,
    /// The folder the book is in; none at the top level.
    folder_id: Option<String>,
    tags: Vec<String>,
    /// Marked read (true) or unread (false) by the reader; none if never, when how far they got decides.
    read: Option<bool>,
    /// Custom shelf position chosen by the reader; none if never placed.
    sort_order: Option<f64>,
    details: BookDetails,
}

/// What a book says about itself besides title and author, as edited in the app (BookDetailsDialog). Empty fields are
/// unknown.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct BookDetails {
    pub series: String,
    /// The book's number in its series: "2", "2.5".
    pub series_index: String,
    pub publisher: String,
    /// A language tag: "ru", "en-GB".
    pub language: String,
    /// When it was published, as written: "1869", "2004-05-12".
    pub published: String,
    pub isbn: String,
    pub description: String,
    /// Subjects / genres read from the book's file.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub genres: Vec<String>,
}

impl BookDetails {
    pub(crate) fn from_json(json: Option<String>) -> Self {
        json.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default()
    }

    pub(crate) fn to_json(&self) -> Option<String> {
        (*self != Self::default()).then(|| serde_json::to_string(self).unwrap_or_default())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    book: Book,
    /// False when the file was already in the library.
    is_new: bool,
}

pub(crate) fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub(crate) fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// An error with the errors under it ("error sending request: connect error: dns error: ..."): the top message alone often hides the reason.
pub(crate) fn chain(e: &dyn std::error::Error) -> String {
    let mut text = e.to_string();
    let mut source = e.source();
    while let Some(inner) = source {
        text.push_str(": ");
        text.push_str(&inner.to_string());
        source = inner.source();
    }
    text
}

/// Write `bytes` to `path` via a sibling `.tmp` file so a crash never leaves a half-written file.
pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(err)?;
    }
    let tmp = path.with_extension(format!(
        "{}.tmp",
        path.extension().and_then(|e| e.to_str()).unwrap_or("part")
    ));
    fs::write(&tmp, bytes).map_err(err)?;
    fs::rename(&tmp, path).map_err(err)
}

/// The bytes of a binary request. Android's webview cannot send them raw: there they arrive as a JSON list of numbers.
pub(crate) fn body_bytes(body: &InvokeBody) -> Result<Cow<'_, [u8]>, String> {
    match body {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes)),
        InvokeBody::Json(list) => Vec::<u8>::deserialize(list)
            .map(Cow::Owned)
            .map_err(|_| "Expected image bytes".into()),
    }
}

impl Library {
    pub fn open(root: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        fs::create_dir_all(root.join("books"))?;
        fs::create_dir_all(root.join("covers"))?;
        let db = schema::open_db(&root.join("library.db"))?;
        Ok(Self { db: Mutex::new(db), root })
    }

    pub(crate) fn db(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.db.lock().map_err(err)
    }

    /// Where the library keeps its own copy of a book. Only this may be written to or deleted, never `book_file`.
    pub(crate) fn own_file(&self, id: &str, format: &str) -> PathBuf {
        self.root.join("books").join(format!("{id}.{format}"))
    }

    /// The file to read a book from: the library's own copy, or else the reader's file that it is linked to. Takes the
    /// database lock.
    pub(crate) fn book_file(&self, id: &str, format: &str) -> PathBuf {
        let own = self.own_file(id, format);
        if own.exists() {
            return own;
        }
        self.linked_file(id).unwrap_or(own)
    }

    fn read_book(&self, id: &str, format: &str) -> Result<Vec<u8>, String> {
        let file = self.book_file(id, format);
        fs::read(&file).map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound && file != self.own_file(id, format) {
                format!("The book's file is no longer at {}. Import it again from where it is now: your place and notes are kept.", file.display())
            } else {
                format!("Could not read book file: {e}")
            }
        })
    }

    /// The reader's own file that a book was imported from without copying it.
    fn linked_file(&self, id: &str) -> Option<PathBuf> {
        let db = self.db().ok()?;
        let linked: Option<String> = db.query_row("SELECT linked FROM books WHERE id = ?1", [id], |r| r.get(0)).ok()?;
        linked.map(PathBuf::from)
    }

    /// The book's file as it was before it was first edited in the app.
    pub(crate) fn original_file(&self, id: &str, format: &str) -> PathBuf {
        self.root.join("books").join(format!("{id}.original.{format}"))
    }

    /// Put the edited `bytes` in place of the book's file, keeping the file as it came the first time. A linked book gets
    /// a copy of its own: the reader's file stays as it is.
    pub fn replace_file(&self, id: &str, bytes: &[u8]) -> Result<i64, String> {
        if bytes.is_empty() {
            return Err("The edited book is empty".into());
        }
        let format = self.format_of(id)?;
        let file = self.book_file(id, &format);
        let original = self.original_file(id, &format);
        if !original.exists() {
            fs::copy(&file, &original).map_err(err)?;
        }
        write_atomic(&self.own_file(id, &format), bytes)?;
        let at = now();
        let db = self.db()?;
        db.execute("UPDATE books SET file_at = ?2 WHERE id = ?1", params![id, at]).map_err(err)?;
        Ok(at)
    }

    /// Back to the file as it came, before any edit.
    pub fn restore_file(&self, id: &str) -> Result<(), String> {
        let format = self.format_of(id)?;
        let original = self.original_file(id, &format);
        if !original.exists() {
            return Ok(());
        }
        let bytes = fs::read(&original).map_err(err)?;
        self.replace_file(id, &bytes)?;
        fs::remove_file(&original).map_err(err)?;
        // A linked book needs no copy again, if the reader's file is still what it was.
        if self.linked_file(id).and_then(|f| fs::read(f).ok()).is_some_and(|b| b == bytes) {
            let _ = fs::remove_file(self.own_file(id, &format));
        }
        Ok(())
    }

    /// A copy of a book's file in `dir`, named after the book rather than its id.
    fn copy_for_sharing(&self, id: &str, dir: &Path) -> Result<PathBuf, String> {
        let (title, format): (String, String) = self
            .db()?
            .query_row("SELECT title, format FROM books WHERE id = ?1", params![id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .map_err(err)?;
        fs::create_dir_all(dir).map_err(err)?;
        let to = dir.join(format!("{}.{format}", safe_file_name(&title)));
        fs::copy(self.book_file(id, &format), &to).map_err(err)?;
        Ok(to)
    }

    fn row_to_book(&self, row: &Row) -> rusqlite::Result<Book> {
        let cover: Option<String> = row.get("cover")?;
        Ok(Book {
            id: row.get("id")?,
            title: row.get("title")?,
            author: row.get("author")?,
            format: row.get("format")?,
            cover_path: cover.map(|c| self.root.join("covers").join(c).to_string_lossy().into_owned()),
            added_at: row.get("added_at")?,
            last_read_at: row.get("last_read_at")?,
            location: row.get("location")?,
            progress: row.get("progress")?,
            page: row.get("page")?,
            total_pages: row.get("total_pages")?,
            sync_enabled: row.get::<_, i64>("sync_enabled")? != 0,
            synced_at: row.get("synced_at")?,
            folder_id: row.get("folder_id")?,
            tags: Vec::new(),
            read: row.get::<_, Option<i64>>("read")?.map(|r| r != 0),
            sort_order: row.get("sort_order")?,
            details: BookDetails::from_json(row.get("details")?),
        })
    }

    /// Every book, the last one read or added first.
    pub(crate) fn all_books(&self, db: &Connection) -> rusqlite::Result<Vec<Book>> {
        let mut stmt = db.prepare("SELECT * FROM books ORDER BY COALESCE(last_read_at, added_at) DESC")?;
        let mut books = stmt.query_map([], |r| self.row_to_book(r))?.collect::<rusqlite::Result<Vec<_>>>()?;
        organise(db, &mut books)?;
        Ok(books)
    }

    fn get(&self, db: &Connection, id: &str) -> rusqlite::Result<Option<Book>> {
        let mut book = db
            .query_row("SELECT * FROM books WHERE id = ?1", [id], |r| self.row_to_book(r))
            .optional()?;
        if let Some(book) = &mut book {
            organise(db, std::slice::from_mut(book))?;
        }
        Ok(book)
    }

    fn format_of(&self, id: &str) -> Result<String, String> {
        let db = self.db()?;
        db.query_row("SELECT format FROM books WHERE id = ?1", [id], |r| r.get(0))
            .optional()
            .map_err(err)?
            .ok_or_else(|| format!("No book with id {id}"))
    }

    /// Store the bytes as a new book (or find the existing one with the same content).
    pub(crate) fn add_book(&self, bytes: &[u8], format: &str, title: &str) -> Result<ImportResult, String> {
        self.add(bytes, format, title, None)
    }

    /// Add a book by the `bytes` of its file: a copy of them, or with `link` only where the file is.
    fn add(&self, bytes: &[u8], format: &str, title: &str, link: Option<&str>) -> Result<ImportResult, String> {
        let mut id = hex(&Sha256::digest(bytes))[..32].to_string();
        if let Some(link) = link {
            // Another app may have changed the file since (Calibre writes details into it): it is still the same book.
            let db = self.db()?;
            let known: Option<String> = db
                .query_row(
                    "SELECT id FROM books WHERE linked = ?1 AND NOT EXISTS (SELECT 1 FROM books WHERE id = ?2)",
                    [link, &id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(err)?;
            id = known.unwrap_or(id);
        }
        self.mend(&id, bytes, link)?;

        {
            let db = self.db()?;
            if let Some(book) = self.get(&db, &id).map_err(err)? {
                // Imported again with a name where it had none (Android used to lose them): take the name.
                if book.title == UNTITLED && title != UNTITLED {
                    db.execute("UPDATE books SET title = ?2 WHERE id = ?1", params![id, title]).map_err(err)?;
                    let book = self.get(&db, &id).map_err(err)?.ok_or("Import failed")?;
                    return Ok(ImportResult { book, is_new: false });
                }
                return Ok(ImportResult { book, is_new: false });
            }
        }

        if link.is_none() {
            fs::write(self.own_file(&id, format), bytes).map_err(err)?;
        }
        let db = self.db()?;
        db.execute(
            // Synced from the start, unless Settings → Sync says not to.
            "INSERT INTO books (id, title, format, added_at, linked, sync_enabled)
             VALUES (?1, ?2, ?3, ?4, ?5, COALESCE((SELECT value FROM meta WHERE key = 'sync.new'), '1') <> '0')",
            params![id, title, format, now(), link],
        )
        .map_err(err)?;
        // Imported again after being removed: it is wanted after all.
        db.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind IN ('book', 'left')", [&id]).map_err(err)?;
        db.execute("DELETE FROM excluded WHERE book_id = ?1", [&id]).map_err(err)?;
        let book = self.get(&db, &id).map_err(err)?.ok_or("Import failed")?;
        Ok(ImportResult { book, is_new: true })
    }

    /// A book in the library whose file is gone, as a linked one's is once it was moved, has it again when it is imported
    /// again.
    fn mend(&self, id: &str, bytes: &[u8], link: Option<&str>) -> Result<(), String> {
        let Ok(format) = self.format_of(id) else { return Ok(()) };
        if self.book_file(id, &format).exists() {
            return Ok(());
        }
        match link {
            Some(link) => self.db()?.execute("UPDATE books SET linked = ?2 WHERE id = ?1", [id, link]).map_err(err).map(|_| ()),
            None => write_atomic(&self.own_file(id, &format), bytes),
        }
    }

    fn add_made_book(&self, name: &str, bytes: &[u8]) -> Result<ImportResult, String> {
        let (title, format) = name_parts(name);
        if !SUPPORTED.contains(&format.as_str()) {
            return Err("That is not a kind of book Readahead reads".into());
        }
        if bytes.is_empty() {
            return Err("The book is empty".into());
        }
        self.add_book(bytes, &format, &title)
    }

    /// Delete a book with its files and notes; `why` says what syncing should make of it.
    pub(crate) fn remove(&self, id: &str, why: Removal) -> Result<(), String> {
        let format = self.format_of(id)?;
        let cover: Option<String> = {
            let db = self.db()?;
            let cover = db
                .query_row("SELECT cover FROM books WHERE id = ?1", [id], |r| r.get(0))
                .optional()
                .map_err(err)?
                .flatten();
            db.execute("DELETE FROM highlights WHERE book_id = ?1", [id]).map_err(err)?;
            db.execute("DELETE FROM bookmarks WHERE book_id = ?1", [id]).map_err(err)?;
            db.execute("DELETE FROM characters WHERE book_id = ?1", [id]).map_err(err)?;
            db.execute("DELETE FROM book_tags WHERE book_id = ?1", [id]).map_err(err)?;
            // That it was taken out of sync is still to be told, or its copy would stay stored.
            db.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind != 'left'", [id]).map_err(err)?;
            // What was read stays in the statistics, and stays on this device if the book did.
            db.execute(
                "UPDATE reading_sessions SET private = 1 WHERE book_id = ?1 AND ?1 IN (SELECT id FROM books WHERE sync_enabled = 0)",
                [id],
            )
            .map_err(err)?;
            db.execute("DELETE FROM books WHERE id = ?1", [id]).map_err(err)?;
            match why {
                Removal::Everywhere => db.execute(
                    "INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'book', '', ?2)",
                    params![id, now()],
                ),
                Removal::ThisDevice => db.execute("INSERT OR IGNORE INTO excluded (book_id) VALUES (?1)", [id]),
                Removal::Follow(at) => db.execute(
                    "INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'book', '', ?2)",
                    params![id, at],
                ),
            }
            .map_err(err)?;
            cover
        };
        // Files are best-effort: the catalogue row is what matters. A linked book's file is the reader's, and stays.
        let _ = fs::remove_file(self.own_file(id, &format));
        let _ = fs::remove_file(self.original_file(id, &format));
        self.remove_all_versions(id);
        if let Some(c) = cover {
            let _ = fs::remove_file(self.root.join("covers").join(c));
        }
        Ok(())
    }

    /// Keep a book in sync from now on.
    pub(crate) fn start_sync(&self, id: &str) -> Result<(), String> {
        let mut db = self.db()?;
        let tx = db.transaction().map_err(err)?;
        // It counts as added now, so a removal made elsewhere meanwhile doesn't take it away. And as added after it was
        // taken out of sync, even by a device whose clock is ahead.
        tx.execute(
            "UPDATE books SET sync_enabled = 1, synced_at = NULL, sync_since = MAX(?2, COALESCE(
                 (SELECT deleted_at + 1 FROM tombstones WHERE book_id = ?1 AND kind = 'left'), 0)) WHERE id = ?1",
            params![id, now()],
        )
        .map_err(err)?;
        tx.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'left'", [id]).map_err(err)?;
        tx.commit().map_err(err)
    }

    /// Take a book out of sync at this time: every place deletes what it stores of it, and the other devices keep their
    /// copy without syncing it. Not if it was added later than that, or is not synced here; tells whether it was done.
    pub(crate) fn leave_sync(&self, id: &str, at: i64) -> Result<bool, String> {
        let mut db = self.db()?;
        let tx = db.transaction().map_err(err)?;
        let left = tx
            .execute(
                "UPDATE books SET sync_enabled = 0, synced_at = NULL, file_stored_at = 0
                 WHERE id = ?1 AND sync_enabled = 1 AND COALESCE(sync_since, added_at) <= ?2",
                params![id, at],
            )
            .map_err(err)?
            > 0;
        if left {
            tx.execute(
                "INSERT OR REPLACE INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'left', '', ?2)",
                params![id, at],
            )
            .map_err(err)?;
        }
        tx.commit().map_err(err)?;
        Ok(left)
    }

    /// When a book was added, or last put in sync.
    fn synced_since(&self, id: &str) -> Result<i64, String> {
        self.db()?
            .query_row("SELECT COALESCE(sync_since, added_at) FROM books WHERE id = ?1", [id], |r| r.get(0))
            .map_err(err)
    }
}

/// Fill in each book's tags, and replace a folder that is gone by the one that took its contents.
fn organise(db: &Connection, books: &mut [Book]) -> rusqlite::Result<()> {
    let tree = Tree::load(db)?;
    let mut tags = organize::all_tags(db)?;
    for book in books {
        book.folder_id = tree.resolve(book.folder_id.as_deref());
        book.tags = tags.remove(&book.id).unwrap_or_default();
    }
    Ok(())
}

/// Whether a file is in the system's folder for temporary files, as one opened from a mail or an archive is.
fn is_temporary(path: &Path) -> bool {
    match (path.canonicalize(), std::env::temp_dir().canonicalize()) {
        (Ok(path), Ok(temp)) => path.starts_with(temp),
        _ => false,
    }
}

/// Copy a book file into the library and add it to the catalogue. `link`: leave the file where it is, and read it from
/// there; not one that is about to be gone.
/// The title starts as the file name; the frontend fills in real metadata.
#[tauri::command]
pub async fn import_book(lib: State<'_, Library>, path: String, link: Option<bool>) -> Result<ImportResult, String> {
    let src = Path::new(&path);
    let format = src
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_lowercase)
        .filter(|e| SUPPORTED.contains(&e.as_str()))
        .ok_or_else(|| format!("Unsupported file type: {path}"))?;
    let bytes = fs::read(src).map_err(|e| format!("Could not read {path}: {e}"))?;
    let title = src
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| UNTITLED.into());
    let link = if link == Some(true) && !is_temporary(src) {
        Some(std::path::absolute(src).map_err(err)?.to_string_lossy().into_owned())
    } else {
        None
    };
    lib.add(&bytes, &format, &title, link.as_deref())
}

/// Import a book from a content:// link, as Android's file picker hands out.
#[tauri::command]
pub async fn import_book_uri(
    app: tauri::AppHandle,
    lib: State<'_, Library>,
    uri: String,
    name: Option<String>,
) -> Result<ImportResult, String> {
    use tauri_plugin_fs::{FilePath, FsExt};
    let path: FilePath = uri.parse().map_err(|_| format!("Bad file link: {uri}"))?;
    let bytes = app.fs().read(path).map_err(|e| format!("Could not read the file: {e}"))?;
    let (title, ext) = name_parts(name.as_deref().filter(|n| !n.trim().is_empty()).unwrap_or(&uri));
    let format = if SUPPORTED.contains(&ext.as_str()) {
        ext
    } else {
        sniff_format(&bytes).ok_or("That does not look like a supported book")?.to_string()
    };
    lib.add_book(&bytes, &format, &title)
}

/// Add a book that is not a file yet, such as one a plugin has made. Raw body = its bytes; the header `x-book-name` is
/// what to call it, percent-encoded, ending in its format.
#[tauri::command]
pub async fn import_book_bytes(lib: State<'_, Library>, request: Request<'_>) -> Result<ImportResult, String> {
    let name = request
        .headers()
        .get("x-book-name")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing x-book-name header")?;
    lib.add_made_book(name, &body_bytes(request.body())?)
}

#[tauri::command]
pub async fn list_books(lib: State<'_, Library>) -> Result<Vec<Book>, String> {
    let db = lib.db()?;
    lib.all_books(&db).map_err(err)
}

/// The book file's bytes, sent as a raw binary response.
#[tauri::command]
pub async fn read_library_book(lib: State<'_, Library>, id: String) -> Result<Response, String> {
    let format = lib.format_of(&id)?;
    lib.read_book(&id, &format).map(Response::new)
}

/// Where the file is that the book is read from: the reader's own, or the library's copy.
#[tauri::command]
pub async fn book_path(lib: State<'_, Library>, id: String) -> Result<String, String> {
    let format = lib.format_of(&id)?;
    Ok(lib.book_file(&id, &format).to_string_lossy().into_owned())
}

/// The title, author and details read from the book's file when it was added. Not an edit: a later edit, or one from
/// another device, is kept.
#[tauri::command]
pub async fn set_book_meta(
    lib: State<'_, Library>,
    id: String,
    title: String,
    author: String,
    details: Option<BookDetails>,
) -> Result<(), String> {
    let db = lib.db()?;
    let details_json = details.and_then(|d| d.to_json());
    db.execute(
        "UPDATE books SET title = ?2, author = ?3, details = COALESCE(details, ?4) WHERE id = ?1 AND meta_at = 0",
        params![id, title, author, details_json],
    )
    .map_err(err)?;
    Ok(())
}

/// The reader's edit of a book's title, author and details; the latest edit wins across devices.
#[tauri::command]
pub async fn set_book_details(
    lib: State<'_, Library>,
    id: String,
    title: String,
    author: String,
    details: BookDetails,
) -> Result<(), String> {
    let title = title.trim();
    if title.is_empty() {
        return Err("A book needs a title".into());
    }
    let db = lib.db()?;
    db.execute(
        "UPDATE books SET title = ?2, author = ?3, details = ?4, meta_at = ?5 WHERE id = ?1",
        params![id, title, author.trim(), details.to_json(), now()],
    )
    .map_err(err)?;
    Ok(())
}

/// For the phone's share sheet, which takes files from the app's cache only. Returns the copy's path.
#[tauri::command]
pub async fn share_copy(app: tauri::AppHandle, lib: State<'_, Library>, id: String) -> Result<String, String> {
    use tauri::Manager;
    let dir = app.path().app_cache_dir().map_err(err)?.join("share");
    // Only the latest one is kept.
    let _ = fs::remove_dir_all(&dir);
    Ok(lib.copy_for_sharing(&id, &dir)?.to_string_lossy().into_owned())
}

/// Save an edited book file (BookEditor). Raw body = the file's bytes; header `x-book-id`. Returns when it was saved.
#[tauri::command]
pub async fn replace_book_file(lib: State<'_, Library>, request: Request<'_>) -> Result<i64, String> {
    let bytes = body_bytes(request.body())?;
    let id = request
        .headers()
        .get("x-book-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing x-book-id header")?;
    lib.replace_file(id, &bytes)
}

/// Whether the book was edited in the app, so it can go back to how it came.
#[tauri::command]
pub async fn book_was_edited(lib: State<'_, Library>, id: String) -> Result<bool, String> {
    let format = lib.format_of(&id)?;
    Ok(lib.original_file(&id, &format).exists())
}

#[tauri::command]
pub async fn restore_book_file(lib: State<'_, Library>, id: String) -> Result<(), String> {
    lib.restore_file(&id)
}

#[tauri::command]
pub async fn save_progress(
    lib: State<'_, Library>,
    id: String,
    location: String,
    progress: f64,
    page: Option<i64>,
    total_pages: Option<i64>,
) -> Result<(), String> {
    let db = lib.db()?;
    db.execute(
        "UPDATE books SET location = ?2, progress = ?3, page = ?4, total_pages = ?5,
         last_read_at = ?6 WHERE id = ?1",
        params![id, location, progress.clamp(0.0, 1.0), page, total_pages, now()],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn remove_book(lib: State<'_, Library>, id: String, everywhere: bool) -> Result<(), String> {
    lib.remove(&id, if everywhere { Removal::Everywhere } else { Removal::ThisDevice })
}

/// Why a book is being deleted, which decides what syncing does about it.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Removal {
    /// The user deleted it: syncing removes it from every device and the store.
    Everywhere,
    /// The user deleted it from this device only: it stays elsewhere, and syncing
    /// must not download it here again.
    ThisDevice,
    /// Another device removed it at this time and syncing follows. The time is kept, to tell
    /// the other places this device syncs with; a book added again later still comes back.
    Follow(i64),
}

/// Keep a book in sync, or stop: it then stays on this device only. What is stored of it stays too, and other devices
/// go on syncing it, unless `delete_stored`: the next sync then deletes that, and they keep their copy unsynced.
#[tauri::command]
pub async fn set_book_sync(
    lib: State<'_, Library>,
    id: String,
    enabled: bool,
    delete_stored: Option<bool>,
) -> Result<(), String> {
    if enabled {
        lib.start_sync(&id)
    } else if delete_stored == Some(true) {
        lib.leave_sync(&id, now().max(lib.synced_since(&id)?)).map(|_| ())
    } else {
        lib.db()?.execute("UPDATE books SET sync_enabled = 0 WHERE id = ?1", [&id]).map_err(err).map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn importing_again_names_a_book_that_had_no_name() {
        let root = std::env::temp_dir().join(format!("readahead-name-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let lib = Library::open(root).unwrap();
        let first = lib.add_book(b"%PDF-1.7 same bytes", "pdf", UNTITLED).unwrap();
        assert_eq!(first.book.title, "Untitled");
        let again = lib.add_book(b"%PDF-1.7 same bytes", "pdf", "Solaris").unwrap();
        assert!(!again.is_new);
        assert_eq!(again.book.title, "Solaris");
        // A name it has already is kept.
        assert_eq!(lib.add_book(b"%PDF-1.7 same bytes", "pdf", "Other").unwrap().book.title, "Solaris");
    }

    #[test]
    fn a_made_book_is_added_under_its_name() {
        let root = std::env::temp_dir().join(format!("readahead-made-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let lib = Library::open(root).unwrap();
        let made = lib.add_made_book("%D0%92%D0%BE%D0%B9%D0%BD%D0%B0.epub", b"PK").unwrap();
        assert!(made.is_new);
        assert_eq!((made.book.title.as_str(), made.book.format.as_str()), ("Война", "epub"));
        for (name, bytes) in [("page.html", &b"<script>"[..]), ("nothing", b"x"), ("empty.epub", b"")] {
            assert!(lib.add_made_book(name, bytes).is_err(), "{name}");
        }
    }

    #[test]
    fn an_edited_file_keeps_the_original_and_can_go_back() {
        let root = std::env::temp_dir().join(format!("readahead-edit-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let lib = Library::open(root.clone()).unwrap();
        let book = lib.add_book(b"first", "txt", "A book").unwrap().book;
        lib.replace_file(&book.id, b"second").unwrap();
        lib.replace_file(&book.id, b"third").unwrap();
        assert_eq!(fs::read(lib.book_file(&book.id, "txt")).unwrap(), b"third");
        assert_eq!(fs::read(lib.original_file(&book.id, "txt")).unwrap(), b"first");
        lib.restore_file(&book.id).unwrap();
        assert_eq!(fs::read(lib.book_file(&book.id, "txt")).unwrap(), b"first");
        assert!(!lib.original_file(&book.id, "txt").exists());
        let _ = fs::remove_dir_all(root);
    }

    /// An empty library, and a book file outside it.
    fn with_outside_file(name: &str, bytes: &[u8]) -> (Library, PathBuf, String) {
        let root = std::env::temp_dir().join(format!("readahead-{name}-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("mine")).unwrap();
        let file = root.join("mine").join("Dune.txt");
        fs::write(&file, bytes).unwrap();
        let link = file.to_string_lossy().into_owned();
        (Library::open(root.join("library")).unwrap(), file, link)
    }

    #[test]
    fn a_linked_book_is_read_from_where_it_is_and_never_changed() {
        let (lib, file, link) = with_outside_file("linked", b"first");
        let id = lib.add(b"first", "txt", "Dune", Some(&link)).unwrap().book.id;
        assert!(!lib.own_file(&id, "txt").exists());
        assert_eq!(lib.read_book(&id, "txt").unwrap(), b"first");

        // Edited: the library gets a copy, the file stays as it was.
        lib.replace_file(&id, b"second").unwrap();
        assert_eq!(lib.read_book(&id, "txt").unwrap(), b"second");
        assert_eq!(fs::read(&file).unwrap(), b"first");
        // And back: no copy is needed any more.
        lib.restore_file(&id).unwrap();
        assert!(!lib.own_file(&id, "txt").exists() && !lib.original_file(&id, "txt").exists());
        assert_eq!(lib.read_book(&id, "txt").unwrap(), b"first");

        lib.replace_file(&id, b"second").unwrap();
        lib.remove(&id, Removal::Everywhere).unwrap();
        assert!(!lib.own_file(&id, "txt").exists());
        assert_eq!(fs::read(&file).unwrap(), b"first");
    }

    #[test]
    fn going_back_keeps_the_first_file_if_the_linked_one_changed() {
        let (lib, file, link) = with_outside_file("linked-changed", b"first");
        let id = lib.add(b"first", "txt", "Dune", Some(&link)).unwrap().book.id;
        lib.replace_file(&id, b"second").unwrap();
        fs::write(&file, b"changed by another app").unwrap();
        lib.restore_file(&id).unwrap();
        assert_eq!(lib.read_book(&id, "txt").unwrap(), b"first");
        assert_eq!(fs::read(&file).unwrap(), b"changed by another app");
    }

    #[test]
    fn a_linked_file_that_moved_is_found_again_by_importing_it() {
        let (lib, file, link) = with_outside_file("linked-moved", b"first");
        let id = lib.add(b"first", "txt", "Dune", Some(&link)).unwrap().book.id;
        let moved = file.with_file_name("Dune 1.txt");
        fs::rename(&file, &moved).unwrap();
        assert!(lib.read_book(&id, "txt").unwrap_err().contains("Dune.txt"));

        let again = lib.add(b"first", "txt", "Dune 1", Some(&moved.to_string_lossy())).unwrap();
        assert!(!again.is_new && again.book.id == id);
        assert_eq!(lib.book_file(&id, "txt"), moved);
        // Or copied this time, when links are off.
        fs::remove_file(&moved).unwrap();
        assert!(!lib.add_book(b"first", "txt", "Dune").unwrap().is_new);
        assert_eq!(fs::read(lib.own_file(&id, "txt")).unwrap(), b"first");
    }

    #[test]
    fn a_linked_file_changed_by_another_app_is_still_the_same_book() {
        let (lib, file, link) = with_outside_file("linked-same", b"first");
        let id = lib.add(b"first", "txt", "Dune", Some(&link)).unwrap().book.id;
        fs::write(&file, b"first, with a cover").unwrap();
        let again = lib.add(b"first, with a cover", "txt", "Dune", Some(&link)).unwrap();
        assert!(!again.is_new && again.book.id == id);
        // One that was copied before stays so.
        let copied = lib.add_book(b"other", "txt", "Other").unwrap().book.id;
        lib.add(b"other", "txt", "Other", Some("nowhere.txt")).unwrap();
        assert_eq!(lib.book_file(&copied, "txt"), lib.own_file(&copied, "txt"));
    }

    #[test]
    fn a_book_is_shared_under_its_title() {
        assert_eq!(safe_file_name("Dune: Part 1/2?"), "Dune Part 1 2");
        assert_eq!(safe_file_name("../.."), "book");
        assert_eq!(safe_file_name(&"Ж".repeat(200)).chars().count(), 80);
        let root = std::env::temp_dir().join(format!("readahead-share-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let lib = Library::open(root.clone()).unwrap();
        let book = lib.add_book(b"%PDF-1.7 to share", "pdf", "Solaris").unwrap().book;
        let copy = lib.copy_for_sharing(&book.id, &root.join("share")).unwrap();
        assert_eq!(copy.file_name().unwrap(), "Solaris.pdf");
        assert_eq!(std::fs::read(copy).unwrap(), b"%PDF-1.7 to share");
    }

    #[test]
    fn a_cover_is_kept_only_for_a_book_in_the_library() {
        let root = std::env::temp_dir().join(format!("readahead-cover-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let lib = Library::open(root.join("library")).unwrap();
        let book = lib.add_book(b"%PDF-1.7 with a cover", "pdf", "Solaris").unwrap().book;
        let kept = lib.set_cover(&book.id, "png", b"a picture").unwrap();
        assert_eq!(fs::read(kept).unwrap(), b"a picture");
        // An id that is not a book's, such as one that climbs out of covers/, writes nothing.
        for id in ["../../outside", "..\\..\\outside", "no-such-book"] {
            assert!(lib.set_cover(id, "png", b"x").is_err());
            assert!(lib.change_cover(id, "png", b"x").is_err());
        }
        assert!(!root.join("outside.png").exists());
        assert!(!lib.root.join("covers").join("no-such-book.png").exists());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn binary_requests_are_read_raw_or_as_android_sends_them() {
        let raw = InvokeBody::Raw(vec![255, 216, 0]);
        assert_eq!(body_bytes(&raw).unwrap().as_ref(), [255, 216, 0]);
        let list = InvokeBody::Json(serde_json::json!([255, 216, 0]));
        assert_eq!(body_bytes(&list).unwrap().as_ref(), [255, 216, 0]);
        assert!(body_bytes(&InvokeBody::Json(serde_json::json!({ "no": 1 }))).is_err());
        assert!(body_bytes(&InvokeBody::Json(serde_json::json!([256]))).is_err());
    }
}
