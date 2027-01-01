//! Plugins: small programs in plain JavaScript that others write for Readahead. This is where they are kept, and the
//! only things about them that Rust does; what a plugin can do in the app is in src/lib/plugins. The whole design is
//! described in docs/plugins.md.
//!
//! A plugin's code never runs in the app's own page. It runs in a frame of its own (serve.rs) that can reach nothing
//! but the app's plugin host, which checks what the reader allowed. The three things a plugin may do outside the app,
//! talking to a website (net.rs), writing in a folder (folder.rs) and saying on Discord what is read (discord.rs), are
//! checked again here.
//!
//! Layout under the app data dir:
//!   plugins/<id>/       an installed plugin's files
//!   library.db          the `plugins` table: what the reader allowed and chose, and what the plugin keeps; and
//!                       `plugin_items` (items.rs), which other devices get too

mod cache;
#[cfg(desktop)]
mod discord;
mod folder;
mod items;
mod manifest;
mod net;
mod package;
mod serve;

use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, UNIX_EPOCH},
};

use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::library::{err, now, Library};
pub use cache::*;
#[cfg(desktop)]
pub use discord::*;
pub use folder::*;
pub use items::*;
use manifest::{is_id, Manifest};
pub use net::*;
use package::Package;
pub use serve::{guard, respond, SCHEME};
#[cfg(test)]
pub use serve::{slot, SLOTS};

/// The most a plugin may keep for itself.
const MAX_DATA: usize = 5 * 1024 * 1024;
const MAX_README: usize = 20_000;
const MAX_BANNER: usize = 500 * 1024;

/// What the app keeps about a plugin.
struct Row {
    id: String,
    enabled: bool,
    /// The permissions the reader agreed to. The plugin's own manifest may since ask for more: it does not get it.
    granted: Vec<String>,
    settings: serde_json::Value,
    /// The folder picked for it (`fs:folder`).
    folder: Option<String>,
    /// The reader's own server, by the address they typed for it (`server:own`).
    server: Option<String>,
    /// Loaded from a folder its author is working in, not installed.
    dev_path: Option<String>,
    /// The GitHub repository it was downloaded from, as `owner/name`.
    origin: Option<String>,
    /// Which of the plugins' addresses is its own (serve.rs).
    slot: char,
    /// The app was closed while it waited for this plugin.
    stuck: bool,
}

const COLUMNS: &str = "id, enabled, granted, settings, folder, dev_path, rowid, stuck, origin, server";

fn to_row(r: &rusqlite::Row) -> rusqlite::Result<Row> {
    Ok(Row {
        id: r.get(0)?,
        enabled: r.get(1)?,
        granted: serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default(),
        settings: serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_else(|_| serde_json::json!({})),
        folder: r.get(4)?,
        dev_path: r.get(5)?,
        slot: serve::slot(r.get(6)?),
        stuck: r.get(7)?,
        origin: r.get(8)?,
        server: r.get(9)?,
    })
}

fn row(db: &Connection, id: &str) -> Result<Row, String> {
    db.query_row(&format!("SELECT {COLUMNS} FROM plugins WHERE id = ?1"), [id], to_row)
        .optional()
        .map_err(err)?
        .ok_or_else(|| format!("There is no plugin called {id}"))
}

/// The plugin, if it is on and the reader allowed it `permission`.
fn allowed(db: &Connection, id: &str, permission: &str) -> Result<Row, String> {
    let row = row(db, id)?;
    if !row.enabled || !row.granted.iter().any(|p| p == permission) {
        return Err(format!("{id} may not use {permission}"));
    }
    Ok(row)
}

/// Where a plugin's files are.
fn home(root: &Path, row: &Row) -> PathBuf {
    match &row.dev_path {
        Some(path) => PathBuf::from(path),
        None => root.join("plugins").join(&row.id),
    }
}

/// One of a plugin's files.
fn read(root: &Path, row: &Row, file: &str) -> std::io::Result<Vec<u8>> {
    fs::read(home(root, row).join(file))
}

/// A plugin as the app shows and runs it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plugin {
    id: String,
    /// None when its files are gone or broken: then `error` says how.
    manifest: Option<Manifest>,
    error: Option<String>,
    enabled: bool,
    origin: Option<String>,
    granted: Vec<String>,
    settings: serde_json::Value,
    readme: String,
    banner: bool,
    folder: Option<String>,
    server: Option<String>,
    dev_path: Option<String>,
    /// Which of the plugins' addresses is its own (serve.rs).
    slot: char,
    /// The app was closed while it waited for this plugin (`plugin_busy`).
    stuck: bool,
}

