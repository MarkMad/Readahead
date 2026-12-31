-- Puts a backup, attached as `src`, together with the library, `main` (mod.rs; the web version's store/backup.ts runs it
-- too). Nothing here is deleted. Where both have something the newer one stays, and what was deleted here since the
-- backup was made comes back, as newer than its deletion: or the next sync would delete it again.
--
-- By now `src.books` has only books that are here or whose files are; its `file_at` is 0 and its `cover` null unless the
-- file or the cover was taken from the backup.

CREATE TEMP TABLE fresh AS SELECT id FROM src.books WHERE id NOT IN (SELECT id FROM main.books);

INSERT INTO main.folders (id, name, parent_id, deleted, updated_at, sort_order, sort_at)
SELECT id, name, parent_id, deleted, updated_at, sort_order, sort_at FROM src.folders WHERE true
ON CONFLICT (id) DO UPDATE SET
    name = CASE WHEN excluded.updated_at > folders.updated_at THEN excluded.name ELSE folders.name END,
    parent_id = CASE WHEN excluded.updated_at > folders.updated_at THEN excluded.parent_id ELSE folders.parent_id END,
    deleted = CASE WHEN excluded.updated_at > folders.updated_at THEN excluded.deleted ELSE folders.deleted END,
    updated_at = MAX(excluded.updated_at, folders.updated_at),
    sort_order = CASE WHEN excluded.sort_at > folders.sort_at THEN excluded.sort_order ELSE folders.sort_order END,
    sort_at = MAX(excluded.sort_at, folders.sort_at);

INSERT INTO main.catalogs (url, name, removed, updated_at)
SELECT url, name, removed, updated_at FROM src.catalogs WHERE true
ON CONFLICT (url) DO UPDATE SET name = excluded.name, removed = excluded.removed, updated_at = excluded.updated_at
WHERE excluded.updated_at > catalogs.updated_at;

-- A book that was not here counts as added now where syncing is concerned (Library::start_sync), and is synced as any
-- new book is, unless it was not before.
INSERT INTO main.books (id, title, author, format, cover, added_at, last_read_at, location, progress, page, total_pages,
    sync_enabled, sync_since, folder_id, folder_at, read, read_at, details, meta_at, file_at, cover_at, sort_order, sort_at)
SELECT id, title, author, format, cover, added_at, last_read_at, location, progress, page, total_pages,
    sync_enabled <> 0 AND COALESCE((SELECT value FROM main.meta WHERE key = 'sync.new'), '1') <> '0',
    MAX(CAST(strftime('%s', 'now') AS INTEGER) * 1000,
        COALESCE((SELECT MAX(deleted_at) + 1 FROM main.tombstones t WHERE t.book_id = b.id AND t.kind IN ('book', 'left')), 0)),
    folder_id, folder_at, read, read_at, details, meta_at, file_at, cover_at, sort_order, sort_at
FROM src.books b WHERE id IN (SELECT id FROM fresh);
DELETE FROM main.tombstones WHERE kind IN ('book', 'left') AND book_id IN (SELECT id FROM fresh);
DELETE FROM main.excluded WHERE book_id IN (SELECT id FROM fresh);

UPDATE main.books SET folder_id = s.folder_id, folder_at = s.folder_at
FROM src.books s WHERE s.id = books.id AND s.folder_at > books.folder_at;
UPDATE main.books SET read = s.read, read_at = s.read_at
FROM src.books s WHERE s.id = books.id AND s.read_at > books.read_at;
UPDATE main.books SET sort_order = s.sort_order, sort_at = s.sort_at
FROM src.books s WHERE s.id = books.id AND s.sort_at > books.sort_at;
UPDATE main.books SET title = s.title, author = s.author, details = s.details, meta_at = s.meta_at
FROM src.books s WHERE s.id = books.id AND s.meta_at > books.meta_at;
UPDATE main.books SET location = s.location, progress = s.progress, page = s.page, total_pages = s.total_pages, last_read_at = s.last_read_at
FROM src.books s WHERE s.id = books.id AND s.last_read_at > COALESCE(books.last_read_at, 0);
UPDATE main.books SET file_at = s.file_at
FROM src.books s WHERE s.id = books.id AND s.file_at > books.file_at;
UPDATE main.books SET cover = s.cover, cover_at = MAX(s.cover_at, books.cover_at)
FROM src.books s WHERE s.id = books.id AND s.cover IS NOT NULL;

INSERT INTO main.book_tags (book_id, key, name, removed, updated_at)
SELECT book_id, key, name, removed, updated_at FROM src.book_tags WHERE book_id IN (SELECT id FROM main.books)
ON CONFLICT (book_id, key) DO UPDATE SET name = excluded.name, removed = excluded.removed, updated_at = excluded.updated_at
WHERE excluded.updated_at > book_tags.updated_at;

INSERT INTO main.highlights (book_id, cfi, section, color, style, text, progress, created_at, updated_at, note)
SELECT book_id, cfi, section, color, style, text, progress, created_at,
    MAX(updated_at, created_at, COALESCE((SELECT deleted_at + 1 FROM main.tombstones t WHERE t.book_id = h.book_id AND t.kind = 'highlight' AND t.cfi = h.cfi), 0)),
    note
