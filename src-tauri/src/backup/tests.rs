use super::*;

struct Device {
    lib: Library,
    root: PathBuf,
}
impl Drop for Device {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}
impl Device {
    fn new(name: &str) -> Self {
        let root = std::env::temp_dir().join(format!("readahead-backup-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        Self { lib: Library::open(root.clone()).unwrap(), root }
    }
    fn work(&self) -> PathBuf {
        let dir = self.root.join("work");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }
    fn run(&self, sql: &str) {
        self.lib.db().unwrap().execute_batch(sql).unwrap();
    }
    fn get(&self, sql: &str) -> String {
        self.lib.db().unwrap().query_row(sql, [], |r| r.get::<_, rusqlite::types::Value>(0)).map(|v| match v {
            rusqlite::types::Value::Integer(n) => n.to_string(),
            rusqlite::types::Value::Text(s) => s,
            other => format!("{other:?}"),
        })
        .unwrap_or_else(|_| "none".into())
    }
    fn add(&self, bytes: &[u8], format: &str, title: &str) -> String {
        self.lib.add_book(bytes, format, title).unwrap();
        self.get(&format!("SELECT id FROM books WHERE title = '{title}'"))
    }
    fn backup(&self, name: &str) -> PathBuf {
        let settings = Settings::from([("backup.version".into(), "1".into()), ("readahead.settings".into(), "{\"theme\":\"sepia\"}".into())]);
        let (work, out) = (self.work(), self.root.join(name));
        self.lib.copy_for_backup(&work.join(DATABASE), &settings).unwrap();
        if name.ends_with("zip") {
            self.lib.write_zip(&work.join(DATABASE), File::create(&out).unwrap()).unwrap();
        } else {
            fs::copy(work.join(DATABASE), &out).unwrap();
        }
        out
    }
    fn take(&self, file: &Path) -> Result<Taken, String> {
        self.lib.take_backup(file, &self.work())
    }
}

/// A device with one of everything.
fn full(name: &str) -> (Device, String) {
    let d = Device::new(name);
    let id = d.add(b"the first text", "txt", "Dune: Part/1");
    d.lib.set_cover(&id, "png", b"a cover").unwrap();
    d.lib.save_version(&id, "Draft", b"a draft").unwrap();
    d.lib.replace_file(&id, b"the edited text").unwrap();
    d.run("UPDATE books SET linked = '/home/SECRET-NAME/Dune.txt'");
    d.run(&format!(
        "INSERT INTO folders (id, name, parent_id, deleted, updated_at, sort_order, sort_at) VALUES ('f1', 'Sand', NULL, 0, 10, 500, 10);
         UPDATE books SET folder_id = 'f1', folder_at = 11, location = 'here', progress = 0.5, last_read_at = 12, author = 'Герберт', sort_order = 1500, sort_at = 12;
         INSERT INTO book_tags VALUES ('{id}', 'desert', 'Desert', 0, 13);
         INSERT INTO highlights (book_id, cfi, section, color, style, text, created_at, updated_at, note) VALUES ('{id}', 'c1', 0, 'red', 'highlight', 'spice', 14, 14, 'a note');
         INSERT INTO bookmarks (book_id, cfi, section, created_at, updated_at) VALUES ('{id}', 'b1', 0, 15, 15);
         INSERT INTO characters VALUES ('{id}', 'p1', 'Paul', '', '', '', NULL, NULL, 16, 16);
         INSERT INTO reading_sessions (id, book_id, started_at, ended_at, seconds, updated_at) VALUES ('s1', '{id}', 1, 2, 60, 17);
         INSERT INTO catalogs VALUES ('https://example.org/opds', 'Books', 0, 18);
         INSERT INTO plugins (id, granted, settings, data, folder, server, origin, added_at) VALUES ('Words', '[\"net\"]', '{{\"key\":\"SECRET-KEY\"}}', '{{\"old\":1}}', '/home/SECRET-NAME', 'http://SECRET-SERVER/', 'someone/store', 1);
         INSERT INTO plugin_items VALUES ('Words', 'data', 'w', '\"word\"', 19), ('Words', 'setting', 'size', '3', 19);
         INSERT INTO meta VALUES ('secret.gdrive-refresh-token', 'SECRET-TOKEN'), ('sync.places', 'SECRET-PLACE');"
    ));
    (d, id)
}

#[test]
fn a_zip_brings_everything_to_an_empty_device() {
    let (from, id) = full("zip-from");
    let zip = from.backup("all.zip");
    let to = Device::new("zip-to");
    let taken = to.take(&zip).unwrap();
    assert_eq!((taken.books, taken.missing), (1, 0));
    assert_eq!(taken.settings["readahead.settings"], "{\"theme\":\"sepia\"}");
    assert_eq!(fs::read(to.lib.book_file(&id, "txt")).unwrap(), b"the edited text");
    assert_eq!(fs::read(to.lib.original_file(&id, "txt")).unwrap(), b"the first text");
    assert_eq!(fs::read(to.root.join("covers").join(to.get("SELECT cover FROM books"))).unwrap(), b"a cover");
    let versions = to.lib.list_versions(&id).unwrap();
    assert_eq!(versions.len(), 1);
    assert_eq!(to.lib.read_version(&id, &versions[0].id).unwrap(), b"a draft");
    for (sql, is) in [
        ("SELECT title || '|' || author || '|' || location || '|' || folder_id FROM books", "Dune: Part/1|Герберт|here|f1"),
        ("SELECT CAST(sort_order AS INTEGER) FROM books", "1500"),
        ("SELECT name FROM folders", "Sand"),
        ("SELECT CAST(sort_order AS INTEGER) FROM folders", "500"),
        ("SELECT name FROM book_tags", "Desert"),
        ("SELECT text || '|' || note FROM highlights", "spice|a note"),
        ("SELECT COUNT(*) FROM bookmarks", "1"),
        ("SELECT name FROM characters", "Paul"),
        ("SELECT seconds FROM reading_sessions", "60"),
        ("SELECT name FROM catalogs", "Books"),
        ("SELECT value FROM plugin_items WHERE kind = 'data'", "\"word\""),
        // Its code does not come along: the app offers it, as it would one that another device has.
        ("SELECT COUNT(*) FROM plugins", "0"),
        ("SELECT origin FROM plugin_devices WHERE plugin = 'Words' AND installed = 1", "someone/store"),
    ] {
        assert_eq!(to.get(sql), is, "{sql}");
    }
    // Added again, it finds what it kept.
    to.run("INSERT INTO plugins (id, added_at) VALUES ('Words', 1)");
    crate::plugins::take_settings(&to.lib.db().unwrap(), "Words").unwrap();
    assert_eq!(to.get("SELECT data || settings FROM plugins"), "{\"old\":1}{\"size\":3}");
    assert_eq!(to.get("SELECT COUNT(*) FROM meta"), "0");
    // And once more changes nothing.
    assert_eq!(to.take(&zip).unwrap().books, 0);
    assert_eq!(to.get("SELECT COUNT(*) FROM highlights"), "1");
}

#[test]
fn passwords_and_folders_stay_on_the_device() {
    let (from, _) = full("secret");
    let bytes = fs::read(from.backup("all.sqlite")).unwrap();
    assert!(!bytes.windows(7).any(|w| w == b"SECRET-"));
    // It was there to be found.
    from.run("PRAGMA wal_checkpoint(TRUNCATE)");
    assert!(fs::read(from.root.join("library.db")).unwrap().windows(7).any(|w| w == b"SECRET-"));
}

#[test]
fn a_database_brings_the_notes_of_books_that_are_here() {
    let (from, id) = full("sql-from");
    from.add(b"another", "txt", "Elsewhere");
    let file = from.backup("all.sqlite");
    let to = Device::new("sql-to");
    to.add(b"the first text", "txt", "Dune");
    let taken = to.take(&file).unwrap();
    assert_eq!((taken.books, taken.missing), (0, 1));
    assert_eq!(to.get("SELECT note FROM highlights"), "a note");
    assert_eq!(to.get("SELECT COUNT(*) FROM books"), "1");
    // The edited file is not in it, so the book is still as it came here.
    assert_eq!(fs::read(to.lib.book_file(&id, "txt")).unwrap(), b"the first text");
    assert_eq!(to.get("SELECT file_at FROM books"), "0");
    assert_eq!(to.get("SELECT cover FROM books"), "Null");
}

#[test]
fn the_newer_one_stays_and_the_deleted_comes_back() {
    let (d, id) = full("again");
    let zip = d.backup("all.zip");
    d.run(&format!(
        "UPDATE highlights SET note = 'later', updated_at = 100;
         UPDATE books SET location = 'further', last_read_at = 100;
         DELETE FROM bookmarks; INSERT INTO tombstones VALUES ('{id}', 'bookmark', 'b1', 200);
         UPDATE reading_sessions SET deleted = 1, seconds = 0, updated_at = 300;"
    ));
    d.lib.replace_file(&id, b"edited later still").unwrap();
    assert_eq!(d.take(&zip).unwrap().books, 0);
    assert_eq!(d.get("SELECT note FROM highlights"), "later");
    assert_eq!(d.get("SELECT location FROM books"), "further");
    // Later than its deletion, or the next sync would delete it again.
    assert_eq!(d.get("SELECT updated_at FROM bookmarks"), "201");
    assert_eq!(d.get("SELECT COUNT(*) FROM tombstones"), "0");
    assert_eq!(d.get("SELECT seconds || '/' || deleted || '/' || updated_at FROM reading_sessions"), "60/0/301");
    assert_eq!(fs::read(d.lib.book_file(&id, "txt")).unwrap(), b"edited later still");

    // The whole book.
    d.lib.remove(&id, crate::library::Removal::Everywhere).unwrap();
    d.run("UPDATE tombstones SET deleted_at = deleted_at + 1000000000");
    let removed = d.get("SELECT deleted_at FROM tombstones");
    assert_eq!(d.take(&zip).unwrap().books, 1);
    assert_eq!(d.get("SELECT COUNT(*) FROM tombstones"), "0");
    assert_eq!(d.get(&format!("SELECT sync_since > {removed} FROM books")), "1");
    assert_eq!(fs::read(d.lib.book_file(&id, "txt")).unwrap(), b"the edited text");
}

#[test]
fn other_files_are_refused_and_change_nothing() {
    let (d, id) = full("bad");
    let good = d.backup("all.sqlite");
    let bad = |name: &str, sql: &str| {
        let path = d.root.join(name);
        fs::copy(&good, &path).unwrap();
        Connection::open(&path).unwrap().execute_batch(sql).unwrap();
        path
    };
    let text = d.root.join("x.zip");
    fs::write(&text, b"this is not a zip at all").unwrap();
    assert_eq!(d.take(&text), Err(NOT_ONE.into()));
    d.run("PRAGMA wal_checkpoint(TRUNCATE)");
    assert_eq!(d.take(&d.root.join("library.db")), Err(NOT_ONE.into()));
    assert_eq!(d.take(&bad("v.sqlite", "CREATE VIEW v AS SELECT 1")), Err(NOT_ONE.into()));
    assert_eq!(d.take(&bad("n.sqlite", "UPDATE settings SET value = '2' WHERE key = 'backup.version'")), Err(NEWER.into()));

    // Names that would lead out of the library's folders.
    let sly = bad("s.sqlite", "UPDATE books SET id = '../../../../../../tmp/evil', cover = '../library.db'");
    assert_eq!(d.take(&sly).unwrap().missing, 1);
    assert!(is_cover_of(&format!("{id}.123.jpg"), &id));
    for name in ["../library.db", "library.db", &format!("{id}./../x"), &format!("{id}...x")] {
        assert!(!is_cover_of(name, &id), "{name}");
    }

    // What the library could not be read with is not taken, in part either.
    let odd = bad("o.sqlite", "UPDATE books SET title = x'ff', meta_at = 9e15; UPDATE highlights SET note = 'x', updated_at = 9000");
    assert!(d.take(&odd).is_err());
    assert_eq!(d.get("SELECT note FROM highlights"), "a note");
}
