//! The book library: a SQLite catalogue plus the book files and covers.
//!
//! Layout under the app data dir:
//!   library.db          catalogue (books table)
//!   books/<id>.<ext>    imported copies of the book files
//!   covers/<id>.<ext>   cover images, served to the webview via the asset protocol
//!
//! A book's id is the SHA-256 of its bytes, so importing the same file twice
//! finds the existing entry instead of duplicating it.

use crate::organize::{self, Tree};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    borrow::Cow,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use serde::Deserialize;
use tauri::{
    ipc::{InvokeBody, Request, Response},
    State,
};

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS books (
    id            TEXT PRIMARY KEY,
    title         TEXT NOT NULL,
    author        TEXT NOT NULL DEFAULT '',
    format        TEXT NOT NULL,
    cover         TEXT,
    added_at      INTEGER NOT NULL,
    last_read_at  INTEGER,
    location      TEXT,
    progress      REAL NOT NULL DEFAULT 0,
    page          INTEGER,
    total_pages   INTEGER
);
CREATE TABLE IF NOT EXISTS highlights (
    book_id    TEXT NOT NULL,
    cfi        TEXT NOT NULL,
    section    INTEGER NOT NULL,
    color      TEXT NOT NULL,
    style      TEXT NOT NULL,
    text       TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    PRIMARY KEY (book_id, cfi)
);
CREATE TABLE IF NOT EXISTS bookmarks (
    book_id    TEXT NOT NULL,
    cfi        TEXT NOT NULL,
    section    INTEGER NOT NULL,
    label      TEXT NOT NULL DEFAULT '',
    excerpt    TEXT NOT NULL DEFAULT '',
    progress   REAL NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (book_id, cfi)
);
-- The characters of a book, as the reader describes them (characters.rs). `aliases`: one name a line; `quotes`: the
-- passages added to them, as JSON (the app reads it).
CREATE TABLE IF NOT EXISTS characters (
    book_id    TEXT NOT NULL,
    id         TEXT NOT NULL,
    name       TEXT NOT NULL,
    aliases    TEXT NOT NULL DEFAULT '',
    about      TEXT NOT NULL DEFAULT '',
    quotes     TEXT NOT NULL DEFAULT '',
    cfi        TEXT,
    progress   REAL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (book_id, id)
);
-- Deleted highlights, bookmarks and characters, so a deletion can reach other devices when syncing.
CREATE TABLE IF NOT EXISTS tombstones (
    book_id    TEXT NOT NULL,
    kind       TEXT NOT NULL,
    cfi        TEXT NOT NULL,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (book_id, kind, cfi)
);
-- Books deleted from this device only: syncing must not download them again.
CREATE TABLE IF NOT EXISTS excluded (
    book_id TEXT PRIMARY KEY
);
-- Small key/value settings (sync provider, last sync time, device id).
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
-- How the library is organised (see organize.rs). Deleted folders and removed tags stay, marked, for syncing.
CREATE TABLE IF NOT EXISTS folders (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    parent_id  TEXT,
    deleted    INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);
-- Online catalogs the reader added (see opds.rs). Removed ones stay, marked, for syncing.
CREATE TABLE IF NOT EXISTS catalogs (
    url        TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    removed    INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS book_tags (
    book_id    TEXT NOT NULL,
    key        TEXT NOT NULL, -- the name in lower case
    name       TEXT NOT NULL,
    removed    INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (book_id, key)
);
";

pub(crate) const SUPPORTED: &[&str] = &["epub", "mobi", "azw3", "azw", "fb2", "fbz", "cbz", "pdf", "txt", "md", "markdown", "docx", "pptx", "xlsx", "csv"];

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
}

impl BookDetails {
    pub(crate) fn from_json(json: Option<String>) -> Self {
        json.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default()
    }

    pub(crate) fn to_json(&self) -> Option<String> {
        (*self != Self::default()).then(|| serde_json::to_string(self).unwrap_or_default())
    }
}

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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    book: Book,
    /// False when the file was already in the library.
    is_new: bool,
}

