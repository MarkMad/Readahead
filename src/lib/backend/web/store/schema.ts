// The library's tables: the same as the desktop app's (src-tauri/src/library.rs), with every column it has added over
// time already in place. Keeping them the same lets the sync code work on either.

export const SCHEMA_VERSION = 6

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS books (
    id             TEXT PRIMARY KEY,
    title          TEXT NOT NULL,
    author         TEXT NOT NULL DEFAULT '',
    format         TEXT NOT NULL,
    cover          TEXT,
    added_at       INTEGER NOT NULL,
    last_read_at   INTEGER,
    location       TEXT,
    progress       REAL NOT NULL DEFAULT 0,
    page           INTEGER,
    total_pages    INTEGER,
    sync_enabled   INTEGER NOT NULL DEFAULT 1,
    synced_at      INTEGER,
    sync_since     INTEGER,
    folder_id      TEXT,
    folder_at      INTEGER NOT NULL DEFAULT 0,
    read           INTEGER,
    read_at        INTEGER NOT NULL DEFAULT 0,
    details        TEXT,
    meta_at        INTEGER NOT NULL DEFAULT 0,
    file_at        INTEGER NOT NULL DEFAULT 0,
    file_stored_at INTEGER NOT NULL DEFAULT 0,
    cover_at       INTEGER NOT NULL DEFAULT 0,
    sort_order     REAL,
    sort_at        INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS highlights (
    book_id    TEXT NOT NULL,
    cfi        TEXT NOT NULL,
    section    INTEGER NOT NULL,
    color      TEXT NOT NULL,
    style      TEXT NOT NULL,
    text       TEXT NOT NULL DEFAULT '',
    progress   REAL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT 0,
    note       TEXT,
    PRIMARY KEY (book_id, cfi)
);
CREATE TABLE IF NOT EXISTS bookmarks (
    book_id    TEXT NOT NULL,
    cfi        TEXT NOT NULL,
    name       TEXT NOT NULL DEFAULT '',
    section    INTEGER NOT NULL,
    label      TEXT NOT NULL DEFAULT '',
    excerpt    TEXT NOT NULL DEFAULT '',
    progress   REAL NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (book_id, cfi)
);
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
CREATE TABLE IF NOT EXISTS tombstones (
    book_id    TEXT NOT NULL,
    kind       TEXT NOT NULL,
    cfi        TEXT NOT NULL,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (book_id, kind, cfi)
);
CREATE TABLE IF NOT EXISTS excluded (
    book_id TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS folders (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    parent_id  TEXT,
    deleted    INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    sort_order REAL,
    sort_at    INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS catalogs (
    url        TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    removed    INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS book_tags (
    book_id    TEXT NOT NULL,
    key        TEXT NOT NULL,
    name       TEXT NOT NULL,
    removed    INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (book_id, key)
);
CREATE TABLE IF NOT EXISTS plugins (
    id        TEXT PRIMARY KEY,
    enabled   INTEGER NOT NULL DEFAULT 1,
    granted   TEXT NOT NULL DEFAULT '[]',
    settings  TEXT NOT NULL DEFAULT '{}',
    data      TEXT NOT NULL DEFAULT 'null',
    added_at  INTEGER NOT NULL,
    stuck     INTEGER NOT NULL DEFAULT 0,
    origin    TEXT
);
CREATE TABLE IF NOT EXISTS plugin_items (
    plugin     TEXT NOT NULL,
    kind       TEXT NOT NULL,
    key        TEXT NOT NULL,
    value      TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (plugin, kind, key)
);
CREATE TABLE IF NOT EXISTS plugin_devices (
    plugin     TEXT NOT NULL,
    device     TEXT NOT NULL,
    origin     TEXT,
    installed  INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (plugin, device)
);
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
-- The desktop app has these in a folder.
CREATE TABLE IF NOT EXISTS plugin_files (
    plugin  TEXT NOT NULL,
    path    TEXT NOT NULL,
    content BLOB NOT NULL,
    PRIMARY KEY (plugin, path)
);
`

function addColumn(db: { exec(sql: string): void; one<T>(sql: string): T | undefined }, table: string, column: string, definition: string) {
  if (!db.one(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = '${column}'`)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

/** Create the tables, or bring an older set up to date: 2 added the plugins' tables, 3 where a plugin is from, 4
 * what plugins sync, 5 the reading statistics (new tables, which the schema makes), 6 custom sort order on books and folders. */
export function migrate(db: { exec(sql: string): void; one<T>(sql: string): T | undefined }) {
  const have = db.one<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0
  if (have >= SCHEMA_VERSION) return
  db.exec(SCHEMA)
  if (have === 2) {
    db.exec('ALTER TABLE plugins ADD COLUMN origin TEXT')
    // The dictionary came with the app for a while, and everyone had a row for it. It stays where it has saved words.
    db.exec("DELETE FROM plugins WHERE id = 'Dictionary' AND data = 'null'")
  }
  if (have > 0 && have < 6) {
    addColumn(db, 'books', 'sort_order', 'REAL')
    addColumn(db, 'books', 'sort_at', 'INTEGER NOT NULL DEFAULT 0')
    addColumn(db, 'folders', 'sort_order', 'REAL')
    addColumn(db, 'folders', 'sort_at', 'INTEGER NOT NULL DEFAULT 0')
  }
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
}