fn describe(root: &Path, row: Row) -> Plugin {
    let manifest = read(root, &row, "manifest.json")
        .map_err(|e| format!("Its files could not be read: {e}"))
        .and_then(|json| Manifest::read(&json))
        .and_then(|m| if m.id == row.id { Ok(m) } else { Err(format!("Its id is now {}: load it again", m.id)) });
    let (manifest, error) = match manifest {
        Ok(m) => (Some(m), None),
        Err(e) => (None, Some(e)),
    };
    Plugin {
        manifest,
        error,
        readme: read(root, &row, "README.md").map(|b| readme(&b)).unwrap_or_default(),
        banner: home(root, &row).join("banner.png").is_file(),
        origin: row.origin,
        id: row.id,
        enabled: row.enabled,
        granted: row.granted,
        settings: row.settings,
        folder: row.folder,
        server: row.server,
        dev_path: row.dev_path,
        slot: row.slot,
        stuck: row.stuck,
    }
}

fn readme(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).chars().take(MAX_README).collect()
}

/// Every window runs the plugins for itself: each hears that something about one changed. `files`: its code did, so it
/// has to start again.
fn changed(app: &AppHandle, id: &str, files: bool) {
    let _ = app.emit("plugins-changed", serde_json::json!({ "id": id, "files": files }));
}

#[tauri::command]
pub async fn plugins_list(lib: State<'_, Library>) -> Result<Vec<Plugin>, String> {
    let rows = {
        let db = lib.db()?;
        let mut q = db.prepare(&format!("SELECT {COLUMNS} FROM plugins ORDER BY lower(id)")).map_err(err)?;
        let rows = q.query_map([], to_row).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
        rows
    };
    Ok(rows.into_iter().map(|r| describe(&lib.root, r)).collect())
}

/// Where a plugin is added from.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Source {
    /// A .zip, by its path or (on a phone) its content:// link.
    Zip { path: String },
    /// A folder its author is working in: used where it is, and never written to.
    Folder { path: String },
    /// One the page downloaded from GitHub (src/lib/plugins/github.ts): the .zip itself in base64, and the repository.
    Github { zip: String, repo: String },
}

fn open(app: &AppHandle, source: &Source) -> Result<Package, String> {
    match source {
        Source::Zip { path } => {
            use tauri_plugin_fs::{FilePath, FsExt};
            let file: FilePath = path.parse().map_err(|_| format!("Bad file link: {path}"))?;
            let bytes = app.fs().read(file).map_err(|e| format!("Could not read the file: {e}"))?;
            Package::from_zip(&bytes)
        }
        Source::Folder { path } => Package::from_folder(Path::new(path)),
        Source::Github { zip, .. } => Package::from_zip(&STANDARD.decode(zip).map_err(err)?),
    }
}

/// What a plugin says about itself, to show before it is added.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    manifest: Manifest,
    readme: String,
    /// Its picture, as a data: address.
    banner: Option<String>,
    /// The version it would replace.
    installed: Option<String>,
    /// What the reader allowed that version.
    granted: Vec<String>,
}

fn banner(files: &std::collections::BTreeMap<String, Vec<u8>>) -> Option<String> {
    let png = files.get("banner.png").filter(|b| b.len() <= MAX_BANNER && b.starts_with(b"\x89PNG"))?;
    Some(format!("data:image/png;base64,{}", STANDARD.encode(png)))
}

#[tauri::command]
pub async fn plugin_inspect(app: AppHandle, lib: State<'_, Library>, source: Source) -> Result<Offer, String> {
    let package = open(&app, &source)?;
    let old = row(&*lib.db()?, &package.manifest.id).ok();
    Ok(Offer {
        readme: package.files.get("README.md").map(|b| readme(b)).unwrap_or_default(),
        banner: banner(&package.files),
        granted: old.as_ref().map(|r| r.granted.clone()).unwrap_or_default(),
        installed: old.and_then(|r| describe(&lib.root, r).manifest).map(|m| m.version),
        manifest: package.manifest,
    })
}

/// The permissions a plugin gets: what it asks for, all of which the reader must have been shown.
fn agreed(manifest: &Manifest, shown: &[String]) -> Result<String, String> {
    if manifest.permissions.iter().any(|p| !shown.contains(p)) {
        return Err("The plugin changed what it asks for. Look at it again before allowing it".into());
    }
    serde_json::to_string(&manifest.permissions).map_err(err)
}