/// Add a column to an existing table if it isn't there yet.
fn add_column(db: &Connection, table: &str, column: &str, definition: &str) {
    let exists = db
        .prepare(&format!("SELECT 1 FROM pragma_table_info('{table}') WHERE name = ?1"))
        .and_then(|mut s| s.exists([column]))
        .unwrap_or(false);
    if !exists {
        if let Err(e) = db.execute(&format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"), []) {
            eprintln!("Could not add {table}.{column}: {e}");
        }
    }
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

impl Library {
    pub fn open(root: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        fs::create_dir_all(root.join("books"))?;
        fs::create_dir_all(root.join("covers"))?;
        let db = Connection::open(root.join("library.db"))?;
        db.execute_batch("PRAGMA journal_mode = WAL;")?;
        db.execute_batch(SCHEMA)?;
        // Columns added after the first release; older databases get them here.
        add_column(&db, "highlights", "progress", "REAL");
        add_column(&db, "bookmarks", "name", "TEXT NOT NULL DEFAULT ''");
        // When an annotation last changed, so a sync can tell which copy is newer.
        add_column(&db, "highlights", "updated_at", "INTEGER NOT NULL DEFAULT 0");
        add_column(&db, "highlights", "note", "TEXT");
        // Per book: whether this device syncs it, when it was last confirmed in step with the
        // store (null: not yet), and when syncing was last switched on (it counts as re-added).
        add_column(&db, "books", "sync_enabled", "INTEGER NOT NULL DEFAULT 1");
        add_column(&db, "books", "synced_at", "INTEGER");
        add_column(&db, "books", "sync_since", "INTEGER");
        // The book's folder, and when it was last moved (0: never).
        add_column(&db, "books", "folder_id", "TEXT");
        add_column(&db, "books", "folder_at", "INTEGER NOT NULL DEFAULT 0");
        // Marked read (1) or unread (0) by the reader, null if never (then how far they got says), and when (0: never).
        add_column(&db, "books", "read", "INTEGER");
        add_column(&db, "books", "read_at", "INTEGER NOT NULL DEFAULT 0");
        add_column(&db, "bookmarks", "updated_at", "INTEGER NOT NULL DEFAULT 0");
        add_column(&db, "characters", "quotes", "TEXT NOT NULL DEFAULT ''");
        // What the reader wrote about the book besides title and author (series, publisher, description...), as JSON
        // (`BookDetails`), and when the title, author or these were last edited (0: never).
        add_column(&db, "books", "details", "TEXT");
        add_column(&db, "books", "meta_at", "INTEGER NOT NULL DEFAULT 0");
        // When the book's file was last edited in the app (0: never), and which edit this device last stored for sync.
        add_column(&db, "books", "file_at", "INTEGER NOT NULL DEFAULT 0");
        add_column(&db, "books", "file_stored_at", "INTEGER NOT NULL DEFAULT 0");
        // When the reader last chose the cover (0: never), so the latest choice reaches their other devices.
        add_column(&db, "books", "cover_at", "INTEGER NOT NULL DEFAULT 0");
        Ok(Self { db: Mutex::new(db), root })
    }

    pub(crate) fn book_file(&self, id: &str, format: &str) -> PathBuf {
        self.root.join("books").join(format!("{id}.{format}"))
    }

    /// The book's file as it was before it was first edited in the app.
    pub(crate) fn original_file(&self, id: &str, format: &str) -> PathBuf {
        self.root.join("books").join(format!("{id}.original.{format}"))
    }

    /// Put the edited `bytes` in place of the book's file, keeping the file as it came the first time.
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
        // Written beside it and then moved over it, so a crash never leaves half a book.
        let part = file.with_extension(format!("{format}.part"));
        fs::write(&part, bytes).map_err(err)?;
        fs::rename(&part, &file).map_err(err)?;
        let at = now();
        let db = self.db.lock().map_err(err)?;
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
        fs::remove_file(&original).map_err(err)
    }

    /** A copy of a book's file in `dir`, named after the book rather than its id. */
    fn copy_for_sharing(&self, id: &str, dir: &Path) -> Result<PathBuf, String> {
        let (title, format): (String, String) = self
            .db
            .lock()
            .map_err(err)?
            .query_row("SELECT title, format FROM books WHERE id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?)))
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
            details: BookDetails::from_json(row.get("details")?),
        })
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
        let db = self.db.lock().map_err(err)?;
        db.query_row("SELECT format FROM books WHERE id = ?1", [id], |r| r.get(0))
            .optional()
            .map_err(err)?
            .ok_or_else(|| format!("No book with id {id}"))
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

/// Copy a book file into the library and add it to the catalogue.
/// The title starts as the file name; the frontend fills in real metadata.
#[tauri::command]
pub async fn import_book(lib: State<'_, Library>, path: String) -> Result<ImportResult, String> {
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
    lib.add_book(&bytes, &format, &title)
}

/// Import a book from a content:// link, as Android's file picker hands out (only the system
/// can open those; the fs plugin does it from here). `name` is the file's name as Android gives
/// it; without one it comes from the link. The format comes from the name if it has a known
/// extension, otherwise from the content itself.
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

/// A book's title and lower-case extension from its file name, or from a content:// link, which ends in the name or
/// in an id like primary%3ADownload%2Fbook.epub or document/1234. An id says nothing: that is "Untitled".
fn name_parts(name: &str) -> (String, String) {
    let name = percent_decode(name);
    let name = name.rsplit(['/', '\\', ':']).next().unwrap_or("").trim();
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !ext.contains(' ') => (stem.trim(), ext.to_lowercase()),
        _ => (name, String::new()),
    };
    let title = if stem.is_empty() || stem.chars().all(|c| c.is_ascii_digit()) { UNTITLED.to_string() } else { stem.to_string() };
    (title, ext)
}

