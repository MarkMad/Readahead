//! Syncing reading data between devices.
//!
//! A sync is "read the shared document, merge it with this device's data, write
//! both sides back". The document and the merge rules live in `state`; this file
//! holds the provider interface, the engine that moves data between the database
//! and the document, and the commands the UI calls.
//!
//! A provider only has to store files by name, so adding another service means
//! implementing `Provider` and teaching `places` about it. Three exist: a plain
//! folder (point it at Dropbox, Syncthing, a NAS...), and a "Readahead" folder in
//! Google Drive or on a WebDAV server. A device can sync with several at once.

mod config;
mod engine;
mod folder;
pub(crate) mod gdrive;
mod gdrive_oauth;
pub mod layout;
mod places;
mod plugins;
pub mod state;
mod stats;
mod store;
mod transfer;
pub(crate) mod webdav;

use crate::library::{err, Library};
use async_trait::async_trait;
use config::{builtin_client, CLIENT_SECRET, REFRESH_TOKEN};
pub(crate) use config::{meta_get, meta_set, secret_clear, secret_get, secret_set};
pub use engine::SyncReport;
use engine::{run_all, Outcome};
use gdrive_oauth::random;
use layout::Area;
use places::{Kind, Place, GDRIVE_ID};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::State;

/// Somewhere to keep the sync root files (`version.txt`, `state.json`) and the v2 area
/// subfolders (`books/`, `covers/`, `edits/`), plus legacy v1 blob helpers for automatic
/// migration. All calls are whole-file: there is no locking, so two devices syncing at the
/// exact same moment can overwrite each other's state, but because merging is idempotent
/// the next sync repairs it.
#[async_trait]
pub trait Provider: Send + Sync {
    /// A sync starts: what is known of the place from before may be out of date.
    async fn begin(&self) {}
    /// How large a file is, where the place says so without being asked.
    async fn size_of(&self, _area: Area, _name: &str) -> Option<u64> {
        None
    }

    /// Read a file in the sync root (`version.txt`, `state.json`, or legacy `readahead-sync.json`).
    async fn read_root(&self, name: &str) -> Result<Option<Vec<u8>>, String>;
    async fn write_root(&self, name: &str, data: Vec<u8>) -> Result<(), String>;

    /// Files inside a v2 area subfolder (`books/`, `covers/`, `edits/`).
    async fn list_area(&self, area: Area) -> Result<Vec<String>, String>;
    async fn read_area(&self, area: Area, name: &str) -> Result<Vec<u8>, String>;
    async fn write_area(&self, area: Area, name: &str, data: Vec<u8>) -> Result<(), String>;
    async fn delete_area(&self, area: Area, name: &str) -> Result<(), String>;

    /// Legacy v1 blobs (`readahead-books/` for Folder, root files for Drive), used only during auto-migration.
    async fn list_legacy_blobs(&self) -> Result<Vec<String>, String>;
    async fn read_legacy_blob(&self, name: &str) -> Result<Vec<u8>, String>;
    async fn delete_legacy_blob(&self, name: &str) -> Result<(), String>;

    /// Move a legacy v1 blob into a v2 area. Providers may override this to do a zero-copy rename/PATCH.
    async fn move_legacy_blob(&self, legacy_name: &str, area: Area, new_name: &str) -> Result<(), String> {
        let bytes = self.read_legacy_blob(legacy_name).await?;
        self.write_area(area, new_name, bytes).await?;
        self.delete_legacy_blob(legacy_name).await
    }

    /// Clean up any now-empty legacy directory after migration.
    async fn cleanup_legacy(&self) {}
}

// ----- commands ---------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    places: Vec<Place>,
    /// Whether this build has a Google client of its own, so signing in needs no setup.
    gdrive_builtin: bool,
    /// Books deleted from this device only, which syncing therefore skips.
    excluded: i64,
    /// Whether a book added here is synced from the start.
    sync_new: bool,
}

#[tauri::command]
pub async fn sync_status(lib: State<'_, Library>) -> Result<SyncStatus, String> {
    let db = lib.db()?;
    Ok(SyncStatus {
        places: places::load(&db)?,
        gdrive_builtin: builtin_client().is_some(),
        excluded: db.query_row("SELECT COUNT(*) FROM excluded", [], |r| r.get(0)).unwrap_or(0),
        sync_new: meta_get(&db, "sync.new").as_deref() != Some("0"),
    })
}

/// Sync books added from now on, or leave them on this device until asked. Those here already stay as they are.
#[tauri::command]
pub async fn sync_set_new(lib: State<'_, Library>, on: bool) -> Result<(), String> {
    meta_set(&*lib.db()?, "sync.new", (!on).then_some("0"))
}

/// Stop syncing with a place for now, or go on. Unlike disconnecting, the sign-in and the folder are kept.
#[tauri::command]
pub async fn sync_set_paused(lib: State<'_, Library>, id: String, paused: bool) -> Result<(), String> {
    places::update(&*lib.db()?, &id, |place| {
        place.paused = paused;
        place.error = None;
    })
}

/// Sync through a folder (for example one that Dropbox, OneDrive or Syncthing keeps in step).
#[tauri::command]
pub async fn sync_use_folder(lib: State<'_, Library>, path: String) -> Result<(), String> {
    if !std::path::Path::new(&path).is_dir() {
        return Err("That folder does not exist".into());
    }
    let db = lib.db()?;
    let kind = Kind::Folder { path };
    let have = places::load(&db)?.into_iter().find(|p| p.kind == kind).map(|p| p.id);
    places::put(&db, Place::new(have.unwrap_or_else(|| random(8)), kind))
}

