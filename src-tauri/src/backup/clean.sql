-- Run on a copy of the library, to make it a backup (mod.rs; the web version's store/backup.ts runs it too).
-- `settings`: what the page keeps, by its key, for the page to fill in and take back (src/lib/settings/backup.ts).
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

-- Sign-ins and passwords (on a phone they are in here), and which places this device syncs with.
DELETE FROM meta;
-- What was deleted, and what is only about this device.
DELETE FROM excluded;
DELETE FROM tombstones;
DELETE FROM book_tags WHERE removed = 1;
DELETE FROM catalogs WHERE removed = 1;
DELETE FROM reading_sessions WHERE deleted = 1;
DELETE FROM plugin_items WHERE value IS NULL;
UPDATE books SET synced_at = NULL, sync_since = NULL, file_stored_at = 0;

-- Which plugins were here, for the app to offer them again. Not what they were allowed, nor all their settings: a
-- plugin's own passwords are among those. The ones that may leave the device are in plugin_items.
DELETE FROM plugin_devices;
INSERT INTO plugin_devices (plugin, device, origin, installed, updated_at)
SELECT id, 'backup', origin, 1, added_at FROM plugins WHERE origin IS NOT NULL;
UPDATE plugins SET granted = '[]', settings = '{}', stuck = 0;
