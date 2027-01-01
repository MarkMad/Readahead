//! A backup of everything, for the reader to keep or to take to another device (Settings → Library → Backup), and taking
//! one in. There are two kinds of file:
//!
//!   .sqlite   the library's database without this device's own business (clean.sql), with the app's settings and fonts
//!             in a table of their own: notes, places, statistics and all, but no books.
//!   .zip      the same as `library.sqlite`, with the books and covers beside it:
//!               books/Title - Author [id8].epub    named as in a sync folder (sync/layout.rs)
//!               originals/<id>.epub                before it was edited in the app
//!               versions/<id>/                     as in library/versions.rs
//!               covers/<id>.jpg
//!
//! Sign-ins and passwords are never in it, nor the plugins' code: a file from anywhere could then bring one in that was
//! never reviewed. What plugins keep is, and the app offers them again (`plugins_elsewhere`).
//!
//! The web version makes and takes the same files (src/lib/backend/web/store/backup.ts), with the same SQL.

use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, BufWriter, Read, Write},
    path::{Path, PathBuf},
};

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

use crate::export::{ask_where, shown};
use crate::library::{err, open_db, versions::BookVersion, Library, SUPPORTED};
use crate::sync::layout::{book_file_name, find_book_blob};

const CLEAN: &str = include_str!("clean.sql");
const MERGE: &str = include_str!("merge.sql");
const DATABASE: &str = "library.sqlite";
/// The page writes it in the settings, as "backup.version". Goes up when an older app could no longer take the file in.
const VERSION: i64 = 1;
/// What the page has words of its own for (src/lib/settings/backup.ts).
const NOT_ONE: &str = "not-a-backup";
const NEWER: &str = "newer-backup";

type Settings = BTreeMap<String, String>;

/// What taking a backup in came to.
#[derive(Serialize, Debug, PartialEq)]
pub struct Taken {
    /// Books that were not here before.
    books: usize,
    /// Books that are neither here nor in the file: their notes were left out.
    missing: usize,
    /// For the page to put back.
    settings: Settings,
}

/// A book in the backup, and what this device has of it.
struct Candidate {
    id: String,
    format: String,
    cover: Option<String>,
    file_at: i64,
    cover_at: i64,
    here: Option<Here>,
}
struct Here {
    format: String,
    cover: Option<String>,
    file_at: i64,
    cover_at: i64,
}

