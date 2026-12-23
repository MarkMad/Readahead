//! Plugins between devices: which ones each device has, their settings, and what they keep item by item.
//!
//! This is a document of its own (`plugins.json`), merged like `state.json`: a version of the app that does not know it
//! leaves it alone. Nothing here installs or removes a plugin. It says what the other devices have, and the reader
//! decides on each one. Keys and passwords, the folder picked for a plugin, and whether it is on stay on the device.

use super::{
    config::{meta_get, meta_set},
    gdrive_oauth::random,
    layout::PLUGINS_FILE,
    state::{merge_records, TOMBSTONE_TTL_MS},
    Provider,
};
use crate::{
    library::{err, now, Library},
    plugins::{take_settings, DATA, SETTING},
};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

const VERSION: u32 = 1;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// A device says again this often that it has a plugin...
const REPEAT_MS: i64 = 30 * DAY_MS;
/// ...and one not heard from for this long (a lost phone, a browser that was emptied) no longer counts.
const DEVICE_TTL_MS: i64 = 180 * DAY_MS;
const DEVICE: &str = "sync.device";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub(super) struct PluginsState {
    version: u32,
    #[serde(default)]
    plugins: BTreeMap<String, PluginState>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub(super) struct PluginState {
    #[serde(default)]
    devices: BTreeMap<String, DeviceState>,
    #[serde(default)]
    settings: BTreeMap<String, ItemState>,
    #[serde(default)]
    items: BTreeMap<String, ItemState>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct DeviceState {
    installed: bool,
    /// The GitHub repository it was downloaded from.
    origin: Option<String>,
    updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct ItemState {
    /// JSON, as the plugin gave it; none once removed.
    value: Option<String>,
    updated_at: i64,
}

impl Default for PluginsState {
    fn default() -> Self {
        Self { version: VERSION, plugins: BTreeMap::new() }
    }
}

fn parse(bytes: &[u8]) -> Result<PluginsState, String> {
    let state: PluginsState =
        serde_json::from_slice(bytes).map_err(|e| format!("The synced plugins could not be read ({e}). They were left alone."))?;
    if state.version > VERSION {
        return Err("Your plugins were synced by a newer version of Readahead. Please update to sync them here.".into());
    }
    Ok(PluginsState { version: VERSION, ..state })
}

fn merge_items(a: &BTreeMap<String, ItemState>, b: &BTreeMap<String, ItemState>, now: i64) -> BTreeMap<String, ItemState> {
    merge_records(a, b, now, |i| (i.updated_at, i.value.clone()), |i| i.value.is_none().then_some(i.updated_at))
}

/// Whether anything still needs what is known about a plugin: a device that has it, or a change not long ago.
fn is_wanted(p: &PluginState, now: i64) -> bool {
    let changes = p.settings.values().chain(p.items.values()).map(|i| i.updated_at);
    let newest = p.devices.values().map(|d| d.updated_at).chain(changes).max().unwrap_or(0);
    p.devices.values().any(|d| d.installed) || now - newest < TOMBSTONE_TTL_MS
}

/// Per item, setting and device, the latest change wins.
fn merge(a: &PluginsState, b: &PluginsState, now: i64) -> PluginsState {
    let empty = PluginState::default();
    let ids: BTreeSet<&String> = a.plugins.keys().chain(b.plugins.keys()).collect();
    let plugins = ids
        .into_iter()
        .map(|id| {
            let (x, y) = (a.plugins.get(id).unwrap_or(&empty), b.plugins.get(id).unwrap_or(&empty));
            let mut devices = merge_records(&x.devices, &y.devices, now, |d| (d.updated_at, d.installed, d.origin.clone()), |_| None);
            devices.retain(|_, d| now - d.updated_at < DEVICE_TTL_MS);
            let merged = PluginState {
                devices,
                settings: merge_items(&x.settings, &y.settings, now),
                items: merge_items(&x.items, &y.items, now),
            };
            (id.clone(), merged)
        })
        .filter(|(_, p)| is_wanted(p, now))
        .collect();
    PluginsState { version: VERSION, plugins }
}

/// The name this device goes by among the reader's: made up, and only there to tell them apart.
fn device(db: &Connection) -> Result<String, String> {
    if let Some(id) = meta_get(db, DEVICE) {
        return Ok(id);
    }
    let id = random(12);
    meta_set(db, DEVICE, Some(&id))?;
    Ok(id)
}

/// Everything this device knows about plugins, its own list brought up to date first.
pub(super) fn read_local(db: &Connection) -> Result<PluginsState, String> {
    let (me, at) = (device(db)?, now());
    db.execute(
        "INSERT INTO plugin_devices (plugin, device, origin, installed, updated_at)
         SELECT id, ?1, origin, 1, ?2 FROM plugins WHERE true
         ON CONFLICT(plugin, device) DO UPDATE SET origin = excluded.origin, installed = 1,
             updated_at = MAX(excluded.updated_at, plugin_devices.updated_at + 1)
         WHERE plugin_devices.installed = 0 OR plugin_devices.origin IS NOT excluded.origin
             OR excluded.updated_at - plugin_devices.updated_at > ?3",
        params![me, at, REPEAT_MS],
    )
    .map_err(err)?;
    db.execute(
        "UPDATE plugin_devices SET installed = 0, updated_at = MAX(?2, updated_at + 1)
         WHERE device = ?1 AND installed = 1 AND plugin NOT IN (SELECT id FROM plugins)",
        params![me, at],
    )
    .map_err(err)?;

    let mut state = PluginsState::default();
    let mut q = db.prepare("SELECT plugin, device, origin, installed, updated_at FROM plugin_devices").map_err(err)?;
    let mut rows = q.query([]).map_err(err)?;
    while let Some(r) = rows.next().map_err(err)? {
        let has = DeviceState { origin: r.get(2).map_err(err)?, installed: r.get(3).map_err(err)?, updated_at: r.get(4).map_err(err)? };
        state.plugins.entry(r.get(0).map_err(err)?).or_default().devices.insert(r.get(1).map_err(err)?, has);
    }
    let mut q = db.prepare("SELECT plugin, kind, key, value, updated_at FROM plugin_items").map_err(err)?;
    let mut rows = q.query([]).map_err(err)?;
    while let Some(r) = rows.next().map_err(err)? {
        let plugin = state.plugins.entry(r.get(0).map_err(err)?).or_default();
        let list = if r.get::<_, String>(1).map_err(err)? == SETTING { &mut plugin.settings } else { &mut plugin.items };
        list.insert(r.get(2).map_err(err)?, ItemState { value: r.get(3).map_err(err)?, updated_at: r.get(4).map_err(err)? });
    }
    Ok(state)
}

/// Write what the merge brought. A plugin may have kept something while the sync waited for the network, so an item is
/// only replaced by a later one, and only removed if it is still as it was read (`local`).
fn apply(db: &mut Connection, local: &PluginsState, merged: &PluginsState) -> Result<(), String> {
    let tx = db.transaction().map_err(err)?;
    let empty = PluginState::default();
    for (id, p) in &merged.plugins {
        let mine = local.plugins.get(id).unwrap_or(&empty);
        for (device, d) in p.devices.iter().filter(|(k, d)| mine.devices.get(*k) != Some(d)) {
            tx.execute(
                "INSERT INTO plugin_devices (plugin, device, origin, installed, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(plugin, device) DO UPDATE SET origin = excluded.origin, installed = excluded.installed,
                     updated_at = excluded.updated_at
                 WHERE excluded.updated_at >= plugin_devices.updated_at",
                params![id, device, d.origin, d.installed, d.updated_at],
            )
            .map_err(err)?;
        }
        for (kind, new, old) in [(DATA, &p.items, &mine.items), (SETTING, &p.settings, &mine.settings)] {
            for (key, item) in new.iter().filter(|(k, i)| old.get(*k) != Some(i)) {
                tx.execute(
                    "INSERT INTO plugin_items (plugin, kind, key, value, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(plugin, kind, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                     WHERE excluded.updated_at >= plugin_items.updated_at",
                    params![id, kind, key, item.value, item.updated_at],
                )
                .map_err(err)?;
            }
        }
        if p.settings != mine.settings {
            take_settings(&tx, id)?;
        }
    }
    // What the merge has forgotten: removed long ago, or of a plugin no device has.
    for (id, mine) in &local.plugins {
        let kept = merged.plugins.get(id).unwrap_or(&empty);
        for device in mine.devices.keys().filter(|k| !kept.devices.contains_key(*k)) {
            tx.execute("DELETE FROM plugin_devices WHERE plugin = ?1 AND device = ?2", [id, device]).map_err(err)?;
        }
        for (kind, new, old) in [(DATA, &kept.items, &mine.items), (SETTING, &kept.settings, &mine.settings)] {
            for (key, item) in old.iter().filter(|(k, _)| !new.contains_key(*k)) {
                tx.execute(
                    "DELETE FROM plugin_items WHERE plugin = ?1 AND kind = ?2 AND key = ?3 AND updated_at = ?4",
                    params![id, kind, key, item.updated_at],
                )
                .map_err(err)?;
            }
        }
    }
    tx.commit().map_err(err)
}

/// Sync the plugins' document with one place.
pub(super) async fn run(lib: &Library, provider: &dyn Provider) -> Result<(), String> {
    let remote = match provider.read_root(PLUGINS_FILE).await? {
        Some(bytes) => parse(&bytes)?,
        None => PluginsState::default(),
    };
    let merged = {
        let mut db = lib.db()?;
        let local = read_local(&db)?;
        let merged = merge(&local, &remote, now());
        apply(&mut db, &local, &merged)?;
        merged
    };
    if merged != remote {
        provider.write_root(PLUGINS_FILE, serde_json::to_vec(&merged).map_err(err)?).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sync::tests::{block_on, device as library, Memory};

    fn install(lib: &Library, id: &str) {
        lib.db().unwrap().execute("INSERT INTO plugins (id, origin, added_at) VALUES (?1, 'someone/store', 1)", [id]).unwrap();
        take_settings(&lib.db().unwrap(), id).unwrap();
    }
    fn put(lib: &Library, kind: &str, key: &str, value: Option<&str>, at: i64) {
        lib.db().unwrap().execute("INSERT OR REPLACE INTO plugin_items VALUES ('Words', ?1, ?2, ?3, ?4)", params![kind, key, value, at]).unwrap();
    }
    fn items(lib: &Library) -> Vec<String> {
        let db = lib.db().unwrap();
        let mut q = db.prepare("SELECT key || '=' || value FROM plugin_items WHERE kind = 'data' AND value IS NOT NULL ORDER BY key").unwrap();
        q.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
    }
    fn settings(lib: &Library) -> String {
        lib.db().unwrap().query_row("SELECT settings FROM plugins WHERE id = 'Words'", [], |r| r.get(0)).unwrap()
    }
    fn devices(lib: &Library) -> i64 {
        lib.db().unwrap().query_row("SELECT COUNT(*) FROM plugin_devices WHERE installed = 1", [], |r| r.get(0)).unwrap()
    }
    fn sync(lib: &Library, cloud: &Memory) {
        block_on(run(lib, cloud)).unwrap();
    }

    #[test]
    fn what_each_device_saved_is_kept_and_removals_travel() {
        let (a, b, cloud) = (library("plug-a"), library("plug-b"), Memory::default());
        let t = now();
        install(&a, "Words");
        install(&b, "Words");
        put(&a, DATA, "sea", Some("1"), t);
        put(&b, DATA, "ship", Some("2"), t);
        for lib in [&a, &b, &a] {
            sync(lib, &cloud);
        }
        assert_eq!(items(&a), ["sea=1", "ship=2"]);
        assert_eq!(items(&b), ["sea=1", "ship=2"]);

        put(&a, DATA, "sea", None, t + 1);
        put(&b, DATA, "ship", Some("3"), t + 1);
        for lib in [&a, &b, &a] {
            sync(lib, &cloud);
        }
        assert_eq!(items(&a), ["ship=3"]);
        assert_eq!(items(&b), ["ship=3"]);
    }

    #[test]
    fn a_new_device_hears_of_a_plugin_and_has_its_things_once_it_is_added() {
        let (a, b, cloud) = (library("plug-new-a"), library("plug-new-b"), Memory::default());
        install(&a, "Words");
        put(&a, DATA, "sea", Some("1"), now());
        put(&a, SETTING, "big", Some("true"), now());
        sync(&a, &cloud);
        sync(&b, &cloud);
        assert_eq!(devices(&b), 1);
        let here: i64 = b.db().unwrap().query_row("SELECT COUNT(*) FROM plugins", [], |r| r.get(0)).unwrap();
        assert_eq!(here, 0, "it is not added by itself");
        install(&b, "Words");
        assert_eq!(settings(&b), r#"{"big":true}"#);
        assert_eq!(items(&b), ["sea=1"]);

        // Taken off one device, it stays on the other, with everything it kept.
        a.db().unwrap().execute("DELETE FROM plugins", []).unwrap();
        for lib in [&a, &b, &a] {
            sync(lib, &cloud);
        }
        assert_eq!(devices(&a), 1);
        assert_eq!(items(&b), ["sea=1"]);
    }

    #[test]
    fn a_setting_changed_elsewhere_is_changed_here() {
        let (a, b, cloud) = (library("plug-set-a"), library("plug-set-b"), Memory::default());
        install(&a, "Words");
        install(&b, "Words");
        b.db().unwrap().execute(r#"UPDATE plugins SET settings = '{"big":false,"token":"hush"}'"#, []).unwrap();
        put(&a, SETTING, "big", Some("true"), now());
        sync(&a, &cloud);
        sync(&b, &cloud);
        assert_eq!(settings(&b), r#"{"big":true,"token":"hush"}"#);
    }

    #[test]
    fn nothing_new_is_not_written_and_a_file_from_a_newer_app_is_left_alone() {
        let (a, cloud) = (library("plug-idle"), Memory::default());
        sync(&a, &cloud);
        assert!(block_on(cloud.read_root(PLUGINS_FILE)).unwrap().is_none(), "no plugins, no file");
        install(&a, "Words");
        let newer = br#"{"version":2,"plugins":{}}"#.to_vec();
        block_on(cloud.write_root(PLUGINS_FILE, newer.clone())).unwrap();
        assert!(block_on(run(&a, &cloud)).unwrap_err().contains("newer version"));
        assert_eq!(block_on(cloud.read_root(PLUGINS_FILE)).unwrap().unwrap(), newer);
    }

    #[test]
    fn devices_and_plugins_long_gone_are_forgotten() {
        let t = now();
        let device = |installed, at| DeviceState { installed, origin: None, updated_at: at };
        let state = |devices: Vec<(&str, DeviceState)>, item_at| PluginsState {
            version: VERSION,
            plugins: [(
                "Words".to_string(),
                PluginState {
                    devices: devices.into_iter().map(|(k, d)| (k.to_string(), d)).collect(),
                    settings: BTreeMap::new(),
                    items: [("sea".to_string(), ItemState { value: Some("1".into()), updated_at: item_at })].into(),
                },
            )]
            .into(),
        };
        let old = t - DEVICE_TTL_MS;
        let left = merge(&state(vec![("lost", device(true, old)), ("here", device(true, t))], old), &PluginsState::default(), t);
        assert_eq!(left.plugins["Words"].devices.keys().collect::<Vec<_>>(), ["here"]);
        assert_eq!(left.plugins["Words"].items.len(), 1, "an old word is still a word");
        assert!(merge(&state(vec![("lost", device(true, old))], old), &PluginsState::default(), t).plugins.is_empty());
        assert!(!merge(&state(vec![("here", device(false, t))], old), &PluginsState::default(), t).plugins.is_empty());
    }
}