/// Sign in to Google in the browser and sync with Drive. With no client
/// given, the one built into the app is used.
#[tauri::command]
pub async fn sync_connect_gdrive(
    app: tauri::AppHandle,
    lib: State<'_, Library>,
    client_id: Option<String>,
    client_secret: Option<String>,
) -> Result<(), String> {
    let clean = |s: Option<String>| s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let own = match (clean(client_id), clean(client_secret)) {
        (Some(id), Some(secret)) => Some((id, secret)),
        (None, None) => None,
        _ => return Err("Enter both the client ID and the client secret".into()),
    };
    let (id, secret) = match &own {
        Some(c) => c.clone(),
        None => builtin_client()
            .ok_or("This build has no Google client built in. Use your own client under Advanced.")?,
    };
    let refresh = gdrive::authorize(&app, &id, &secret).await?;
    secret_set(&lib, REFRESH_TOKEN, &refresh)?;
    if own.is_some() {
        secret_set(&lib, CLIENT_SECRET, &secret)?;
    } else {
        secret_clear(&lib, CLIENT_SECRET);
    }
    let kind = Kind::Gdrive { client_id: own.map(|(id, _)| id) };
    places::put(&*lib.db()?, Place::new(GDRIVE_ID.into(), kind))
}

/// Sync with a WebDAV server, once it has answered and taken the name and password. Connecting to one that is
/// set up already gives it a new password.
#[tauri::command]
pub async fn sync_connect_webdav(
    lib: State<'_, Library>,
    url: String,
    user: String,
    password: String,
) -> Result<(), String> {
    let user = user.trim().to_string();
    let url = webdav::connect(&url, &user, &password).await?.to_string();
    let kind = Kind::Webdav { url, user };
    let have = places::load(&*lib.db()?)?.into_iter().find(|p| p.kind == kind).map(|p| p.id);
    let id = have.unwrap_or_else(|| random(8));
    let secret = places::webdav_password(&id);
    if password.is_empty() {
        secret_clear(&lib, &secret);
    } else {
        secret_set(&lib, &secret, &password)?;
    }
    places::put(&*lib.db()?, Place::new(id, kind))
}

/// Let syncing download the books that were deleted from this device only.
#[tauri::command]
pub async fn sync_restore_excluded(lib: State<'_, Library>) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    db.execute("DELETE FROM excluded", []).map_err(err)?;
    Ok(())
}

/// Stop waiting for the browser during a Google sign-in.
#[tauri::command]
pub fn sync_cancel_sign_in() {
    gdrive::cancel_sign_in();
}

/// Stop syncing with a place. The data on this device and in that place is left alone.
#[tauri::command]
pub async fn sync_disconnect(lib: State<'_, Library>, id: String) -> Result<(), String> {
    places::forget(&lib, &id)
}

/// Whether there is anywhere to sync with, turned on or not.
pub(crate) fn is_set_up(db: &rusqlite::Connection) -> bool {
    places::load(db).is_ok_and(|p| !p.is_empty())
}

static RUNNING: AtomicBool = AtomicBool::new(false);

struct Running;
impl Drop for Running {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

/// Sync with every place that is turned on. How each went is in `sync_status`.
#[tauri::command]
pub async fn sync_now(lib: State<'_, Library>) -> Result<SyncReport, String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("A sync is already running".into());
    }
    let _running = Running;
    let set_up = places::load(&*lib.db()?)?;
    if set_up.is_empty() {
        return Err("Sync is not set up".into());
    }
    let mut due: Vec<Place> = set_up.into_iter().filter(|p| !p.paused).collect();
    if due.is_empty() {
        return Err("Sync is turned off".into());
    }
    // One that could not be reached last time (a home server, away from home) is not waited for first.
    due.sort_by_key(|p| p.error.is_some());

    let mut opened = vec![];
    let mut outcomes = vec![];
    for place in due {
        match places::open(&lib, &place) {
            Ok(provider) => opened.push((place.id, provider)),
            Err(e) => outcomes.push(Outcome { id: place.id, at: None, error: Some(e) }),
        }
    }
    let ready: Vec<(String, &dyn Provider)> = opened.iter().map(|(id, p)| (id.clone(), p.as_ref())).collect();
    let (report, synced) = run_all(&lib, &ready).await?;
    outcomes.extend(synced);
    let db = lib.db()?;
    for outcome in outcomes {
        places::update(&db, &outcome.id, |place| {
            place.last_sync = outcome.at.or(place.last_sync);
            place.error = outcome.error;
        })?;
    }
    Ok(report)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::{engine::run, *};
    use super::layout::{book_file_name, STATE_FILE};
    use crate::library::{now, Removal};
    use rusqlite::params;
    use std::{collections::BTreeMap, sync::Mutex};

    /// A provider that keeps root files, v2 areas, and optional legacy v1 blobs in memory.
    #[derive(Default)]
    pub(super) struct Memory {
        root: Mutex<BTreeMap<String, Vec<u8>>>,
        areas: Mutex<BTreeMap<(u8, String), Vec<u8>>>,
        legacy: Mutex<BTreeMap<String, Vec<u8>>>,
    }

    impl Memory {
        fn area_key(area: Area) -> u8 {
            match area {
                Area::Books => 0,
                Area::Covers => 1,
                Area::Edits => 2,
            }
        }

        fn area_names(&self, area: Area) -> Vec<String> {
            let k = Self::area_key(area);
            self.areas
                .lock()
                .unwrap()
                .keys()
                .filter(|(a, _)| *a == k)
                .map(|(_, n)| n.clone())
                .collect()
        }
    }

