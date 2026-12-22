//! The places this device syncs with: any number of folders and WebDAV servers, and one Google Drive.
//!
//! Each holds a whole copy of the synced library, so any one of them is enough for another device, and a device
//! with two of them carries what is new in one over to the other.

use super::{
    config::{builtin_client, meta_get, meta_set, secret_clear, secret_get, CLIENT_SECRET, REFRESH_TOKEN},
    folder, gdrive, webdav, Provider,
};
use crate::library::{err, Library};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

const KEY: &str = "sync.places";
/// What the app kept when it knew only one place.
const OLD_KEYS: [&str; 5] = ["sync.provider", "sync.folder", "sync.gdrive.client_id", "sync.last", "sync.paused"];
/// There is one Google sign-in, so one Drive.
pub(super) const GDRIVE_ID: &str = "gdrive";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub id: String,
    #[serde(flatten)]
    pub kind: Kind,
    #[serde(default)]
    pub last_sync: Option<i64>,
    /// Turned off for now: still set up (signed in, folder kept), but nothing syncs with it until it is turned on again.
    #[serde(default)]
    pub paused: bool,
    /// What went wrong in the last sync with it.
    #[serde(default)]
    pub error: Option<String>,
}

/// Never holds a password or token: those are in the credential store (see `config`).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum Kind {
    Folder { path: String },
    /// `client_id` is the user's own Google client, if they use one.
    Gdrive { client_id: Option<String> },
    Webdav { url: String, user: String },
}

impl Place {
    pub fn new(id: String, kind: Kind) -> Self {
        Self { id, kind, last_sync: None, paused: false, error: None }
    }
}

pub(super) fn load(db: &Connection) -> Result<Vec<Place>, String> {
    if let Some(json) = meta_get(db, KEY) {
        return serde_json::from_str(&json).map_err(|e| format!("The sync settings could not be read ({e})"));
    }
    let kind = match meta_get(db, "sync.provider").as_deref() {
        Some("folder") => Kind::Folder { path: meta_get(db, "sync.folder").unwrap_or_default() },
        Some("gdrive") => Kind::Gdrive { client_id: meta_get(db, "sync.gdrive.client_id") },
        _ => return Ok(vec![]),
    };
    let id = if matches!(kind, Kind::Gdrive { .. }) { GDRIVE_ID } else { "folder" };
    Ok(vec![Place {
        last_sync: meta_get(db, "sync.last").and_then(|s| s.parse().ok()),
        paused: meta_get(db, "sync.paused").is_some(),
        ..Place::new(id.into(), kind)
    }])
}

pub(super) fn save(db: &Connection, places: &[Place]) -> Result<(), String> {
    meta_set(db, KEY, Some(&serde_json::to_string(places).map_err(err)?))?;
    OLD_KEYS.iter().try_for_each(|key| meta_set(db, key, None))
}

/// Add a place, or put it where the one with the same id was.
pub(super) fn put(db: &Connection, place: Place) -> Result<(), String> {
    let mut places = load(db)?;
    match places.iter_mut().find(|p| p.id == place.id) {
        Some(have) => *have = place,
        None => places.push(place),
    }
    save(db, &places)
}

/// Change the place with this id. It may be gone: disconnected while it was syncing.
pub(super) fn update(db: &Connection, id: &str, change: impl FnOnce(&mut Place)) -> Result<(), String> {
    let mut places = load(db)?;
    if let Some(place) = places.iter_mut().find(|p| p.id == id) {
        change(place);
        save(db, &places)?;
    }
    Ok(())
}

/// The name the password of a WebDAV place is stored under.
pub(super) fn webdav_password(id: &str) -> String {
    format!("webdav-password.{id}")
}