/// Add a plugin, or replace the one with its id: its settings and data stay. `permissions` are the ones the reader
/// was shown and agreed to.
#[tauri::command]
pub async fn plugin_install(
    app: AppHandle,
    lib: State<'_, Library>,
    source: Source,
    permissions: Vec<String>,
) -> Result<String, String> {
    let package = open(&app, &source)?;
    let granted = agreed(&package.manifest, &permissions)?;
    let id = package.manifest.id.clone();
    let dev_path = match &source {
        Source::Folder { path } => Some(path.clone()),
        Source::Zip { .. } | Source::Github { .. } => {
            package.write_to(&lib.root.join("plugins").join(&id))?;
            None
        }
    };
    let origin = match source {
        Source::Github { repo, .. } => Some(repo),
        _ => None,
    };
    lib.db()?
        .execute(
            "INSERT INTO plugins (id, enabled, granted, dev_path, origin, added_at) VALUES (?1, 1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET enabled = 1, granted = excluded.granted, dev_path = excluded.dev_path,
                 origin = excluded.origin, stuck = 0",
            params![id, granted, dev_path, origin, now()],
        )
        .map_err(err)?;
    take_settings(&*lib.db()?, &id)?;
    changed(&app, &id, true);
    Ok(id)
}

/// Agree to what a plugin asks for now: one loaded from a folder, whose author added a permission.
#[tauri::command]
pub async fn plugin_agree(app: AppHandle, lib: State<'_, Library>, id: String, permissions: Vec<String>) -> Result<(), String> {
    let row = row(&*lib.db()?, &id)?;
    let plugin = describe(&lib.root, row);
    let granted = agreed(&plugin.manifest.ok_or(plugin.error.unwrap_or_default())?, &permissions)?;
    lib.db()?.execute("UPDATE plugins SET granted = ?2, enabled = 1 WHERE id = ?1", params![id, granted]).map_err(err)?;
    changed(&app, &id, false);
    Ok(())
}

/// Remove a plugin with its settings and what it kept (`everywhere`: items.rs, `forget`). A folder it was loaded from is
/// its author's, and stays.
#[tauri::command]
pub async fn plugin_remove(app: AppHandle, lib: State<'_, Library>, id: String, everywhere: bool) -> Result<(), String> {
    // The id becomes a path: only ever one the app gave out.
    if !is_id(&id) {
        return Err(format!("There is no plugin called {id} to remove"));
    }
    {
        let db = lib.db()?;
        db.execute("DELETE FROM plugins WHERE id = ?1", [&id]).map_err(err)?;
        forget(&db, &id, everywhere)?;
    }
    // It is gone from the list, whether or not its files could be deleted.
    changed(&app, &id, false);
    let files = lib.root.join("plugins").join(&id);
    if files.exists() {
        fs::remove_dir_all(files).map_err(err)?;
    }
    cache::remove_cache(&lib.root, &id);
    Ok(())
}

#[tauri::command]
pub async fn plugin_set_enabled(app: AppHandle, lib: State<'_, Library>, id: String, enabled: bool) -> Result<(), String> {
    lib.db()?.execute("UPDATE plugins SET enabled = ?2, stuck = 0 WHERE id = ?1", params![id, enabled]).map_err(err)?;
    changed(&app, &id, false);
    Ok(())
}

/// How long a plugin may take before it is written down.
const BUSY: Duration = Duration::from_secs(1);

/// The app waits for a plugin, or no longer does. On a phone all of the app's pages are in one process, so a plugin stuck
/// in a loop takes the page with it, and the reader can only close the app. This side goes on, and writes down which
/// plugin it was, so that it is not started again by itself. (The page's own storage is not on the disk in time.)
#[tauri::command]
pub fn plugin_busy(app: AppHandle, id: String, busy: bool) {
    /// Goes up with each call, by plugin: only the last one counts.
    static TURNS: Mutex<BTreeMap<String, u64>> = Mutex::new(BTreeMap::new());
    let turn = {
        let mut turns = TURNS.lock().unwrap_or_else(|e| e.into_inner());
        let turn = turns.entry(id.clone()).or_default();
        *turn += 1;
        *turn
    };
    tauri::async_runtime::spawn(async move {
        if busy {
            tokio::time::sleep(BUSY).await;
        }
        let turns = TURNS.lock().unwrap_or_else(|e| e.into_inner());
        if turns.get(&id) == Some(&turn) {
            if let Err(e) = app.state::<Library>().db().and_then(|db| set_stuck(&db, &id, busy)) {
                eprintln!("plugin {id}: {e}");
            }
        }
    });
}

fn set_stuck(db: &Connection, id: &str, stuck: bool) -> Result<(), String> {
    db.execute("UPDATE plugins SET stuck = ?2 WHERE id = ?1 AND stuck <> ?2", params![id, stuck]).map(|_| ()).map_err(err)
}

/// What the plugin kept for itself on this device, as the JSON it gave.
#[tauri::command]
pub async fn plugin_data(lib: State<'_, Library>, id: String) -> Result<serde_json::Value, String> {
    let json: String = lib.db()?.query_row("SELECT data FROM plugins WHERE id = ?1", [&id], |r| r.get(0)).map_err(err)?;
    serde_json::from_str(&json).map_err(err)
}

