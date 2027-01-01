use rusqlite::Connection;
use std::path::Path;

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
-- Plugins on this device (see plugins/). `granted`: the permissions the reader agreed to, as JSON; `settings` and
-- `data`: what they chose for it and what it keeps, as JSON; `dev_path`: loaded from its author's folder, not installed.
CREATE TABLE IF NOT EXISTS plugins (
    id        TEXT PRIMARY KEY,
    enabled   INTEGER NOT NULL DEFAULT 1,
    granted   TEXT NOT NULL DEFAULT '[]',
    settings  TEXT NOT NULL DEFAULT '{}',
    data      TEXT NOT NULL DEFAULT 'null',
    folder    TEXT,
    dev_path  TEXT,
    added_at  INTEGER NOT NULL
);
-- What plugins keep item by item (`kind` 'data') and the settings chosen for them ('setting'), as JSON; no `value` once
-- removed. Unlike the columns above these are synced, so a plugin that is only on another device may have some too.
CREATE TABLE IF NOT EXISTS plugin_items (
    plugin     TEXT NOT NULL,
    kind       TEXT NOT NULL,
    key        TEXT NOT NULL,
    value      TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (plugin, kind, key)
);
-- Which of the reader's devices have which plugin.
CREATE TABLE IF NOT EXISTS plugin_devices (
    plugin     TEXT NOT NULL,
    device     TEXT NOT NULL,
    origin     TEXT,
    installed  INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (plugin, device)
);
-- Reading statistics, a row for each sitting (stats.rs). `private`: of a book that was removed and did not sync, so this
-- does not either. Deleted ones stay, marked and emptied, for syncing.
CREATE TABLE IF NOT EXISTS reading_sessions (
    id         TEXT PRIMARY KEY,
    book_id    TEXT NOT NULL,
    title      TEXT NOT NULL DEFAULT '',
    author     TEXT NOT NULL DEFAULT '',
    mode       TEXT NOT NULL DEFAULT 'read',
    started_at INTEGER NOT NULL,
    ended_at   INTEGER NOT NULL,
    seconds    INTEGER NOT NULL,
    words      INTEGER NOT NULL DEFAULT 0,
    pages      INTEGER NOT NULL DEFAULT 0,
    from_at    REAL NOT NULL DEFAULT 0,
    to_at      REAL NOT NULL DEFAULT 0,
    utc_offset INTEGER NOT NULL DEFAULT 0,
    private    INTEGER NOT NULL DEFAULT 0,
    deleted    INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);
";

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

pub(crate) fn open_db(path: &Path) -> Result<Connection, Box<dyn std::error::Error>> {
    let db = Connection::open(path)?;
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
    // The reader's own file that the book is read from, if it was imported without copying it (null: it was copied).
    add_column(&db, "books", "linked", "TEXT");
    // When the reader last chose the cover (0: never), so the latest choice reaches their other devices.
    add_column(&db, "books", "cover_at", "INTEGER NOT NULL DEFAULT 0");
    // The app was closed while it waited for this plugin (plugins/mod.rs, `plugin_busy`).
    add_column(&db, "plugins", "stuck", "INTEGER NOT NULL DEFAULT 0");
    // The GitHub repository a plugin was downloaded from.
    add_column(&db, "plugins", "origin", "TEXT");
    // The address of the reader's own server for a plugin (`server:own`).
    add_column(&db, "plugins", "server", "TEXT");
    // Custom library order for books and folders (null: never ordered), and when it last changed (0: never).
    add_column(&db, "books", "sort_order", "REAL");
    add_column(&db, "books", "sort_at", "INTEGER NOT NULL DEFAULT 0");
    add_column(&db, "folders", "sort_order", "REAL");
    add_column(&db, "folders", "sort_at", "INTEGER NOT NULL DEFAULT 0");
    Ok(db)
}