    #[async_trait]
    impl Provider for Memory {
        async fn read_root(&self, name: &str) -> Result<Option<Vec<u8>>, String> {
            Ok(self.root.lock().unwrap().get(name).cloned())
        }
        async fn write_root(&self, name: &str, data: Vec<u8>) -> Result<(), String> {
            self.root.lock().unwrap().insert(name.into(), data);
            Ok(())
        }
        async fn list_area(&self, area: Area) -> Result<Vec<String>, String> {
            Ok(self.area_names(area))
        }
        async fn read_area(&self, area: Area, name: &str) -> Result<Vec<u8>, String> {
            self.areas
                .lock()
                .unwrap()
                .get(&(Self::area_key(area), name.into()))
                .cloned()
                .ok_or_else(|| "missing".into())
        }
        async fn write_area(&self, area: Area, name: &str, data: Vec<u8>) -> Result<(), String> {
            self.areas.lock().unwrap().insert((Self::area_key(area), name.into()), data);
            Ok(())
        }
        async fn delete_area(&self, area: Area, name: &str) -> Result<(), String> {
            self.areas.lock().unwrap().remove(&(Self::area_key(area), name.into()));
            Ok(())
        }
        async fn list_legacy_blobs(&self) -> Result<Vec<String>, String> {
            Ok(self.legacy.lock().unwrap().keys().cloned().collect())
        }
        async fn read_legacy_blob(&self, name: &str) -> Result<Vec<u8>, String> {
            self.legacy.lock().unwrap().get(name).cloned().ok_or_else(|| "missing".into())
        }
        async fn delete_legacy_blob(&self, name: &str) -> Result<(), String> {
            self.legacy.lock().unwrap().remove(name);
            Ok(())
        }
    }