/// Forget a place and its sign-in. What it holds is left alone.
pub(super) fn forget(lib: &Library, id: &str) -> Result<(), String> {
    let mut places = load(&*lib.db()?)?;
    let Some(at) = places.iter().position(|p| p.id == id) else { return Ok(()) };
    let place = places.remove(at);
    save(&*lib.db()?, &places)?;
    match place.kind {
        Kind::Folder { .. } => {}
        Kind::Gdrive { .. } => {
            secret_clear(lib, REFRESH_TOKEN);
            secret_clear(lib, CLIENT_SECRET);
        }
        Kind::Webdav { .. } => secret_clear(lib, &webdav_password(id)),
    }
    Ok(())
}

pub(super) fn open(lib: &Library, place: &Place) -> Result<Box<dyn Provider>, String> {
    match &place.kind {
        Kind::Folder { path } => Ok(Box::new(folder::Folder::new(path.into()))),
        Kind::Gdrive { client_id } => {
            // A client of the user's own (set under Advanced) takes precedence over the built-in one.
            let (id, secret) = match client_id {
                Some(id) => (id.clone(), secret_get(lib, CLIENT_SECRET).ok_or("Google Drive is not connected")?),
                None => builtin_client().ok_or("Google Drive is not set up")?,
            };
            let token = secret_get(lib, REFRESH_TOKEN).ok_or("Google Drive is not connected")?;
            Ok(Box::new(gdrive::Drive::new(id, secret, token)))
        }
        Kind::Webdav { url, user } => {
            let url = url.parse().map_err(err)?;
            // A server without a password has none stored.
            let password = secret_get(lib, &webdav_password(&place.id)).unwrap_or_default();
            Ok(Box::new(webdav::Dav::new(&url, user, &password, &place.id)))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sync::tests::device;

    #[test]
    fn the_one_place_of_older_versions_is_carried_over() {
        let lib = device("places-old");
        let db = lib.db().unwrap();
        assert_eq!(load(&db).unwrap(), []);
        for (key, value) in [("sync.provider", "gdrive"), ("sync.last", "42"), ("sync.paused", "1")] {
            meta_set(&db, key, Some(value)).unwrap();
        }
        let old = Place {
            last_sync: Some(42),
            paused: true,
            ..Place::new(GDRIVE_ID.into(), Kind::Gdrive { client_id: None })
        };
        assert_eq!(load(&db).unwrap(), [old.clone()]);

        // Another place joins it, and the old settings are gone.
        let nas = Place::new("x1".into(), Kind::Webdav { url: "https://nas/dav/".into(), user: "me".into() });
        put(&db, nas.clone()).unwrap();
        assert_eq!(load(&db).unwrap(), [old, nas]);
        assert_eq!(meta_get(&db, "sync.provider"), None);

        // Connected again: replaced where it is, and turned on.
        let own = Place::new(GDRIVE_ID.into(), Kind::Gdrive { client_id: Some("mine".into()) });
        put(&db, own.clone()).unwrap();
        assert_eq!(load(&db).unwrap()[0], own);
        assert_eq!(load(&db).unwrap().len(), 2);
    }

    #[test]
    fn every_kind_reads_back_as_it_was_written() {
        let lib = device("places-kinds");
        let db = lib.db().unwrap();
        let all = [
            Place::new("a".into(), Kind::Folder { path: r"C:\Users\me\Dropbox".into() }),
            Place::new("b".into(), Kind::Gdrive { client_id: Some("id".into()) }),
            Place { error: Some("no".into()), ..Place::new("c".into(), Kind::Webdav { url: "http://x/".into(), user: String::new() }) },
        ];
        save(&db, &all).unwrap();
        assert_eq!(load(&db).unwrap(), all);
        // The names the settings page reads (SyncPlace in sync.svelte.ts).
        let json = serde_json::to_value(&all[1]).unwrap();
        assert_eq!((json["kind"].as_str(), json["clientId"].as_str()), (Some("gdrive"), Some("id")));
        assert!(json["lastSync"].is_null() && json["paused"] == false);

        // Disconnected while it was syncing: nothing brings it back.
        drop(db);
        forget(&lib, "a").unwrap();
        let db = lib.db().unwrap();
        update(&db, "a", |p| p.last_sync = Some(1)).unwrap();
        assert_eq!(load(&db).unwrap(), all[1..]);
    }
}
