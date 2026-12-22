//! Sync provider settings and credential storage.

use crate::library::{err, Library};
use rusqlite::{params, Connection, OptionalExtension};

#[cfg(desktop)]
// A development build keeps its own sign-in, so disconnecting it leaves the real app's alone.
const KEYRING_SERVICE: &str = if cfg!(debug_assertions) {
    "dev.readahead.app.dev"
} else {
    "dev.readahead.app"
};

pub(super) const REFRESH_TOKEN: &str = "gdrive-refresh-token";
pub(super) const CLIENT_SECRET: &str = "gdrive-client-secret";

pub(super) fn meta_get(db: &Connection, key: &str) -> Option<String> {
    db.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
        .optional()
        .ok()
        .flatten()
}

pub(super) fn meta_set(db: &Connection, key: &str, value: Option<&str>) -> Result<(), String> {
    match value {
        Some(v) => db.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, v],
        ),
        None => db.execute("DELETE FROM meta WHERE key = ?1", [key]),
    }
    .map(|_| ())
    .map_err(err)
}

/// Secrets (the Google refresh token and client secret, WebDAV passwords) go to the OS credential store on a
/// computer. Phones have no such store the app can reach, so there they are kept in the
/// app's private database (which other apps cannot read).
#[cfg(desktop)]
pub(super) fn secret_get(_lib: &Library, name: &str) -> Option<String> {
    keyring::Entry::new(KEYRING_SERVICE, name).ok()?.get_password().ok()
}

#[cfg(desktop)]
pub(super) fn secret_set(_lib: &Library, name: &str, value: &str) -> Result<(), String> {
    keyring::Entry::new(KEYRING_SERVICE, name)
        .map_err(err)?
        .set_password(value)
        .map_err(|e| format!("Could not save to the system credential store: {e}"))
}

#[cfg(desktop)]
pub(super) fn secret_clear(_lib: &Library, name: &str) {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, name) {
        let _ = entry.delete_credential();
    }
}

#[cfg(mobile)]
pub(super) fn secret_get(lib: &Library, name: &str) -> Option<String> {
    let db = lib.db.lock().ok()?;
    meta_get(&db, &format!("secret.{name}"))
}

#[cfg(mobile)]
pub(super) fn secret_set(lib: &Library, name: &str, value: &str) -> Result<(), String> {
    let db = lib.db()?;
    meta_set(&db, &format!("secret.{name}"), Some(value))
}

#[cfg(mobile)]
pub(super) fn secret_clear(lib: &Library, name: &str) {
    if let Ok(db) = lib.db.lock() {
        let _ = meta_set(&db, &format!("secret.{name}"), None);
    }
}

/// The Google OAuth client built into this release, if there is one.
pub(super) fn builtin_client() -> Option<(String, String)> {
    let id = option_env!("READAHEAD_GOOGLE_CLIENT_ID")?;
    let secret = option_env!("READAHEAD_GOOGLE_CLIENT_SECRET")?;
    (!id.is_empty() && !secret.is_empty()).then(|| (id.to_string(), secret.to_string()))
}
