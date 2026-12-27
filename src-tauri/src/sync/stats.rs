//! Reading statistics between devices, in a document of their own (`stats.json`), merged like `plugins.json`: a version of
//! the app that does not know it leaves it alone. Books that do not sync have their sessions left out of it.

use super::{
    layout::STATS_FILE,
    state::merge_records,
    Provider,
};
use crate::{
    library::{err, now, Library},
    stats::{clear, cleared_at, from_row, syncs, Session, COLUMNS},
};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const VERSION: u32 = 1;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct StatsState {
    version: u32,
    /// Everything that began up to this time was cleared.
    #[serde(default)]
    cleared_at: i64,
    #[serde(default)]
    sessions: BTreeMap<String, SessionState>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct SessionState {
    started_at: i64,
    updated_at: i64,
    /// None once deleted.
    session: Option<Session>,
}

impl Default for StatsState {
    fn default() -> Self {
        Self { version: VERSION, cleared_at: 0, sessions: BTreeMap::new() }
    }
}

fn parse(bytes: &[u8]) -> Result<StatsState, String> {
    #[derive(Deserialize)]
    struct Marked {
        version: u32,
    }
    let broken = |e| format!("The synced statistics could not be read ({e}). They were left alone.");
    // The version first: a newer document may not be readable otherwise.
    if serde_json::from_slice::<Marked>(bytes).map_err(broken)?.version > VERSION {
        return Err("Your statistics were synced by a newer version of Readahead. Please update to sync them here.".into());
    }
    let state: StatsState = serde_json::from_slice(bytes).map_err(broken)?;
    Ok(StatsState { version: VERSION, ..state })
}

/// Per session, the latest change wins; what was cleared on either side is gone. `left`: books taken out of sync.
fn merge(a: &StatsState, b: &StatsState, now: i64, left: &dyn Fn(&str) -> bool) -> StatsState {
    let cleared_at = a.cleared_at.max(b.cleared_at);
    let mut sessions = merge_records(
        &a.sessions,
        &b.sessions,
        now,
        |s| (s.updated_at, s.session.is_none(), s.session.as_ref().map(|x| x.seconds)),
        |s| s.session.is_none().then_some(s.updated_at),
    );
    sessions.retain(|_, s| s.started_at > cleared_at && s.session.as_ref().is_none_or(|x| !left(&x.book_id)));
    StatsState { version: VERSION, cleared_at, sessions }
}

/// What this device has to tell. None of it is about a book that does not sync, not even once that is removed (`private`).
pub(super) fn read_local(db: &Connection) -> Result<StatsState, String> {
    let mut state = StatsState { cleared_at: cleared_at(db), ..Default::default() };
    let mut q = db
        .prepare(&format!(
            "SELECT {COLUMNS}, deleted, updated_at FROM reading_sessions
             WHERE private = 0 AND book_id NOT IN (SELECT id FROM books WHERE sync_enabled = 0)"
        ))
        .map_err(err)?;
    let mut rows = q.query([]).map_err(err)?;
    while let Some(r) = rows.next().map_err(err)? {
        let session = from_row(r).map_err(err)?;
        let deleted: bool = r.get(13).map_err(err)?;
        let one = SessionState {
            started_at: session.started_at,
            updated_at: r.get(14).map_err(err)?,
            session: Some(session.clone()).filter(|_| !deleted),
        };
        state.sessions.insert(session.id, one);
    }
    Ok(state)
}

/// Write what the merge brought. A session may have grown while the sync waited for the network, so one is only replaced
/// by a later one.
fn apply(db: &mut Connection, local: &StatsState, merged: &StatsState, left: &dyn Fn(&str) -> bool) -> Result<(), String> {
    let tx = db.transaction().map_err(err)?;
    if merged.cleared_at > cleared_at(&tx) {
        clear(&tx, merged.cleared_at)?;
    }
    for (id, s) in merged.sessions.iter().filter(|(k, s)| local.sessions.get(*k) != Some(s)) {
        let x = s.session.as_ref();
        tx.execute(
            "INSERT INTO reading_sessions (id, book_id, title, author, mode, started_at, ended_at, seconds, words, pages,
                 from_at, to_at, utc_offset, deleted, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
             ON CONFLICT(id) DO UPDATE SET book_id = excluded.book_id, title = excluded.title, author = excluded.author,
                 mode = excluded.mode, ended_at = excluded.ended_at, seconds = excluded.seconds, words = excluded.words,
                 pages = excluded.pages, from_at = excluded.from_at, to_at = excluded.to_at,
                 utc_offset = excluded.utc_offset, deleted = excluded.deleted, updated_at = excluded.updated_at
             WHERE excluded.updated_at >= reading_sessions.updated_at",
            params![
                id,
                x.map_or("", |x| &x.book_id),
                x.map_or("", |x| &x.title),
                x.map_or("", |x| &x.author),
                x.map_or("read", |x| &x.mode),
                s.started_at,
                x.map_or(s.started_at, |x| x.ended_at),
                x.map_or(0, |x| x.seconds),
                x.map_or(0, |x| x.words),
                x.map_or(0, |x| x.pages),
                x.map_or(0.0, |x| x.from),
                x.map_or(0.0, |x| x.to),
                x.map_or(0, |x| x.offset),
                x.is_none(),
                s.updated_at,
            ],
        )
        .map_err(err)?;
    }
    // Deleted long ago. The sessions of a book taken out of sync leave the document, and stay here.
    for (id, s) in local.sessions.iter().filter(|(k, _)| !merged.sessions.contains_key(*k)) {
        if s.session.as_ref().is_none_or(|x| !left(&x.book_id)) {
            tx.execute("DELETE FROM reading_sessions WHERE id = ?1 AND updated_at = ?2", params![id, s.updated_at]).map_err(err)?;
        }
    }
    tx.commit().map_err(err)
}

/// Sync the statistics with one place, unless this device keeps them to itself.
pub(super) async fn run(lib: &Library, provider: &dyn Provider, left: &(dyn Fn(&str) -> bool + Sync)) -> Result<(), String> {
    if !syncs(&*lib.db()?) {
        return Ok(());
    }
    let remote = match provider.read_root(STATS_FILE).await? {
        Some(bytes) => parse(&bytes)?,
        None => StatsState::default(),
    };
    let merged = {
        let mut db = lib.db()?;
        let local = read_local(&db)?;
        let merged = merge(&local, &remote, now(), left);
        apply(&mut db, &local, &merged, left)?;
        merged
    };
    if merged != remote {
        provider.write_root(STATS_FILE, serde_json::to_vec(&merged).map_err(err)?).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        library::Removal,
        stats::tests::{drop_one, ids, put, session, wipe},
        sync::tests::{block_on, device as library, Memory},
    };

    fn sync(lib: &Library, cloud: &Memory) {
        block_on(run(lib, cloud, &|_| false)).unwrap();
    }
    fn said(cloud: &Memory) -> String {
        String::from_utf8(block_on(cloud.read_root(STATS_FILE)).unwrap().unwrap_or_default()).unwrap()
    }
    fn book(lib: &Library, id: &str, syncs: bool) {
        lib.db()
            .unwrap()
            .execute("INSERT INTO books (id, title, format, added_at, sync_enabled) VALUES (?1, 'T', 'epub', 1, ?2)", params![id, syncs])
            .unwrap();
    }

    #[test]
    fn sessions_deletions_and_clearing_travel() {
        let (a, b, cloud) = (library("stats-a"), library("stats-b"), Memory::default());
        let t = now();
        sync(&a, &cloud);
        assert_eq!(said(&cloud), "", "nothing read, no file");
        put(&a, &session("a1", "novel", t));
        put(&b, &session("b1", "novel", t + 1));
        for lib in [&a, &b, &a] {
            sync(lib, &cloud);
        }
        assert_eq!((ids(&a), ids(&b)), (vec!["a1".into(), "b1".into()], vec!["a1".to_string(), "b1".to_string()]));

        drop_one(&b, "a1");
        for lib in [&b, &a, &b] {
            sync(lib, &cloud);
        }
        assert_eq!((ids(&a), ids(&b)), (vec!["b1".to_string()], vec!["b1".to_string()]));

        wipe(&a, t + 5);
        put(&a, &session("a2", "novel", t + 6));
        for lib in [&b, &a, &b] {
            sync(lib, &cloud);
        }
        assert_eq!((ids(&a), ids(&b)), (vec!["a2".to_string()], vec!["a2".to_string()]));
        assert!(!said(&cloud).contains("b1"));
    }

    #[test]
    fn a_book_that_does_not_sync_is_not_told_of() {
        let (a, cloud) = (library("stats-private"), Memory::default());
        book(&a, "secret", false);
        book(&a, "novel", true);
        put(&a, &session("s", "secret", now()));
        put(&a, &session("n", "novel", now()));
        sync(&a, &cloud);
        assert!(said(&cloud).contains("novel") && !said(&cloud).contains("secret"));
        a.remove("secret", Removal::ThisDevice).unwrap();
        sync(&a, &cloud);
        assert!(!said(&cloud).contains("secret"), "nor once it is removed");
        assert_eq!(ids(&a).len(), 2);

        // Taken out of sync: it leaves the document and stays on the device.
        block_on(run(&a, &cloud, &|id| id == "novel")).unwrap();
        assert!(!said(&cloud).contains("novel"));
        assert_eq!(ids(&a).len(), 2);
    }

    #[test]
    fn a_device_can_keep_them_to_itself_and_a_newer_file_is_left_alone() {
        let (a, cloud) = (library("stats-off"), Memory::default());
        put(&a, &session("a1", "novel", now()));
        crate::sync::meta_set(&a.db().unwrap(), "stats.sync", Some("0")).unwrap();
        sync(&a, &cloud);
        assert_eq!(said(&cloud), "");
        crate::sync::meta_set(&a.db().unwrap(), "stats.sync", None).unwrap();
        let newer = br#"{"version":2,"sessions":[]}"#.to_vec();
        block_on(cloud.write_root(STATS_FILE, newer.clone())).unwrap();
        assert!(block_on(run(&a, &cloud, &|_| false)).unwrap_err().contains("newer version"));
        assert_eq!(said(&cloud).into_bytes(), newer);
    }
}