#[tauri::command]
pub async fn plugin_save_data(lib: State<'_, Library>, id: String, data: serde_json::Value) -> Result<(), String> {
    let json = serde_json::to_string(&data).map_err(err)?;
    if json.len() > MAX_DATA {
        return Err(format!("A plugin can keep up to {} MB", MAX_DATA / 1024 / 1024));
    }
    lib.db()?.execute("UPDATE plugins SET data = ?2 WHERE id = ?1", params![id, json]).map_err(err)?;
    Ok(())
}

/// Something that changes whenever a file of a plugin loaded from a folder does, so the app can start it again.
#[tauri::command]
pub async fn plugin_stamp(lib: State<'_, Library>, id: String) -> Result<String, String> {
    let row = row(&*lib.db()?, &id)?;
    let files = package::files_in(&home(&lib.root, &row))?;
    let newest = files
        .iter()
        .filter_map(|(_, file)| fs::metadata(file).and_then(|m| m.modified()).ok())
        .filter_map(|at| at.duration_since(UNIX_EPOCH).ok())
        .max()
        .unwrap_or_default();
    Ok(format!("{}-{}", files.len(), newest.as_millis()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use package::tests::{temp, MANIFEST};

    pub fn library(name: &str) -> Library {
        Library::open(temp(name)).unwrap()
    }

    fn add(lib: &Library, id: &str, granted: &str, enabled: bool) {
        lib.db()
            .unwrap()
            .execute("INSERT INTO plugins (id, enabled, granted, added_at) VALUES (?1, ?2, ?3, 0)", params![id, enabled, granted])
            .unwrap();
    }

    #[test]
    fn a_plugin_gets_only_what_was_allowed_and_only_while_on() {
        let lib = library("allowed");
        add(&lib, "On", r#"["fs:folder"]"#, true);
        add(&lib, "Off", r#"["fs:folder"]"#, false);
        let db = lib.db().unwrap();
        assert!(allowed(&db, "On", "fs:folder").is_ok());
        assert!(allowed(&db, "On", "library:read").is_err());
        assert!(allowed(&db, "Off", "fs:folder").is_err());
        assert!(allowed(&db, "Nobody", "fs:folder").is_err());
    }

    #[test]
    fn one_from_github_is_the_zip_it_came_as() {
        let source: Source = serde_json::from_value(serde_json::json!({
            "kind": "github",
            "zip": STANDARD.encode(package::tests::zip(&[("manifest.json", MANIFEST), ("main.js", "")])),
            "repo": "someone/plugin",
        }))
        .unwrap();
        let Source::Github { zip, repo } = source else { panic!("another kind") };
        assert_eq!(repo, "someone/plugin");
        assert_eq!(Package::from_zip(&STANDARD.decode(zip).unwrap()).unwrap().manifest.id, "MyPlugin");
    }

    #[test]
    fn a_stuck_plugin_is_remembered_until_it_has_run() {
        let lib = library("stuck");
        add(&lib, "MyPlugin", "[]", true);
        let is_stuck = || row(&lib.db().unwrap(), "MyPlugin").unwrap().stuck;
        assert!(!is_stuck());
        set_stuck(&lib.db().unwrap(), "MyPlugin", true).unwrap();
        assert!(is_stuck());
        set_stuck(&lib.db().unwrap(), "MyPlugin", false).unwrap();
        assert!(!is_stuck());
    }

    #[test]
    fn asking_for_more_than_was_shown_is_refused() {
        let m = Manifest::read(br#"{ "id": "MyPlugin", "name": "A", "version": "1.0.0", "permissions": ["library:read", "fs:folder"] }"#).unwrap();
        assert!(agreed(&m, &["library:read".into()]).is_err());
        assert_eq!(agreed(&m, &["fs:folder".into(), "library:read".into()]).unwrap(), r#"["library:read","fs:folder"]"#);
    }

    #[test]
    fn a_broken_plugin_is_listed_with_what_is_wrong() {
        let lib = library("broken");
        add(&lib, "MyPlugin", "[]", true);
        let describe_it = || describe(&lib.root, row(&lib.db().unwrap(), "MyPlugin").unwrap());
        assert!(describe_it().error.unwrap().contains("could not be read"));
        let home = lib.root.join("plugins/MyPlugin");
        fs::create_dir_all(&home).unwrap();
        fs::write(home.join("manifest.json"), MANIFEST.replace("MyPlugin", "Other")).unwrap();
        assert!(describe_it().error.unwrap().contains("Other"));
        fs::write(home.join("manifest.json"), MANIFEST).unwrap();
        assert!(describe_it().error.is_none());
    }
}