/// The names in a backup become paths: only ever such as the app gives.
fn is_book_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}
fn is_cover_of(name: &str, id: &str) -> bool {
    name.strip_prefix(id).is_some_and(|rest| rest.starts_with('.') && rest.len() <= 40 && !rest.contains("..") && rest.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.'))
}

/// Write one of the zip's files, by way of one beside it, so that a failure leaves none half written. False: it is not
/// in the zip.
fn extract(zip: &mut ZipArchive<File>, name: &str, to: &Path) -> Result<bool, String> {
    let mut from = match zip.by_name(name) {
        Ok(file) => file,
        Err(zip::result::ZipError::FileNotFound) => return Ok(false),
        Err(e) => return Err(err(e)),
    };
    fs::create_dir_all(to.parent().ok_or("No folder to write in")?).map_err(err)?;
    let part = to.with_extension("part");
    let written = File::create(&part).and_then(|mut file| io::copy(&mut from, &mut file));
    if let Err(e) = written.and_then(|_| fs::rename(&part, to)) {
        let _ = fs::remove_file(&part);
        return Err(format!("Could not read {name}: {e}"));
    }
    Ok(true)
}

impl Library {
    /// The database of a backup, written to `to`.
    fn copy_for_backup(&self, to: &Path, settings: &Settings) -> Result<(), String> {
        self.db()?.execute("VACUUM INTO ?1", [to.to_string_lossy()]).map_err(err)?;
        let mut db = Connection::open(to).map_err(err)?;
        // Deleted passwords must be gone from the file too, not only from its tables.
        db.execute_batch("PRAGMA secure_delete = ON;").map_err(err)?;
        let tx = db.transaction().map_err(err)?;
        tx.execute_batch(CLEAN).map_err(err)?;
        // Folders on this computer, whose names say who it belongs to, and the addresses of the reader's own servers.
        tx.execute("UPDATE plugins SET folder = NULL, dev_path = NULL, server = NULL", []).map_err(err)?;
        tx.execute("UPDATE books SET linked = NULL", []).map_err(err)?;
        for (key, value) in settings {
            tx.execute("INSERT INTO settings (key, value) VALUES (?1, ?2)", [key, value]).map_err(err)?;
        }
        tx.commit().map_err(err)?;
        db.execute_batch("VACUUM;").map_err(err)
    }

    /// The zip: the backup's database and the files of the books in it. One that is gone from the disk is passed over.
    fn write_zip(&self, database: &Path, out: impl Write) -> Result<(), String> {
        let mut zip = ZipWriter::new_stream(BufWriter::new(out));
        let mut add = |name: &str, path: &Path, method: CompressionMethod| -> Result<(), String> {
            let Ok(mut file) = File::open(path) else { return Ok(()) };
            let big = file.metadata().map_err(err)?.len() >= u32::MAX as u64;
            zip.start_file(name, SimpleFileOptions::default().compression_method(method).large_file(big)).map_err(err)?;
            io::copy(&mut file, &mut zip).map(|_| ()).map_err(|e| format!("Could not save the file: {e}"))
        };
        add(DATABASE, database, CompressionMethod::Deflated)?;

        let db = Connection::open(database).map_err(err)?;
        let mut q = db.prepare("SELECT id, title, author, format, cover FROM books ORDER BY id").map_err(err)?;
        let books = q
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
            .map_err(err)?
            .collect::<rusqlite::Result<Vec<(String, String, String, String, Option<String>)>>>()
            .map_err(err)?;
        // Books and pictures are compressed as they are.
        let plain = CompressionMethod::Stored;
        for (id, title, author, format, cover) in books {
            add(&format!("books/{}", book_file_name(&id, &title, &author, &format)), &self.book_file(&id, &format), plain)?;
            add(&format!("originals/{id}.{format}"), &self.original_file(&id, &format), plain)?;
            if let Some(cover) = cover {
                add(&format!("covers/{cover}"), &self.root.join("covers").join(&cover), plain)?;
            }
            let versions = self.list_versions(&id).unwrap_or_default();
            if !versions.is_empty() {
                add(&format!("versions/{id}/index.json"), &self.versions_dir(&id).join("index.json"), plain)?;
            }
            for v in versions {
                add(&format!("versions/{id}/{}.{format}", v.id), &self.version_file(&id, &v.id, &format), plain)?;
            }
        }
        zip.finish().map_err(err)?.into_inner().flush().map_err(|e| format!("Could not save the file: {e}"))
    }

    /// Take in a backup of either kind. `work`: an empty folder to work in.
    fn take_backup(&self, file: &Path, work: &Path) -> Result<Taken, String> {
        let mut start = [0; 16];
        let mut opened = File::open(file).map_err(|e| format!("Could not read the file: {e}"))?;
        opened.read_exact(&mut start).map_err(|_| NOT_ONE)?;
        let database = work.join(DATABASE);
        let mut zip = None;
        if start.starts_with(b"PK") {
            let mut archive = ZipArchive::new(File::open(file).map_err(err)?).map_err(|_| NOT_ONE)?;
            if !extract(&mut archive, DATABASE, &database)? {
                return Err(NOT_ONE.into());
            }
            zip = Some(archive);
        } else if start == *b"SQLite format 3\0" {
            fs::copy(file, &database).map_err(err)?;
        } else {
            return Err(NOT_ONE.into());
        }

        let (taken, replaced) = {
            let src = open_backup(&database)?;
            let settings = read_settings(&src)?;
            let (missing, replaced) = self.take_files(&src, zip.as_mut())?;
            // Out of WAL, so that the one file is all of it.
            src.query_row("PRAGMA journal_mode = DELETE", [], |_| Ok(())).map_err(err)?;
            (Taken { books: 0, missing, settings }, replaced)
        };
        let books = self.merge_backup(&database)?;
        for cover in replaced {
            let _ = fs::remove_file(self.root.join("covers").join(cover));
        }
        Ok(Taken { books, ..taken })
    }

    /// Put the backup's files where they belong, and leave in its database only what may be merged: see merge.sql.
    /// Returns how many books have no file anywhere, and the covers that are no longer used.
    fn take_files(&self, src: &Connection, mut zip: Option<&mut ZipArchive<File>>) -> Result<(usize, Vec<String>), String> {
        let names: Vec<String> = zip.iter().flat_map(|z| z.file_names()).filter_map(|n| n.ok()?.strip_prefix("books/").map(String::from)).collect();
        let (mut missing, mut replaced) = (0, Vec::new());
        for book in self.candidates(src)? {
            let Candidate { id, format, .. } = &book;
            let usable = is_book_id(id) && SUPPORTED.contains(&format.as_str());
            let mut taken = false;
            if let Some(zip) = zip.as_deref_mut().filter(|_| usable) {
                taken = self.take_book_files(zip, &names, &book)?;
            }
            if !usable || (book.here.is_none() && !taken) {
                missing += 1;
                src.execute("DELETE FROM books WHERE id = ?1", [id]).map_err(err)?;
                continue;
            }
            if !taken {
                src.execute("UPDATE books SET file_at = 0 WHERE id = ?1", [id]).map_err(err)?;
            }
            let wanted = book.here.as_ref().is_none_or(|h| h.cover.is_none() || book.cover_at > h.cover_at);
            let mut got = false;
            if let (Some(zip), Some(cover)) = (zip.as_deref_mut(), book.cover.as_ref().filter(|c| wanted && is_cover_of(c, id))) {
                got = extract(zip, &format!("covers/{cover}"), &self.root.join("covers").join(cover))?;
            }
            if got {
                replaced.extend(book.here.and_then(|h| h.cover).filter(|old| Some(old) != book.cover.as_ref()));
            } else {
                src.execute("UPDATE books SET cover = NULL, cover_at = 0 WHERE id = ?1", [id]).map_err(err)?;
            }
        }
        Ok((missing, replaced))
    }

    fn candidates(&self, src: &Connection) -> Result<Vec<Candidate>, String> {
        let mut q = src.prepare("SELECT id, format, cover, file_at, cover_at FROM books").map_err(err)?;
        let mut books = q
            .query_map([], |r| Ok(Candidate { id: r.get(0)?, format: r.get(1)?, cover: r.get(2)?, file_at: r.get(3)?, cover_at: r.get(4)?, here: None }))
            .map_err(err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(err)?;
        let db = self.db()?;
        for book in &mut books {
            book.here = db
                .query_row("SELECT format, cover, file_at, cover_at FROM books WHERE id = ?1", [&book.id], |r| {
                    Ok(Here { format: r.get(0)?, cover: r.get(1)?, file_at: r.get(2)?, cover_at: r.get(3)? })
                })
                .optional()
                .map_err(err)?;
        }
        Ok(books)
    }

    /// A book's file, if it is not here or was edited later than the one that is, with the original and the versions that
    /// go with it. Tells whether the file was taken.
    fn take_book_files(&self, zip: &mut ZipArchive<File>, names: &[String], book: &Candidate) -> Result<bool, String> {
        let Candidate { id, format: theirs, .. } = book;
        // The same bytes can go by two endings (md, markdown): here they keep the one they have.
        let format = book.here.as_ref().map_or(theirs, |h| &h.format);
        let (file, original) = (self.book_file(id, format), self.original_file(id, format));
        let mut taken = false;
        if book.here.as_ref().is_none_or(|h| book.file_at > h.file_at) {
            let Some(name) = find_book_blob(names, id, theirs) else { return Ok(false) };
            if !original.exists() && !extract(zip, &format!("originals/{id}.{theirs}"), &original)? && book.here.is_some() {
                fs::copy(&file, &original).map_err(err)?;
            }
            taken = extract(zip, &format!("books/{name}"), &self.own_file(id, format))?;
        }
        let index = self.versions_dir(id).join("index.json");
        let theirs_index = index.with_file_name("index.backup");
        if extract(zip, &format!("versions/{id}/index.json"), &theirs_index)? {
            let list: Vec<BookVersion> = fs::read(&theirs_index).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            let _ = fs::remove_file(&theirs_index);
            let mut all = self.load_versions(id)?;
            for v in list {
                if v.is_safe() && !all.iter().any(|mine| mine.id == v.id) && extract(zip, &format!("versions/{id}/{}.{theirs}", v.id), &self.version_file(id, &v.id, format))? {
                    all.push(v);
                }
            }
            all.sort_by_key(|v| std::cmp::Reverse(v.saved_at));
            self.store_versions(id, &all)?;
        }
        Ok(taken)
    }

    /// Put the backup's database together with the library's. All of it or nothing. Returns how many books are new.
    fn merge_backup(&self, database: &Path) -> Result<usize, String> {
        let mut db = self.db()?;
        db.execute("ATTACH ?1 AS src", [database.to_string_lossy()]).map_err(err)?;
        let merged = (|| {
            let tx = db.transaction().map_err(err)?;
            let count = || tx.query_row("SELECT COUNT(*) FROM main.books", [], |r| r.get::<_, i64>(0)).map_err(err);
            let before = count()?;
            tx.execute_batch(MERGE).map_err(err)?;
            // Were there anything in it that the library could not be read with, it would not be taken.
            self.all_books(&tx).map_err(err)?;
            let plugins = tx
                .prepare("SELECT id FROM main.plugins")
                .and_then(|mut q| q.query_map([], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<Vec<_>>>())
                .map_err(err)?;
            for id in plugins {
                crate::plugins::take_settings(&tx, &id)?;
            }
            let books = count()? - before;
            tx.commit().map_err(err)?;
            Ok(books as usize)
        })();
        let _ = db.execute("DETACH src", []);
        merged
    }
}

/// The backup's database, with the columns the app has added since. It is only a copy, but it may be from anywhere: it
/// has tables and nothing that would do something by itself.
fn open_backup(path: &Path) -> Result<Connection, String> {
    let db = Connection::open(path).map_err(err)?;
    db.execute_batch("PRAGMA trusted_schema = OFF;").map_err(err)?;
    let odd: i64 = db
        .query_row("SELECT COUNT(*) FROM sqlite_master WHERE type IN ('view', 'trigger') OR sql LIKE '%VIRTUAL%TABLE%'", [], |r| r.get(0))
        .map_err(|_| NOT_ONE)?;
    let tables: i64 = db.query_row("SELECT COUNT(*) FROM sqlite_master WHERE name IN ('books', 'settings')", [], |r| r.get(0)).map_err(err)?;
    if odd > 0 || tables != 2 {
        return Err(NOT_ONE.into());
    }
    drop(db);
    let db = open_db(path).map_err(err)?;
    db.execute_batch("PRAGMA trusted_schema = OFF;").map_err(err)?;
    Ok(db)
}

fn read_settings(src: &Connection) -> Result<Settings, String> {
    let mut q = src.prepare("SELECT key, value FROM settings").map_err(err)?;
    let settings: Settings = q.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?.collect::<rusqlite::Result<_>>().map_err(err)?;
    match settings.get("backup.version").and_then(|v| v.parse::<i64>().ok()) {
        None => Err(NOT_ONE.into()),
        Some(v) if v > VERSION => Err(NEWER.into()),
        Some(_) => Ok(settings),
    }
}

/// An empty folder to work in, gone again afterwards.
struct Work(PathBuf);
impl Work {
    fn new(app: &AppHandle) -> Result<Self, String> {
        let dir = app.path().app_cache_dir().map_err(err)?.join("backup");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).map_err(err)?;
        Ok(Self(dir))
    }
}
impl Drop for Work {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Save a backup where the reader picks: a zip with everything, or the database alone, as `name` ends. `settings`: what
/// the page keeps. Returns where it went, or None if they cancelled.
#[tauri::command]
pub async fn export_backup(app: AppHandle, window: WebviewWindow, name: String, settings: Settings) -> Result<Option<String>, String> {
    let whole = name.ends_with(".zip");
    let Some(path) = ask_where(&app, &window, &name, if whole { ("ZIP", "zip") } else { ("SQLite", "sqlite") }).await? else { return Ok(None) };
    let to = path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let lib = app.state::<Library>();
        let work = Work::new(&app)?;
        let database = work.0.join(DATABASE);
        lib.copy_for_backup(&database, &settings)?;
        let mut options = OpenOptions::new();
        options.read(false).write(true).create(true).truncate(true);
        let mut file = app.fs().open(to.clone(), options).map_err(|e| format!("Could not save the file: {e}"))?;
        let written = if whole {
            lib.write_zip(&database, &mut file)
        } else {
            File::open(&database).and_then(|mut from| io::copy(&mut from, &mut file)).map(|_| ()).map_err(|e| format!("Could not save the file: {e}"))
        };
        // Half a backup would look like one.
        if let (Err(_), FilePath::Path(half)) = (&written, &to) {
            let _ = fs::remove_file(half);
        }
        written
    })
    .await
    .map_err(err)??;
    Ok(Some(shown(&path)))
}

/// Take in a backup, by its path or (on a phone) its content:// link.
#[tauri::command]
pub async fn import_backup(app: AppHandle, path: String) -> Result<Taken, String> {
    let from: FilePath = path.parse().map_err(|_| format!("Bad file link: {path}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        let work = Work::new(&app)?;
        let file = match from {
            FilePath::Path(path) => path,
            link => {
                // Reading here and there in it takes a file of our own.
                let mut options = OpenOptions::new();
                options.read(true);
                let copy = work.0.join("picked");
                let mut picked = app.fs().open(link, options).map_err(|e| format!("Could not read the file: {e}"))?;
                File::create(&copy).and_then(|mut to| io::copy(&mut picked, &mut to)).map_err(|e| format!("Could not read the file: {e}"))?;
                copy
            }
        };
        app.state::<Library>().take_backup(&file, &work.0)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests;