/// The title of a book whose name nothing told.
const UNTITLED: &str = "Untitled";

/// Undo percent-encoding (`%20` and so on) in a header value.
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Work out a book's format from its first bytes, for files that arrive without a usable name.
pub(crate) fn sniff_format(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"%PDF") {
        return Some("pdf");
    }
    if bytes.starts_with(b"PK\x03\x04") {
        // Office files are zips too; the names of their parts are listed at the end.
        let tail = &bytes[bytes.len().saturating_sub(256 * 1024)..];
        for (part, format) in [("word/document.xml", "docx"), ("ppt/presentation.xml", "pptx"), ("xl/workbook.xml", "xlsx")] {
            if tail.windows(part.len()).any(|w| w == part.as_bytes()) {
                return Some(format);
            }
        }
        // An EPUB is a zip whose first entry is "mimetype", holding this text; other zips are comics.
        let head = &bytes[..bytes.len().min(120)];
        return Some(if head.windows(20).any(|w| w == b"application/epub+zip") { "epub" } else { "cbz" });
    }
    if bytes.len() > 68 && matches!(&bytes[60..68], b"BOOKMOBI" | b"TEXtREAd") {
        return Some("mobi");
    }
    let head = &bytes[..bytes.len().min(4096)];
    if String::from_utf8_lossy(&head[..head.len().min(512)]).contains("<FictionBook") {
        return Some("fb2");
    }
    // Anything else readable as text (no NUL bytes) is shown as plain text.
    (!head.is_empty() && !head.contains(&0)).then_some("txt")
}

impl Library {
    /// Store the bytes as a new book (or find the existing one with the same content).
    pub(crate) fn add_book(&self, bytes: &[u8], format: &str, title: &str) -> Result<ImportResult, String> {
        let id = hex(&Sha256::digest(bytes))[..32].to_string();

        {
            let db = self.db.lock().map_err(err)?;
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

        fs::write(self.book_file(&id, format), bytes).map_err(err)?;
        let db = self.db.lock().map_err(err)?;
        db.execute(
            "INSERT INTO books (id, title, format, added_at) VALUES (?1, ?2, ?3, ?4)",
            params![id, title, format, now()],
        )
        .map_err(err)?;
        // Imported again after being removed: it is wanted after all.
        db.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'book'", [&id]).map_err(err)?;
        db.execute("DELETE FROM excluded WHERE book_id = ?1", [&id]).map_err(err)?;
        let book = self.get(&db, &id).map_err(err)?.ok_or("Import failed")?;
        Ok(ImportResult { book, is_new: true })
    }
}

#[tauri::command]
pub async fn list_books(lib: State<'_, Library>) -> Result<Vec<Book>, String> {
    let db = lib.db.lock().map_err(err)?;
    let mut stmt = db
        .prepare("SELECT * FROM books ORDER BY COALESCE(last_read_at, added_at) DESC")
        .map_err(err)?;
    let mut books = stmt
        .query_map([], |r| lib.row_to_book(r))
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    organise(&db, &mut books).map_err(err)?;
    Ok(books)
}

/// The book file's bytes, sent as a raw binary response.
#[tauri::command]
pub async fn read_library_book(lib: State<'_, Library>, id: String) -> Result<Response, String> {
    let format = lib.format_of(&id)?;
    fs::read(lib.book_file(&id, &format))
        .map(Response::new)
        .map_err(|e| format!("Could not read book file: {e}"))
}

/// The title and author read from the book's file when it was added. Not an edit: a later edit, or one from another
/// device, is kept.
#[tauri::command]
pub async fn set_book_meta(
    lib: State<'_, Library>,
    id: String,
    title: String,
    author: String,
) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "UPDATE books SET title = ?2, author = ?3 WHERE id = ?1 AND meta_at = 0",
        params![id, title, author],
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
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "UPDATE books SET title = ?2, author = ?3, details = ?4, meta_at = ?5 WHERE id = ?1",
        params![id, title, author.trim(), details.to_json(), now()],
    )
    .map_err(err)?;
    Ok(())
}

