//! What a plugin keeps item by item, and the settings chosen for it: each with the time it changed, so that syncing
//! (sync/plugins.rs) can put two devices' changes together. What it keeps as one piece (`plugin_save_data`) stays here.

use super::{changed, describe, row, MAX_DATA};
use crate::library::{err, now, Library};
use rusqlite::{params, Connection};
use serde_json::{Map, Value};
use tauri::{AppHandle, State};

pub(crate) const DATA: &str = "data";
pub(crate) const SETTING: &str = "setting";
const MAX_KEY: usize = 200;
/// Counted for each item on top of its key and value, so that a plugin cannot keep millions of empty ones.
const EACH: usize = 50;

/// Keep one item, or with no `value` remember that it was removed. The new time is always later than the one it had,
/// whatever this device's clock says: the reader's last change is the one that counts.
fn put(db: &Connection, plugin: &str, kind: &str, key: &str, value: Option<&str>) -> Result<(), String> {
    match value {
        Some(_) => db.execute(
            "INSERT INTO plugin_items (plugin, kind, key, value, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(plugin, kind, key) DO UPDATE SET value = excluded.value,
                 updated_at = MAX(excluded.updated_at, plugin_items.updated_at + 1)
             WHERE plugin_items.value IS NOT excluded.value",
            params![plugin, kind, key, value, now()],
        ),
        None => db.execute(
            "UPDATE plugin_items SET value = NULL, updated_at = MAX(?4, updated_at + 1)
             WHERE plugin = ?1 AND kind = ?2 AND key = ?3 AND value IS NOT NULL",
            params![plugin, kind, key, now()],
        ),
    }
    .map(|_| ())
    .map_err(err)
}