    pub(crate) fn device(name: &str) -> Library {
        let root = std::env::temp_dir().join(format!("readahead-sync-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        Library::open(root).unwrap()
    }

    pub(super) fn add_book(lib: &Library, id: &str) {
        std::fs::write(lib.book_file(id, "epub"), format!("contents of {id}")).unwrap();
        lib.db
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO books (id, title, format, added_at) VALUES (?1, 'T', 'epub', 1)",
                [id],
            )
            .unwrap();
    }

    pub(super) fn highlights(lib: &Library, id: &str) -> Vec<String> {
        let db = lib.db.lock().unwrap();
        let mut q = db.prepare("SELECT cfi FROM highlights WHERE book_id = ?1 ORDER BY cfi").unwrap();
        q.query_map([id], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
    }

    pub(super) fn block_on<F: std::future::Future>(f: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
    }

    #[test]
    fn two_devices_converge_and_deletions_travel() {
        let (a, b, cloud) = (device("a"), device("b"), Memory::default());
        add_book(&a, "book");
        add_book(&b, "book");
        let save = |lib: &Library, cfi: &str| {
            lib.db
                .lock()
                .unwrap()
                .execute(
                    "INSERT INTO highlights (book_id, cfi, section, color, style, text, created_at, updated_at)
                     VALUES ('book', ?1, 0, 'yellow', 'highlight', 't', ?2, ?2)",
                    params![cfi, now()],
                )
                .unwrap();
        };

        save(&a, "one");
        save(&b, "two");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(highlights(&a, "book"), ["one", "two"]);
        assert_eq!(highlights(&b, "book"), ["one", "two"]);

        // Delete on A (as the app does: remove the row, leave a tombstone), sync both.
        {
            let db = a.db.lock().unwrap();
            db.execute("DELETE FROM highlights WHERE cfi = 'one'", []).unwrap();
            db.execute(
                "INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES ('book', 'highlight', 'one', ?1)",
                [now() + 1000],
            )
            .unwrap();
        }
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(highlights(&b, "book"), ["two"]);

        // A second sync with nothing new uploads nothing.
        let report = block_on(run(&b, &cloud)).unwrap();
        assert!(!report.uploaded);
    }

    pub(super) fn highlight(lib: &Library, id: &str, cfi: &str) {
        let sql = "INSERT INTO highlights (book_id, cfi, section, color, style, text, created_at, updated_at)
                   VALUES (?1, ?2, 0, 'yellow', 'highlight', 't', ?3, ?3)";
        lib.db().unwrap().execute(sql, params![id, cfi, now()]).unwrap();
    }

    /// The book's file as it is on this device.
    pub(super) fn edited(lib: &Library, id: &str) -> Vec<u8> {
        std::fs::read(lib.book_file(id, "epub")).unwrap()
    }

    /// One device with two places, between two devices with one each: in both orders, all end up the same.
    #[test]
    fn a_device_with_two_places_carries_everything_between_them() {
        for order in [[0, 1], [1, 0]] {
            let name = |n: &str| format!("bridge-{n}-{}", order[0]);
            let (left, right, both) = (device(&name("left")), device(&name("right")), device(&name("both")));
            let clouds = [Memory::default(), Memory::default()];
            let sync = |lib: &Library, which: &[usize]| {
                let places: Vec<(String, &dyn Provider)> =
                    which.iter().map(|&i| (i.to_string(), &clouds[i] as &dyn Provider)).collect();
                let (report, outcomes) = block_on(run_all(lib, &places)).unwrap();
                assert!(outcomes.iter().all(|o| o.at.is_some() && o.error.is_none()));
                report
            };
            add_book(&left, "from-left");
            add_book(&right, "from-right");
            highlight(&left, "from-left", "one");
            left.replace_file("from-left", b"edited on the left").unwrap();
            sync(&left, &[0]);
            sync(&right, &[1]);

            // One sync of the device in the middle is enough for both places.
            let report = sync(&both, &order);
            assert_eq!((report.books_downloaded, report.books_uploaded), (2, 2));
            assert_eq!(book_ids(&both), ["from-left", "from-right"]);
            assert_eq!(clouds[0].area_names(Area::Books).len(), 2);
            assert_eq!(clouds[1].area_names(Area::Books).len(), 2);
            sync(&left, &[0]);
            sync(&right, &[1]);
            assert_eq!(book_ids(&left), ["from-left", "from-right"]);
            assert_eq!(book_ids(&right), ["from-left", "from-right"]);
            assert_eq!(highlights(&right, "from-left"), ["one"]);
            assert_eq!(edited(&right, "from-left"), b"edited on the left");

            // An edit made in the middle goes to both, though it is stored once it is in the first.
            both.replace_file("from-right", b"edited in the middle").unwrap();
            assert_eq!(sync(&both, &order).books_uploaded, 1);
            sync(&left, &[0]);
            sync(&right, &[1]);
            assert_eq!(edited(&left, "from-right"), b"edited in the middle");
            assert_eq!(edited(&right, "from-right"), b"edited in the middle");
            assert!(!sync(&both, &order).uploaded, "nothing left to send");

            // Removed on the left: gone everywhere, and the other place does not bring it back.
            left.remove("from-right", Removal::Everywhere).unwrap();
            sync(&left, &[0]);
            sync(&both, &order);
            sync(&right, &[1]);
            assert_eq!(book_ids(&both), ["from-left"]);
            assert_eq!(book_ids(&right), ["from-left"]);
            assert_eq!(clouds[1].area_names(Area::Books).len(), 1);
            sync(&both, &order);
            assert_eq!(book_ids(&both), ["from-left"]);

            // Added again on the right, later: it comes back to all of them.
            add_book(&right, "from-right");
            {
                let db = right.db().unwrap();
                db.execute("UPDATE books SET added_at = ?1 WHERE id = 'from-right'", [now() + 10]).unwrap();
                db.execute("DELETE FROM tombstones WHERE kind = 'book'", []).unwrap();
            }
            sync(&right, &[1]);
            sync(&both, &order);
            sync(&left, &[0]);
            assert_eq!(book_ids(&left), ["from-left", "from-right"]);
        }
    }

    #[test]
    fn a_removal_is_told_to_a_place_that_was_off_when_it_was_followed() {
        let (a, both) = (device("off-a"), device("off-both"));
        let (one, two) = (Memory::default(), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            run(&a, &one).await.unwrap();
            run_all(&both, &[("1".into(), &one), ("2".into(), &two)]).await.unwrap();
            assert_eq!(two.area_names(Area::Books).len(), 1);
            a.remove("novel", Removal::Everywhere).unwrap();
            run(&a, &one).await.unwrap();
            // The second place is turned off for a while, then alone.
            run_all(&both, &[("1".into(), &one)]).await.unwrap();
            run_all(&both, &[("2".into(), &two)]).await.unwrap();
        });
        assert!(book_ids(&both).is_empty(), "not brought back");
        assert!(two.area_names(Area::Books).is_empty());
    }

    #[test]
    fn a_place_that_fails_does_not_hold_up_the_others() {
        let (a, b) = (device("fail-a"), device("fail-b"));
        let (broken, good) = (Memory::default(), Memory::default());
        broken.root.lock().unwrap().insert(layout::VERSION_FILE.into(), b"v9".to_vec());
        add_book(&a, "novel");
        let (report, outcomes) =
            block_on(run_all(&a, &[("broken".into(), &broken), ("good".into(), &good)])).unwrap();
        assert_eq!(report.books_uploaded, 1);
        assert!(outcomes[0].at.is_none() && outcomes[0].error.as_deref().unwrap().contains("v9"));
        assert!(outcomes[1].at.is_some() && outcomes[1].error.is_none());
        block_on(run(&b, &good)).unwrap();
        assert_eq!(book_ids(&b), ["novel"]);
    }

    #[test]
    fn edited_details_travel_and_the_latest_edit_wins() {
        let (a, b, cloud) = (device("details-a"), device("details-b"), Memory::default());
        add_book(&a, "book");
        add_book(&b, "book");
        let edit = |lib: &Library, title: &str, series: &str, at: i64| {
            let details = crate::library::BookDetails { series: series.into(), ..Default::default() };
            lib.db
                .lock()
                .unwrap()
                .execute(
                    "UPDATE books SET title = ?1, details = ?2, meta_at = ?3 WHERE id = 'book'",
                    params![title, details.to_json(), at],
                )
                .unwrap();
        };
        let read = |lib: &Library| -> (String, String) {
            let db = lib.db.lock().unwrap();
            let (title, details): (String, Option<String>) =
                db.query_row("SELECT title, details FROM books WHERE id = 'book'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
            (title, crate::library::BookDetails::from_json(details).series)
        };

        edit(&a, "War and Peace", "Tolstoy", 100);
        edit(&b, "Older edit", "Old", 50);
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(read(&a), ("War and Peace".into(), "Tolstoy".into()));
        assert_eq!(read(&b), ("War and Peace".into(), "Tolstoy".into()));
    }

    #[test]
    fn an_edited_book_and_a_chosen_cover_reach_the_other_device() {
        let (a, b, cloud) = (device("file-a"), device("file-b"), Memory::default());
        add_book(&a, "book");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(std::fs::read(b.book_file("book", "epub")).unwrap(), b"contents of book");

        a.replace_file("book", b"edited once").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        a.replace_file("book", b"edited twice").unwrap();
        a.change_cover("book", "png", b"a picture").unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(std::fs::read(b.book_file("book", "epub")).unwrap(), b"edited twice");
        // The other device can go back to the file as it came, too.
        assert_eq!(std::fs::read(b.original_file("book", "epub")).unwrap(), b"contents of book");
        let cover: String = b.db.lock().unwrap().query_row("SELECT cover FROM books WHERE id = 'book'", [], |r| r.get(0)).unwrap();
        assert_eq!(std::fs::read(b.root.join("covers").join(&cover)).unwrap(), b"a picture");
        // Only the latest edit is kept in edits/, beside the original readable book in books/.
        let books = cloud.area_names(Area::Books);
        let edits = cloud.area_names(Area::Edits);
        assert_eq!(books, ["T [book].epub"]);
        assert_eq!(edits.len(), 1, "{edits:?}");

        // Edited back on the other device: the first gets that.
        b.replace_file("book", b"edited on b").unwrap();
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(std::fs::read(a.book_file("book", "epub")).unwrap(), b"edited on b");
    }

    /// Each character on a device: name, description and quotes.
    fn characters(lib: &Library) -> Vec<(String, String, String)> {
        let db = lib.db.lock().unwrap();
        let mut q = db.prepare("SELECT name, about, quotes FROM characters WHERE book_id = 'book' ORDER BY name").unwrap();
        q.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn characters_and_their_quotes_travel_and_deletions_follow() {
        let (a, b, cloud) = (device("chars-a"), device("chars-b"), Memory::default());
        add_book(&a, "book");
        add_book(&b, "book");
        let save = |lib: &Library, id: &str, name: &str, about: &str, at: i64| {
            lib.db
                .lock()
                .unwrap()
                .execute(
                    "INSERT OR REPLACE INTO characters (book_id, id, name, about, quotes, created_at, updated_at)
                     VALUES ('book', ?1, ?2, ?3, '[{\"cfi\":\"x\",\"text\":\"q\",\"progress\":0.5}]', 1, ?4)",
                    params![id, name, about, at],
                )
                .unwrap();
        };
        save(&a, "anna", "Anna", "Stiva's sister", now());
        save(&b, "levin", "Levin", "", now());
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        let both = characters(&a);
        assert_eq!(both.len(), 2);
        assert_eq!(both, characters(&b));
        assert!(both[0].2.contains("\"text\":\"q\""), "the quotes came along");

        // Edited on B, deleted on A: both arrive.
        save(&b, "anna", "Anna", "Married to Karenin", now() + 1000);
        {
            let db = a.db.lock().unwrap();
            db.execute("DELETE FROM characters WHERE id = 'levin'", []).unwrap();
            db.execute(
                "INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES ('book', 'character', 'levin', ?1)",
                [now() + 1000],
            )
            .unwrap();
        }
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(characters(&a), characters(&b));
        assert_eq!(characters(&b).len(), 1);
        assert_eq!(characters(&b)[0].1, "Married to Karenin");
    }

    fn book_ids(lib: &Library) -> Vec<String> {
        let db = lib.db.lock().unwrap();
        let mut q = db.prepare("SELECT id FROM books ORDER BY id").unwrap();
        q.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn books_travel_between_devices_and_removals_follow() {
        let (a, b, cloud) = (device("books-a"), device("books-b"), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            let r = run(&a, &cloud).await.unwrap();
            assert_eq!(r.books_uploaded, 1);
            let r = run(&b, &cloud).await.unwrap();
            assert_eq!(r.books_downloaded, 1);
        });
        assert_eq!(book_ids(&b), ["novel"]);
        assert_eq!(std::fs::read_to_string(b.book_file("novel", "epub")).unwrap(), "contents of novel");

        // Removed on B: gone from A and from the cloud after both sync.
        b.remove("novel", Removal::Everywhere).unwrap();
        block_on(async {
            run(&b, &cloud).await.unwrap();
            let r = run(&a, &cloud).await.unwrap();
            assert_eq!(r.books_removed, 1);
        });
        assert!(book_ids(&a).is_empty());
        assert!(cloud.areas.lock().unwrap().is_empty());

        // Added again on A: it comes back to B.
        add_book(&a, "novel");
        a.db.lock().unwrap().execute("UPDATE books SET added_at = ?1", [now() + 10]).unwrap();
        a.db.lock().unwrap().execute("DELETE FROM tombstones WHERE kind = 'book'", []).unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(book_ids(&b), ["novel"]);
    }

    fn set_enabled(lib: &Library, id: &str, on: bool) {
        lib.db.lock().unwrap().execute("UPDATE books SET sync_enabled = ?2 WHERE id = ?1", params![id, on]).unwrap();
    }

    #[test]
    fn new_books_can_be_left_out_of_sync_until_asked() {
        let (a, cloud) = (device("new-off"), Memory::default());
        meta_set(&a.db.lock().unwrap(), "sync.new", Some("0")).unwrap();
        a.add_book(b"a new book", "txt", "Mine").unwrap();
        let mine = book_ids(&a).remove(0);
        block_on(run(&a, &cloud)).unwrap();
        assert!(cloud.areas.lock().unwrap().is_empty(), "nothing is uploaded");

        // Asked for, it goes; and with the setting on again, the next one goes by itself.
        a.start_sync(&mine).unwrap();
        meta_set(&a.db.lock().unwrap(), "sync.new", None).unwrap();
        a.add_book(b"another book", "txt", "Shared").unwrap();
        block_on(run(&a, &cloud)).unwrap();
        assert_eq!(cloud.area_names(Area::Books).len(), 2);
    }

    fn synced_at(lib: &Library, id: &str) -> Option<i64> {
        lib.db.lock().unwrap().query_row("SELECT synced_at FROM books WHERE id = ?1", [id], |r| r.get(0)).unwrap()
    }

    #[test]
    fn a_book_that_is_not_synced_stays_on_this_device() {
        let (a, b, cloud) = (device("local-a"), device("local-b"), Memory::default());
        add_book(&a, "private");
        set_enabled(&a, "private", false);
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert!(cloud.areas.lock().unwrap().is_empty(), "nothing is uploaded");
        assert!(book_ids(&b).is_empty());
        assert_eq!(synced_at(&a, "private"), None);

        // Switching it on uploads it and marks it synced.
        set_enabled(&a, "private", true);
        block_on(run(&a, &cloud)).unwrap();
        assert!(synced_at(&a, "private").is_some());
        assert_eq!(cloud.area_names(Area::Books).len(), 1);
    }

    #[test]
    fn a_book_removed_elsewhere_is_kept_when_it_is_not_synced_here() {
        let (a, b, cloud) = (device("keep-a"), device("keep-b"), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        set_enabled(&b, "novel", false);
        a.remove("novel", Removal::Everywhere).unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(book_ids(&b), ["novel"]);
    }

    /// What the store holds: files, and the sync document as text.
    fn stored(cloud: &Memory) -> (usize, String) {
        let state = cloud.root.lock().unwrap().get(STATE_FILE).cloned().unwrap_or_default();
        (cloud.areas.lock().unwrap().len(), String::from_utf8(state).unwrap())
    }

    fn is_synced(lib: &Library, id: &str) -> bool {
        lib.db().unwrap().query_row("SELECT sync_enabled FROM books WHERE id = ?1", [id], |r| r.get(0)).unwrap()
    }

    fn give_cover(lib: &Library, id: &str) {
        let file = format!("{id}.jpg");
        std::fs::write(lib.root.join("covers").join(&file), b"cover").unwrap();
        lib.db().unwrap().execute("UPDATE books SET cover = ?2, cover_at = 1 WHERE id = ?1", params![id, file]).unwrap();
    }

    #[test]
    fn a_book_taken_out_of_sync_is_deleted_from_the_store_and_kept_on_every_device() {
        let (a, b, c, cloud) = (device("left-a"), device("left-b"), device("left-c"), Memory::default());
        add_book(&a, "novel");
        add_book(&a, "other");
        a.db().unwrap().execute("UPDATE books SET title = 'Hidden' WHERE id = 'novel'", []).unwrap();
        give_cover(&a, "novel");
        highlight(&a, "novel", "one");
        a.replace_file("novel", b"edited").unwrap();
        let sync = |lib: &Library| block_on(run(lib, &cloud)).unwrap();
        sync(&a);
        sync(&b);
        highlight(&b, "novel", "only on b");
        assert_eq!(stored(&cloud).0, 4, "two books, a cover and an edit");
        assert!(stored(&cloud).1.contains("Hidden"));

        assert!(a.leave_sync("novel", now()).unwrap());
        assert!(!a.leave_sync("novel", now()).unwrap(), "it has left already");
        sync(&a);
        assert_eq!(cloud.area_names(Area::Books).len(), 1, "the other book stays");
        assert_eq!(stored(&cloud).0, 1);
        assert!(!stored(&cloud).1.contains("Hidden"), "nor is anything told of it");
        assert!(!stored(&cloud).1.contains("\"one\""));

        // B has it still, with its notes, and does not store it again. C, which never had it, does not get it.
        let r = sync(&b);
        assert_eq!((r.books_uploaded, r.books_removed), (0, 0));
        sync(&c);
        assert_eq!(book_ids(&a), ["novel", "other"]);
        assert_eq!(book_ids(&b), ["novel", "other"]);
        assert_eq!(book_ids(&c), ["other"]);
        assert_eq!(edited(&b, "novel"), b"edited");
        assert_eq!(highlights(&a, "novel"), ["one"]);
        assert_eq!(highlights(&b, "novel"), ["one", "only on b"]);
        assert!(b.root.join("covers").join("novel.jpg").exists());
        assert!(!is_synced(&a, "novel") && !is_synced(&b, "novel"));
        assert!(is_synced(&b, "other"));
        for lib in [&a, &b, &c] {
            assert!(!sync(lib).uploaded, "nothing left to tell");
        }
        assert_eq!(stored(&cloud).0, 1);

        // Put in sync again on B: C gets it, as edited, and A keeps its own to itself.
        b.start_sync("novel").unwrap();
        assert_eq!(sync(&b).books_uploaded, 1);
        sync(&a);
        sync(&c);
        assert_eq!(book_ids(&c), ["novel", "other"]);
        assert_eq!(edited(&c, "novel"), b"edited");
        assert_eq!(highlights(&c, "novel"), ["one", "only on b"]);
        assert!(!is_synced(&a, "novel"));
        assert_eq!(highlights(&a, "novel"), ["one"]);
        // And on A too: both have everything.
        highlight(&a, "novel", "only on a");
        a.start_sync("novel").unwrap();
        sync(&a);
        sync(&b);
        assert_eq!(highlights(&a, "novel"), ["one", "only on a", "only on b"]);
        assert_eq!(highlights(&b, "novel"), ["one", "only on a", "only on b"]);
        assert!(!sync(&a).uploaded);
    }

    #[test]
    fn a_book_out_of_sync_leaves_every_place_and_an_older_app_does_not_bring_it_back_for_good() {
        let (a, b, clouds) = (device("places-a"), device("places-b"), [Memory::default(), Memory::default()]);
        let sync = |lib: &Library, which: &[usize]| {
            let places: Vec<(String, &dyn Provider)> =
                which.iter().map(|&i| (i.to_string(), &clouds[i] as &dyn Provider)).collect();
            block_on(run_all(lib, &places)).unwrap().0
        };
        add_book(&a, "novel");
        sync(&a, &[0]);
        sync(&b, &[0, 1]);
        assert_eq!((stored(&clouds[0]).0, stored(&clouds[1]).0), (1, 1));

        // Deleted from this device before a sync told of it: it still leaves the store. B clears its other place too.
        let before = clouds[0].root.lock().unwrap().clone();
        a.leave_sync("novel", now()).unwrap();
        a.remove("novel", Removal::ThisDevice).unwrap();
        sync(&a, &[0]);
        assert_eq!(stored(&clouds[0]).0, 0);
        sync(&b, &[1, 0]);
        sync(&b, &[1, 0]);
        assert_eq!((stored(&clouds[0]).0, stored(&clouds[1]).0), (0, 0));
        assert_eq!(book_ids(&b), ["novel"]);
        assert!(book_ids(&a).is_empty());

        // An app from before this writes the document as it knew it, and stores the book again.
        *clouds[0].root.lock().unwrap() = before;
        block_on(clouds[0].write_area(Area::Books, &book_file_name("novel", "T", "", "epub"), b"again".to_vec())).unwrap();
        sync(&b, &[0]);
        assert_eq!(stored(&clouds[0]).0, 0);
        assert!(stored(&clouds[0]).1.contains("leftAt"));
        assert_eq!(edited(&b, "novel"), b"contents of novel");
    }

    #[test]
    fn deleting_a_book_only_here_leaves_it_elsewhere_and_it_is_not_downloaded_again() {
        let (a, b, cloud) = (device("here-a"), device("here-b"), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        b.remove("novel", Removal::ThisDevice).unwrap();
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert!(book_ids(&b).is_empty(), "not downloaded again");
        assert_eq!(book_ids(&a), ["novel"], "still on the other device");
        assert_eq!(cloud.area_names(Area::Books).len(), 1, "still in the store");

        // Restoring lets the next sync bring it back.
        b.db.lock().unwrap().execute("DELETE FROM excluded", []).unwrap();
        block_on(run(&b, &cloud)).unwrap();
        assert_eq!(book_ids(&b), ["novel"]);
    }

    #[test]
    fn a_book_removed_elsewhere_can_come_back_when_it_is_added_again() {
        let (a, b, cloud) = (device("back-a"), device("back-b"), Memory::default());
        add_book(&a, "novel");
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        a.remove("novel", Removal::Everywhere).unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert!(book_ids(&b).is_empty());

        // Added again on A, later: B must take it, having only followed the removal.
        add_book(&a, "novel");
        a.db.lock().unwrap().execute("UPDATE books SET added_at = ?1", [now() + 10]).unwrap();
        a.db.lock().unwrap().execute("DELETE FROM tombstones WHERE kind = 'book'", []).unwrap();
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        assert_eq!(book_ids(&b), ["novel"]);
    }

    #[test]
    fn folders_and_tags_travel_with_the_books() {
        let (a, b, cloud) = (device("folders-a"), device("folders-b"), Memory::default());
        add_book(&a, "novel");
        {
            let db = a.db.lock().unwrap();
            db.execute("INSERT INTO folders (id, name, updated_at) VALUES ('f', 'Fiction', 5)", []).unwrap();
            db.execute("UPDATE books SET folder_id = 'f', folder_at = 5", []).unwrap();
            db.execute("INSERT INTO book_tags (book_id, key, name, updated_at) VALUES ('novel', 'classic', 'Classic', 5)", [])
                .unwrap();
        }
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        let read = |lib: &Library| {
            lib.db
                .lock()
                .unwrap()
                .query_row(
                    "SELECT f.name, t.name, t.removed FROM books
                     JOIN folders f ON f.id = books.folder_id JOIN book_tags t ON t.book_id = books.id",
                    [],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)),
                )
                .unwrap()
        };
        assert_eq!(read(&b), ("Fiction".into(), "Classic".into(), 0));

        // Catalogs travel both ways, and a removal is not undone by the other device's older copy.
        {
            let db = a.db.lock().unwrap();
            db.execute("INSERT INTO catalogs (url, name, updated_at) VALUES ('https://x/opds', 'Mine', ?1)", [now()]).unwrap();
        }
        block_on(async {
            run(&a, &cloud).await.unwrap();
            run(&b, &cloud).await.unwrap();
        });
        let catalog = |lib: &Library| {
            lib.db
                .lock()
                .unwrap()
                .query_row("SELECT name, removed FROM catalogs", [], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
                .unwrap()
        };
        assert_eq!(catalog(&b), ("Mine".into(), 0));
        {
            let db = b.db.lock().unwrap();
            db.execute("UPDATE catalogs SET removed = 1, updated_at = updated_at + 1", []).unwrap();
        }
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(catalog(&a).1, 1);

        // A rename and a removed tag on B reach A.
        {
            let db = b.db.lock().unwrap();
            db.execute("UPDATE folders SET name = 'Novels', updated_at = ?1", [now()]).unwrap();
            db.execute("UPDATE book_tags SET removed = 1, updated_at = ?1", [now()]).unwrap();
        }
        block_on(async {
            run(&b, &cloud).await.unwrap();
            run(&a, &cloud).await.unwrap();
        });
        assert_eq!(read(&a), ("Novels".into(), "Classic".into(), 1));
        assert!(!block_on(run(&a, &cloud)).unwrap().uploaded, "nothing left to send");
    }

    #[test]
    fn an_unreadable_remote_file_is_never_overwritten() {
        let (a, cloud) = (device("c"), Memory::default());
        cloud.root.lock().unwrap().insert(layout::VERSION_FILE.into(), b"v2\n".to_vec());
        cloud.root.lock().unwrap().insert(layout::STATE_FILE.into(), b"not json".to_vec());
        assert!(block_on(run(&a, &cloud)).is_err());
        assert_eq!(
            cloud.root.lock().unwrap().get(layout::STATE_FILE).map(Vec::as_slice),
            Some(&b"not json"[..])
        );
    }

    fn sync_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("readahead-sync-dir-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn fresh_folder_uses_v2_layout_and_stable_readable_book_names() {
        let (a, b) = (device("v2-a"), device("v2-b"));
        let dir = sync_dir("fresh");
        let cloud = folder::Folder::new(dir.clone());
        let id = "a1b2c3d4e5f60718293a4b5c6d7e8f90";

        std::fs::write(a.book_file(id, "epub"), b"dune bytes").unwrap();
        std::fs::write(a.root.join("covers").join(format!("{id}.jpg")), b"cover bytes").unwrap();
        a.db.lock().unwrap().execute(
            "INSERT INTO books (id, title, author, format, cover, added_at) VALUES (?1, 'Dune', 'Frank Herbert', 'epub', ?2, 1)",
            params![id, format!("{id}.jpg")],
        ).unwrap();

        block_on(run(&a, &cloud)).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("version.txt")).unwrap(), "v2\n");
        assert!(dir.join("state.json").is_file());
        assert!(dir.join("books").join("Dune - Frank Herbert [a1b2c3d4].epub").is_file());
        assert!(dir.join("covers").join(format!("{id}.jpg")).is_file());
        assert!(!dir.join("edits").exists(), "edits/ is created lazily");

        // Second device downloads the book and cover cleanly.
        block_on(run(&b, &cloud)).unwrap();
        assert_eq!(std::fs::read(b.book_file(id, "epub")).unwrap(), b"dune bytes");
        assert_eq!(std::fs::read(b.root.join("covers").join(format!("{id}.jpg"))).unwrap(), b"cover bytes");

        // Editing the title updates state.json without duplicating the file in books/.
        a.db.lock().unwrap().execute(
            "UPDATE books SET title = 'Dune Messiah', meta_at = 500 WHERE id = ?1",
            [id],
        ).unwrap();
        block_on(run(&a, &cloud)).unwrap();
        let book_files: Vec<_> = std::fs::read_dir(dir.join("books"))
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(book_files, ["Dune - Frank Herbert [a1b2c3d4].epub"]);
    }

    #[test]
    fn legacy_v1_folder_auto_migrates_to_v2_and_blocks_old_clients() {
        let (a, b) = (device("mig-a"), device("mig-b"));
        let dir = sync_dir("migrate-v1");
        let cloud = folder::Folder::new(dir.clone());
        let id = "11223344556677889900aabbccddeeff";

        // Build a legacy v1 folder on disk as v0.14 wrote it.
        let mut legacy = state::SyncState { version: 1, ..Default::default() };
        legacy.books.insert(
            id.into(),
            state::BookState {
                title: "The Hobbit".into(),
                author: "J.R.R. Tolkien".into(),
                format: "epub".into(),
                added_at: 10,
                file_at: 20,
                cover: Some(format!("{id}.png")),
                cover_at: 15,
                ..Default::default()
            },
        );
        std::fs::write(dir.join("readahead-sync.json"), serde_json::to_vec(&legacy).unwrap()).unwrap();
        let legacy_dir = dir.join("readahead-books");
        std::fs::create_dir_all(&legacy_dir).unwrap();
        std::fs::write(legacy_dir.join(format!("book-{id}.epub")), b"original epub").unwrap();
        std::fs::write(legacy_dir.join(format!("book-{id}.20.epub")), b"edited epub").unwrap();
        std::fs::write(legacy_dir.join(format!("cover-{id}.png")), b"hobbit cover").unwrap();

        // Syncing device A auto-migrates the folder to v2 and downloads the edited book + cover.
        let report = block_on(run(&a, &cloud)).unwrap();
        assert_eq!(report.books_downloaded, 1);
        assert_eq!(std::fs::read_to_string(dir.join("version.txt")).unwrap(), "v2\n");
        assert!(dir.join("state.json").is_file());
        assert!(dir.join("books").join("The Hobbit - J.R.R. Tolkien [11223344].epub").is_file());
        assert!(dir.join("edits").join(format!("{id}.20.epub")).is_file());
        assert!(dir.join("covers").join(format!("{id}.png")).is_file());
        assert!(!legacy_dir.exists(), "empty readahead-books/ is cleaned up");

        // Legacy readahead-sync.json is now a plain-text notice so older clients refuse to overwrite it.
        let notice = std::fs::read_to_string(dir.join("readahead-sync.json")).unwrap();
        assert_eq!(notice, layout::UPGRADED_NOTICE);
        assert!(serde_json::from_str::<state::SyncState>(&notice).is_err());

        // Device A received the edited book and cover; device B also syncs cleanly from v2.
        assert_eq!(std::fs::read(a.book_file(id, "epub")).unwrap(), b"edited epub");
        assert_eq!(std::fs::read(a.root.join("covers").join(format!("{id}.png"))).unwrap(), b"hobbit cover");
        block_on(run(&b, &cloud)).unwrap();
        assert_eq!(std::fs::read(b.book_file(id, "epub")).unwrap(), b"edited epub");
    }

    #[test]
    fn interrupted_v1_migration_resumes_and_preserves_unknown_files() {
        let a = device("resume-a");
        let dir = sync_dir("resume-v1");
        let cloud = folder::Folder::new(dir.clone());
        let id1 = "aaaa1111bbbb2222cccc3333dddd4444";
        let id2 = "eeee5555ffff66667777888899990000";

        let mut legacy = state::SyncState { version: 1, ..Default::default() };
        legacy.books.insert(id1.into(), state::BookState { title: "One".into(), format: "epub".into(), added_at: 1, ..Default::default() });
        legacy.books.insert(id2.into(), state::BookState { title: "Two".into(), format: "pdf".into(), added_at: 2, ..Default::default() });
        let bytes = serde_json::to_vec(&legacy).unwrap();

        // Simulate crash halfway: state.json + book 1 already migrated, version.txt not written yet,
        // book 1 duplicate + book 2 + unrelated user file still in readahead-books/.
        std::fs::write(dir.join("readahead-sync.json"), &bytes).unwrap();
        std::fs::write(dir.join("state.json"), &bytes).unwrap();
        std::fs::create_dir_all(dir.join("books")).unwrap();
        std::fs::write(dir.join("books").join("One [aaaa1111].epub"), b"one").unwrap();
        let legacy_dir = dir.join("readahead-books");
        std::fs::create_dir_all(&legacy_dir).unwrap();
        std::fs::write(legacy_dir.join(format!("book-{id1}.epub")), b"one").unwrap();
        std::fs::write(legacy_dir.join(format!("book-{id2}.pdf")), b"two").unwrap();
        std::fs::write(legacy_dir.join("personal-notes.txt"), b"keep me").unwrap();

        block_on(run(&a, &cloud)).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("version.txt")).unwrap(), "v2\n");
        assert!(dir.join("books").join("One [aaaa1111].epub").is_file());
        assert!(dir.join("books").join("Two [eeee5555].pdf").is_file());
        assert!(!legacy_dir.join(format!("book-{id1}.epub")).exists());
        assert!(!legacy_dir.join(format!("book-{id2}.pdf")).exists());
        assert_eq!(std::fs::read(legacy_dir.join("personal-notes.txt")).unwrap(), b"keep me");
    }

    #[test]
    fn future_or_invalid_version_file_aborts_without_writing() {
        let a = device("ver-a");
        add_book(&a, "novel");

        let future = Memory::default();
        future.root.lock().unwrap().insert(layout::VERSION_FILE.into(), b"v3\n".to_vec());
        let err = block_on(run(&a, &future)).err().expect("future version should fail");
        assert!(err.contains("v3"), "got: {err}");
        assert!(future.areas.lock().unwrap().is_empty());
        assert!(!future.root.lock().unwrap().contains_key(layout::STATE_FILE));

        let bad = Memory::default();
        bad.root.lock().unwrap().insert(layout::VERSION_FILE.into(), b"garbage".to_vec());
        assert!(block_on(run(&a, &bad)).is_err());
        assert!(bad.areas.lock().unwrap().is_empty());
    }
}