FROM src.highlights h WHERE book_id IN (SELECT id FROM main.books)
ON CONFLICT (book_id, cfi) DO UPDATE SET section = excluded.section, color = excluded.color, style = excluded.style, text = excluded.text,
    progress = excluded.progress, created_at = excluded.created_at, updated_at = excluded.updated_at, note = excluded.note
WHERE excluded.updated_at > MAX(highlights.updated_at, highlights.created_at);

INSERT INTO main.bookmarks (book_id, cfi, name, section, label, excerpt, progress, created_at, updated_at)
SELECT book_id, cfi, name, section, label, excerpt, progress, created_at,
    MAX(updated_at, created_at, COALESCE((SELECT deleted_at + 1 FROM main.tombstones t WHERE t.book_id = m.book_id AND t.kind = 'bookmark' AND t.cfi = m.cfi), 0))
FROM src.bookmarks m WHERE book_id IN (SELECT id FROM main.books)
ON CONFLICT (book_id, cfi) DO UPDATE SET name = excluded.name, section = excluded.section, label = excluded.label, excerpt = excluded.excerpt,
    progress = excluded.progress, created_at = excluded.created_at, updated_at = excluded.updated_at
WHERE excluded.updated_at > MAX(bookmarks.updated_at, bookmarks.created_at);

INSERT INTO main.characters (book_id, id, name, aliases, about, quotes, cfi, progress, created_at, updated_at)
SELECT book_id, id, name, aliases, about, quotes, cfi, progress, created_at,
    MAX(updated_at, created_at, COALESCE((SELECT deleted_at + 1 FROM main.tombstones t WHERE t.book_id = c.book_id AND t.kind = 'character' AND t.cfi = c.id), 0))
FROM src.characters c WHERE book_id IN (SELECT id FROM main.books)
ON CONFLICT (book_id, id) DO UPDATE SET name = excluded.name, aliases = excluded.aliases, about = excluded.about, quotes = excluded.quotes,
    cfi = excluded.cfi, progress = excluded.progress, created_at = excluded.created_at, updated_at = excluded.updated_at
WHERE excluded.updated_at > MAX(characters.updated_at, characters.created_at);

DELETE FROM main.tombstones WHERE
    (kind = 'highlight' AND EXISTS (SELECT 1 FROM main.highlights h WHERE h.book_id = tombstones.book_id AND h.cfi = tombstones.cfi))
    OR (kind = 'bookmark' AND EXISTS (SELECT 1 FROM main.bookmarks m WHERE m.book_id = tombstones.book_id AND m.cfi = tombstones.cfi))
    OR (kind = 'character' AND EXISTS (SELECT 1 FROM main.characters c WHERE c.book_id = tombstones.book_id AND c.id = tombstones.cfi));

INSERT INTO main.reading_sessions (id, book_id, title, author, mode, started_at, ended_at, seconds, words, pages, from_at, to_at, utc_offset, private, deleted, updated_at)
SELECT id, book_id, title, author, mode, started_at, ended_at, seconds, words, pages, from_at, to_at, utc_offset, private, 0, updated_at
FROM src.reading_sessions WHERE deleted = 0
ON CONFLICT (id) DO UPDATE SET book_id = excluded.book_id, title = excluded.title, author = excluded.author, mode = excluded.mode,
    started_at = excluded.started_at, ended_at = excluded.ended_at, seconds = excluded.seconds, words = excluded.words, pages = excluded.pages,
    from_at = excluded.from_at, to_at = excluded.to_at, utc_offset = excluded.utc_offset, private = excluded.private, deleted = 0,
    updated_at = MAX(excluded.updated_at, reading_sessions.updated_at + 1)
WHERE reading_sessions.deleted = 1 OR excluded.updated_at > reading_sessions.updated_at;

INSERT INTO main.plugin_items (plugin, kind, key, value, updated_at)
SELECT plugin, kind, key, value, updated_at FROM src.plugin_items WHERE value IS NOT NULL
ON CONFLICT (plugin, kind, key) DO UPDATE SET value = excluded.value, updated_at = MAX(excluded.updated_at, plugin_items.updated_at + 1)
WHERE plugin_items.value IS NULL OR excluded.updated_at > plugin_items.updated_at;

-- As if another device had them: the app offers the ones that are not here (plugins_elsewhere).
INSERT INTO main.plugin_devices (plugin, device, origin, installed, updated_at)
SELECT plugin, 'backup', MAX(origin), 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM src.plugin_devices WHERE installed = 1 AND origin IS NOT NULL GROUP BY plugin
ON CONFLICT (plugin, device) DO UPDATE SET origin = excluded.origin, installed = 1, updated_at = excluded.updated_at;

-- What a plugin keeps in one piece waits for it to be here (take_settings).
INSERT INTO main.meta (key, value)
SELECT 'backup.plugin.' || id, data FROM src.plugins WHERE data <> 'null'
ON CONFLICT (key) DO UPDATE SET value = excluded.value;

DROP TABLE fresh;