/// Store a cover image. Raw body = image bytes; headers carry the book id
/// and the image MIME type.
/// A title as a file name: without the characters file systems refuse, and short enough for them.
fn safe_file_name(title: &str) -> String {
    let clean: String = title.chars().map(|c| if c.is_control() || r#"/\:*?"<>|"#.contains(c) { ' ' } else { c }).collect();
    let short: String = clean.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
    let name = short.trim_matches(|c| c == '.' || c == ' ');
    if name.is_empty() { "book".into() } else { name.into() }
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

/// The bytes of a binary request. Android's webview cannot send them raw: there they arrive as a JSON list of numbers.
pub(crate) fn body_bytes(body: &InvokeBody) -> Result<Cow<'_, [u8]>, String> {
    match body {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes)),
        InvokeBody::Json(list) => Vec::<u8>::deserialize(list).map(Cow::Owned).map_err(|_| "Expected image bytes".into()),
    }
}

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
        let db = self.db.lock().map_err(err)?;
        db.execute("UPDATE books SET cover_at = ?2 WHERE id = ?1", params![id, at]).map_err(err)?;
        Ok(path)
    }

    fn keep_cover(&self, name: String, id: &str, bytes: &[u8]) -> Result<String, String> {
        let path = self.root.join("covers").join(&name);
        fs::write(&path, bytes).map_err(err)?;
        let db = self.db.lock().map_err(err)?;
        let old: Option<String> = db.query_row("SELECT cover FROM books WHERE id = ?1", [id], |r| r.get(0)).optional().map_err(err)?.flatten();
        db.execute("UPDATE books SET cover = ?2 WHERE id = ?1", params![id, name])
            .map_err(err)?;
        if let Some(old) = old.filter(|o| *o != name) {
            let _ = fs::remove_file(self.root.join("covers").join(old));
        }
        Ok(path.to_string_lossy().into_owned())
    }

    pub fn remove_cover(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(err)?;
        let old: Option<String> = db.query_row("SELECT cover FROM books WHERE id = ?1", [id], |r| r.get(0)).optional().map_err(err)?.flatten();
        db.execute("UPDATE books SET cover = NULL, cover_at = ?2 WHERE id = ?1", params![id, now()]).map_err(err)?;
        if let Some(old) = old {
            let _ = fs::remove_file(self.root.join("covers").join(old));
        }
        Ok(())
    }
}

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
    } else {
        lib.set_cover(&id, ext, &bytes)
    }
}

/// Save an edited book file (BookEditor). Raw body = the file's bytes; header `x-book-id`. Returns when it was saved.
#[tauri::command]
pub async fn replace_book_file(lib: State<'_, Library>, request: Request<'_>) -> Result<i64, String> {
    let bytes = body_bytes(request.body())?;
    let id = request.headers().get("x-book-id").and_then(|v| v.to_str().ok()).ok_or("Missing x-book-id header")?;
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

/// Take a book's cover away (the library then draws one from its title).
#[tauri::command]
pub async fn remove_cover(lib: State<'_, Library>, id: String) -> Result<(), String> {
    lib.remove_cover(&id)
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
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "UPDATE books SET location = ?2, progress = ?3, page = ?4, total_pages = ?5,
         last_read_at = ?6 WHERE id = ?1",
        params![id, location, progress.clamp(0.0, 1.0), page, total_pages, now()],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn list_highlights(lib: State<'_, Library>, book_id: String) -> Result<Vec<Highlight>, String> {
    let db = lib.db.lock().map_err(err)?;
    let mut stmt = db
        .prepare(
            "SELECT cfi, section, color, style, text, progress, created_at, note FROM highlights
             WHERE book_id = ?1 ORDER BY created_at",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([&book_id], |r| {
            Ok(Highlight {
                cfi: r.get(0)?,
                section: r.get(1)?,
                color: r.get(2)?,
                style: r.get(3)?,
                text: r.get(4)?,
                progress: r.get(5)?,
                created_at: r.get(6)?,
                note: r.get(7)?,
            })
        })
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    Ok(rows)
}

/// The highlights of every book, newest first.
#[tauri::command]
pub async fn list_all_highlights(lib: State<'_, Library>) -> Result<Vec<NoteEntry>, String> {
    let db = lib.db.lock().map_err(err)?;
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
                highlight: Highlight {
                    cfi: r.get(1)?,
                    section: r.get(2)?,
                    color: r.get(3)?,
                    style: r.get(4)?,
                    text: r.get(5)?,
                    progress: r.get(6)?,
                    created_at: r.get(7)?,
                    note: r.get(8)?,
                },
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
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "INSERT INTO highlights (book_id, cfi, section, color, style, text, progress, created_at, updated_at, note)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9)
         ON CONFLICT(book_id, cfi) DO UPDATE SET
             color = excluded.color, style = excluded.style, updated_at = excluded.updated_at,
             note = COALESCE(excluded.note, note)",
        params![book_id, cfi, section, color, style, text, progress.map(|p| p.clamp(0.0, 1.0)), now(), note],
    )
    .map_err(err)?;
    db.execute(
        "DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'highlight' AND cfi = ?2",
        params![book_id, cfi],
    )
    .map_err(err)?;
    Ok(())
}