pub(super) fn list(db: &Connection, plugin: &str, kind: &str) -> Result<Map<String, Value>, String> {
    let mut q = db
        .prepare("SELECT key, value FROM plugin_items WHERE plugin = ?1 AND kind = ?2 AND value IS NOT NULL ORDER BY key")
        .map_err(err)?;
    let rows = q
        .query_map([plugin, kind], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    // One that is not JSON came from somewhere else: leave it out rather than lose the rest.
    Ok(rows.into_iter().filter_map(|(k, v)| Some((k, serde_json::from_str(&v).ok()?))).collect())
}

/// Another text whenever one of the plugin's items was added, changed or removed, here or by a sync.
fn stamp(db: &Connection, plugin: &str) -> Result<String, String> {
    db.query_row(
        "SELECT COUNT(*) || '/' || COALESCE(SUM(updated_at), 0) FROM plugin_items WHERE plugin = ?1 AND kind = ?2 AND value IS NOT NULL",
        [plugin, DATA],
        |r| r.get(0),
    )
    .map_err(err)
}

fn set(db: &Connection, plugin: &str, key: &str, value: Option<Value>) -> Result<(), String> {
    row(db, plugin)?;
    if key.is_empty() || key.chars().count() > MAX_KEY {
        return Err(format!("The key of an item has 1 to {MAX_KEY} characters"));
    }
    let json = value.map(|v| serde_json::to_string(&v)).transpose().map_err(err)?;
    if let Some(json) = &json {
        let others: i64 = db
            .query_row(
                "SELECT COALESCE(SUM(LENGTH(CAST(key AS BLOB)) + LENGTH(CAST(value AS BLOB)) + ?4), 0) FROM plugin_items
                 WHERE plugin = ?1 AND kind = ?2 AND key <> ?3 AND value IS NOT NULL",
                params![plugin, DATA, key, EACH as i64],
                |r| r.get(0),
            )
            .map_err(err)?;
        if others as usize + key.len() + json.len() + EACH > MAX_DATA {
            return Err(format!("A plugin can keep up to {} MB", MAX_DATA / 1024 / 1024));
        }
    }
    put(db, plugin, DATA, key, json.as_deref())
}

/// Keep the settings that were changed from `old` (or the plugin's own) to `new`. `own`: what each is unless chosen,
/// for the ones that may leave this device: a key or a password never does.
pub(super) fn note_settings(db: &Connection, plugin: &str, own: &Map<String, Value>, old: &Value, new: &Map<String, Value>) -> Result<(), String> {
    for (key, default) in own {
        if let Some(value) = new.get(key).filter(|v| !same(v, old.get(key).unwrap_or(default))) {
            put(db, plugin, SETTING, key, Some(&value.to_string()))?;
        }
    }
    Ok(())
}

/// 1 and 1.0 are the same number to the page.
fn same(a: &Value, b: &Value) -> bool {
    a == b || a.as_f64().is_some_and(|x| b.as_f64() == Some(x))
}

/// Put the settings that came from the reader's other devices in the plugin's own, if it is here. And what it kept in one
/// piece, if that waits for it since a backup was taken in (backup/merge.sql) and it has nothing of the kind yet.
pub(crate) fn take_settings(db: &Connection, plugin: &str) -> Result<(), String> {
    let theirs = list(db, plugin, SETTING)?;
    let Ok(row) = row(db, plugin) else { return Ok(()) };
    let waiting = format!("backup.plugin.{plugin}");
    db.execute(
        "UPDATE plugins SET data = m.value FROM meta m WHERE plugins.id = ?1 AND plugins.data = 'null' AND m.key = ?2",
        [plugin, &waiting],
    )
    .map_err(err)?;
    db.execute("DELETE FROM meta WHERE key = ?1", [waiting]).map_err(err)?;
    if theirs.is_empty() {
        return Ok(());
    }
    let mut settings = row.settings.as_object().cloned().unwrap_or_default();
    settings.extend(theirs);
    let json = serde_json::to_string(&settings).map_err(err)?;
    db.execute("UPDATE plugins SET settings = ?2 WHERE id = ?1", params![plugin, json]).map_err(err)?;
    Ok(())
}

/// Forget what a removed plugin kept. With sync on it stays: other devices may use it, and adding it again brings it
/// back. Unless it is to be gone `everywhere`: then it is remembered as removed, which the next sync tells the others.
pub(super) fn forget(db: &Connection, plugin: &str, everywhere: bool) -> Result<(), String> {
    if crate::sync::is_set_up(db) {
        if everywhere {
            db.execute(
                "UPDATE plugin_items SET value = NULL, updated_at = MAX(?2, updated_at + 1) WHERE plugin = ?1 AND value IS NOT NULL",
                params![plugin, now()],
            )
            .map_err(err)?;
        }
        return Ok(());
    }
    db.execute("DELETE FROM plugin_items WHERE plugin = ?1", [plugin]).map_err(err)?;
    db.execute("DELETE FROM plugin_devices WHERE plugin = ?1", [plugin]).map_err(err)?;
    Ok(())
}

/// Everything the plugin keeps item by item, by key.
#[tauri::command]
pub async fn plugin_items(lib: State<'_, Library>, id: String) -> Result<Map<String, Value>, String> {
    list(&*lib.db()?, &id, DATA)
}

/// Whether the plugin's items changed, for the app to know without reading them all (docs/plugins.md, "Signs").
#[tauri::command]
pub async fn plugin_items_stamp(lib: State<'_, Library>, id: String) -> Result<String, String> {
    stamp(&*lib.db()?, &id)
}

/// Keep one item, or remove it when `value` is null.
#[tauri::command]
pub async fn plugin_set_item(lib: State<'_, Library>, id: String, key: String, value: Option<Value>) -> Result<(), String> {
    set(&*lib.db()?, &id, &key, value)
}

/// Keep the plugin's settings: every value, by its key.
#[tauri::command]
pub async fn plugin_save_settings(app: AppHandle, lib: State<'_, Library>, id: String, settings: Map<String, Value>) -> Result<(), String> {
    let json = serde_json::to_string(&settings).map_err(err)?;
    if json.len() > MAX_DATA {
        return Err("That is too much to keep".into());
    }
    let row = row(&*lib.db()?, &id)?;
    let old = row.settings.clone();
    let own = describe(&lib.root, row).manifest.map(|m| m.shared_settings()).unwrap_or_default();
    {
        let db = lib.db()?;
        note_settings(&db, &id, &own, &old, &settings)?;
        db.execute("UPDATE plugins SET settings = ?2 WHERE id = ?1", params![id, json]).map_err(err)?;
    }
    changed(&app, &id, false);
    Ok(())
}

/// A plugin another of the reader's devices has and this one does not.
#[derive(serde::Serialize)]
pub struct Elsewhere {
    id: String,
    /// The GitHub repository it was downloaded from there.
    origin: String,
}

#[tauri::command]
pub async fn plugins_elsewhere(lib: State<'_, Library>) -> Result<Vec<Elsewhere>, String> {
    let db = lib.db()?;
    let mut q = db
        .prepare(
            "SELECT DISTINCT plugin, origin FROM plugin_devices
             WHERE installed = 1 AND origin IS NOT NULL AND plugin NOT IN (SELECT id FROM plugins) ORDER BY plugin",
        )
        .map_err(err)?;
    let rows = q.query_map([], |r| Ok(Elsewhere { id: r.get(0)?, origin: r.get(1)? })).map_err(err)?;
    rows.collect::<Result<_, _>>().map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::{manifest::Manifest, tests::library};
    use serde_json::json;

    fn add(db: &Connection, id: &str) {
        db.execute("INSERT INTO plugins (id, added_at) VALUES (?1, 0)", [id]).unwrap();
    }

    #[test]
    fn items_are_kept_one_by_one() {
        let lib = library("items");
        let db = lib.db().unwrap();
        assert!(set(&db, "MyPlugin", "a", Some(json!(1))).is_err(), "it is not here");
        add(&db, "MyPlugin");
        set(&db, "MyPlugin", "a", Some(json!({ "n": 1 }))).unwrap();
        set(&db, "MyPlugin", "b", Some(json!("two"))).unwrap();
        set(&db, "MyPlugin", "a", None).unwrap();
        set(&db, "MyPlugin", "never there", None).unwrap();
        assert_eq!(Value::from(list(&db, "MyPlugin", DATA).unwrap()), json!({ "b": "two" }));
        let gone: i64 = db.query_row("SELECT COUNT(*) FROM plugin_items WHERE value IS NULL", [], |r| r.get(0)).unwrap();
        assert_eq!(gone, 1);
        assert!(set(&db, "MyPlugin", "", Some(json!(1))).is_err());
        assert!(set(&db, "MyPlugin", "big", Some(json!("x".repeat(MAX_DATA)))).is_err());
    }

    #[test]
    fn the_stamp_is_another_after_every_change() {
        let lib = library("items-stamp");
        let db = lib.db().unwrap();
        add(&db, "MyPlugin");
        let mut seen = vec![stamp(&db, "MyPlugin").unwrap()];
        for (key, value) in [("a", Some(json!(1))), ("b", Some(json!(1))), ("a", Some(json!(2))), ("b", None)] {
            set(&db, "MyPlugin", key, value).unwrap();
            let now = stamp(&db, "MyPlugin").unwrap();
            assert!(!seen.contains(&now), "{key}: {now}");
            seen.push(now);
        }
        put(&db, "MyPlugin", SETTING, "size", Some("2")).unwrap();
        set(&db, "MyPlugin", "a", Some(json!(2))).unwrap();
        assert_eq!(seen.last(), Some(&stamp(&db, "MyPlugin").unwrap()), "a setting and the same value are no change");
    }

    #[test]
    fn a_change_is_later_than_the_one_before_whatever_the_clock_says() {
        let lib = library("items-clock");
        let db = lib.db().unwrap();
        let ahead = now() + 1_000_000;
        db.execute("INSERT INTO plugin_items VALUES ('P', 'data', 'k', '1', ?1)", [ahead]).unwrap();
        let at = || db.query_row("SELECT updated_at FROM plugin_items", [], |r| r.get::<_, i64>(0)).unwrap();
        put(&db, "P", DATA, "k", Some("1")).unwrap();
        assert_eq!(at(), ahead, "the same value is no change");
        put(&db, "P", DATA, "k", Some("2")).unwrap();
        assert_eq!(at(), ahead + 1);
        put(&db, "P", DATA, "k", None).unwrap();
        assert_eq!(at(), ahead + 2);
    }

    #[test]
    fn what_a_removed_plugin_kept_goes_unless_it_syncs_and_then_only_if_asked() {
        let lib = library("items-forget");
        let db = lib.db().unwrap();
        let fill = || {
            db.execute("DELETE FROM plugin_items", []).unwrap();
            put(&db, "MyPlugin", DATA, "a", Some("1")).unwrap();
            put(&db, "MyPlugin", SETTING, "size", Some("2")).unwrap();
            put(&db, "Another", DATA, "a", Some("1")).unwrap();
        };
        let count = |what: &str| db.query_row(&format!("SELECT COUNT(*) FROM plugin_items WHERE {what}"), [], |r| r.get::<_, i64>(0)).unwrap();
        fill();
        forget(&db, "MyPlugin", false).unwrap();
        assert_eq!((count("plugin = 'MyPlugin'"), count("plugin = 'Another'")), (0, 1));

        db.execute("INSERT INTO meta (key, value) VALUES ('sync.provider', 'gdrive')", []).unwrap();
        assert!(crate::sync::is_set_up(&db));
        fill();
        forget(&db, "MyPlugin", false).unwrap();
        assert_eq!(count("plugin = 'MyPlugin' AND value IS NOT NULL"), 2, "for the other devices");
        forget(&db, "MyPlugin", true).unwrap();
        assert_eq!(count("plugin = 'MyPlugin' AND value IS NULL"), 2, "removed, and remembered as such");
        assert_eq!(count("plugin = 'Another' AND value IS NOT NULL"), 1);
    }

    #[test]
    fn only_settings_that_were_changed_are_noted_and_never_a_secret() {
        let lib = library("items-settings");
        let db = lib.db().unwrap();
        add(&db, "MyPlugin");
        let own = Manifest::read(
            br#"{ "id": "MyPlugin", "name": "A", "version": "1.0.0", "settings": [
                { "key": "size", "name": "Size", "type": "number", "default": 2, "min": 1, "max": 9 },
                { "key": "on", "name": "On", "type": "toggle" },
                { "key": "token", "name": "Token", "type": "text", "secret": true } ] }"#,
        )
        .unwrap()
        .shared_settings();
        let new = json!({ "size": 2, "on": true, "token": "hush" });
        note_settings(&db, "MyPlugin", &own, &json!({}), new.as_object().unwrap()).unwrap();
        assert_eq!(Value::from(list(&db, "MyPlugin", SETTING).unwrap()), json!({ "on": true }));

        db.execute("UPDATE plugins SET settings = '{\"on\":false,\"token\":\"hush\"}'", []).unwrap();
        take_settings(&db, "MyPlugin").unwrap();
        assert_eq!(row(&db, "MyPlugin").unwrap().settings, json!({ "on": true, "token": "hush" }));
    }
}