/// Record where in the book a highlight is (for highlights saved before this was tracked).
#[tauri::command]
pub async fn set_highlight_progress(
    lib: State<'_, Library>,
    book_id: String,
    cfi: String,
    progress: f64,
) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "UPDATE highlights SET progress = ?3 WHERE book_id = ?1 AND cfi = ?2",
        params![book_id, cfi, progress.clamp(0.0, 1.0)],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn delete_highlight(lib: State<'_, Library>, book_id: String, cfi: String) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "DELETE FROM highlights WHERE book_id = ?1 AND cfi = ?2",
        params![book_id, cfi],
    )
    .map_err(err)?;
    db.execute(
        "INSERT OR REPLACE INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'highlight', ?2, ?3)",
        params![book_id, cfi, now()],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn list_bookmarks(lib: State<'_, Library>, book_id: String) -> Result<Vec<Bookmark>, String> {
    let db = lib.db.lock().map_err(err)?;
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
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "INSERT OR REPLACE INTO bookmarks (book_id, cfi, name, section, label, excerpt, progress, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
        params![book_id, cfi, name, section, label, excerpt, progress.clamp(0.0, 1.0), now()],
    )
    .map_err(err)?;
    db.execute(
        "DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'bookmark' AND cfi = ?2",
        params![book_id, cfi],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn rename_bookmark(
    lib: State<'_, Library>,
    book_id: String,
    cfi: String,
    name: String,
) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "UPDATE bookmarks SET name = ?3, updated_at = ?4 WHERE book_id = ?1 AND cfi = ?2",
        params![book_id, cfi, name, now()],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn delete_bookmark(lib: State<'_, Library>, book_id: String, cfi: String) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    db.execute(
        "DELETE FROM bookmarks WHERE book_id = ?1 AND cfi = ?2",
        params![book_id, cfi],
    )
    .map_err(err)?;
    db.execute(
        "INSERT OR REPLACE INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'bookmark', ?2, ?3)",
        params![book_id, cfi, now()],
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
    /// Another device removed it and syncing follows: no trace is left, so the
    /// book can come back here if it is added again.
    Follow,
}

/// Keep a book in sync (or stop: it then stays on this device only). Nothing in the
/// store or on other devices is touched either way.
#[tauri::command]
pub async fn set_book_sync(lib: State<'_, Library>, id: String, enabled: bool) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    if enabled {
        // It counts as added now, so a removal made elsewhere meanwhile doesn't take it away.
        db.execute(
            "UPDATE books SET sync_enabled = 1, synced_at = NULL, sync_since = ?2 WHERE id = ?1",
            params![id, now()],
        )
    } else {
        db.execute("UPDATE books SET sync_enabled = 0 WHERE id = ?1", [&id])
    }
    .map_err(err)?;
    Ok(())
}

impl Library {
    /// Delete a book with its files and notes; `why` says what syncing should make of it.
    pub(crate) fn remove(&self, id: &str, why: Removal) -> Result<(), String> {
        let format = self.format_of(id)?;
        let cover: Option<String> = {
            let db = self.db.lock().map_err(err)?;
            let cover = db
                .query_row("SELECT cover FROM books WHERE id = ?1", [id], |r| r.get(0))
                .optional()
                .map_err(err)?
                .flatten();
            db.execute("DELETE FROM highlights WHERE book_id = ?1", [id]).map_err(err)?;
            db.execute("DELETE FROM bookmarks WHERE book_id = ?1", [id]).map_err(err)?;
            db.execute("DELETE FROM characters WHERE book_id = ?1", [id]).map_err(err)?;
            db.execute("DELETE FROM book_tags WHERE book_id = ?1", [id]).map_err(err)?;
            db.execute("DELETE FROM tombstones WHERE book_id = ?1", [id]).map_err(err)?;
            db.execute("DELETE FROM books WHERE id = ?1", [id]).map_err(err)?;
            match why {
                Removal::Everywhere => db.execute(
                    "INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'book', '', ?2)",
                    params![id, now()],
                ),
                Removal::ThisDevice => db.execute("INSERT OR IGNORE INTO excluded (book_id) VALUES (?1)", [id]),
                Removal::Follow => Ok(0),
            }
            .map_err(err)?;
            cover
        };
        // Files are best-effort: the catalogue row is what matters.
        let _ = fs::remove_file(self.book_file(id, &format));
        let _ = fs::remove_file(self.original_file(id, &format));
        if let Some(c) = cover {
            let _ = fs::remove_file(self.root.join("covers").join(c));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_are_recognised_from_content() {
        assert_eq!(sniff_format(b"%PDF-1.7 ..."), Some("pdf"));
        let mut epub = b"PK\x03\x04".to_vec();
        epub.extend_from_slice(&[0; 26]);
        epub.extend_from_slice(b"mimetypeapplication/epub+zip");
        assert_eq!(sniff_format(&epub), Some("epub"));
        assert_eq!(sniff_format(b"PK\x03\x04 and a page.jpg"), Some("cbz"));
        assert_eq!(sniff_format(b"PK\x03\x04 .. word/document.xml"), Some("docx"));
        assert_eq!(sniff_format(b"PK\x03\x04 .. ppt/presentation.xml"), Some("pptx"));
        assert_eq!(sniff_format(b"PK\x03\x04 .. xl/workbook.xml"), Some("xlsx"));
        let mut mobi = vec![0u8; 60];
        mobi.extend_from_slice(b"BOOKMOBI");
        mobi.extend_from_slice(&[0; 20]);
        assert_eq!(sniff_format(&mobi), Some("mobi"));
        assert_eq!(sniff_format(b"<?xml version=\"1.0\"?><FictionBook>"), Some("fb2"));
        assert_eq!(sniff_format(b"Just some words."), Some("txt"));
        assert_eq!(sniff_format(&[0, 1, 2, 0, 9]), None);
        assert_eq!(sniff_format(b""), None);
    }

    #[test]
    fn names_come_from_the_file_name_or_the_link() {
        let parts = |s: &str| {
            let (t, e) = name_parts(s);
            (t, e)
        };
        assert_eq!(parts("Dune.pdf"), ("Dune".into(), "pdf".into()));
        assert_eq!(parts("My Book (draft).EPUB"), ("My Book (draft)".into(), "epub".into()));
        assert_eq!(parts("content://com.android.providers.downloads.documents/document/1234"), ("Untitled".into(), "".into()));
        assert_eq!(
            parts("content://com.android.externalstorage.documents/document/primary%3ADownload%2FSolaris.pdf"),
            ("Solaris".into(), "pdf".into())
        );
        assert_eq!(parts("Notes. Chapter one"), ("Notes. Chapter one".into(), "".into()));
    }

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
    fn binary_requests_are_read_raw_or_as_android_sends_them() {
        let raw = InvokeBody::Raw(vec![255, 216, 0]);
        assert_eq!(body_bytes(&raw).unwrap().as_ref(), [255, 216, 0]);
        let list = InvokeBody::Json(serde_json::json!([255, 216, 0]));
        assert_eq!(body_bytes(&list).unwrap().as_ref(), [255, 216, 0]);
        assert!(body_bytes(&InvokeBody::Json(serde_json::json!({ "no": 1 }))).is_err());
        assert!(body_bytes(&InvokeBody::Json(serde_json::json!([256]))).is_err());
    }

    #[test]
    fn percent_encoded_names_are_decoded() {
        assert_eq!(percent_decode("My%20Book%20%28draft%29.epub"), "My Book (draft).epub");
        assert_eq!(percent_decode("%D0%9A%D0%BD%D0%B8%D0%B3%D0%B0.txt"), "Книга.txt");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("a%zzb"), "a%zzb");
    }
}
