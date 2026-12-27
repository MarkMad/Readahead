//! Reading statistics: one row for each sitting with a book (src/lib/stats/tracker.ts makes them). Everything that is
//! shown is worked out from these by the page (src/lib/stats/compute.ts); nothing is added up here.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::{
    library::{err, now, Library},
    sync::{meta_get, meta_set},
};

/// Everything up to this time was cleared, here or on another device.
pub(crate) const CLEARED_AT: &str = "stats.cleared_at";
/// '0': this device keeps its statistics to itself.
const SYNC: &str = "stats.sync";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    /// Made up by the app; the same on every device.
    pub id: String,
    pub book_id: String,
    /// As it was called then: the book may be gone from the library since.
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub author: String,
    /// 'read', or 'listen' when it was read aloud.
    pub mode: String,
    pub started_at: i64,
    pub ended_at: i64,
    /// Time spent reading, which is less than from start to end: pauses are left out.
    pub seconds: i64,
    #[serde(default)]
    pub words: i64,
    #[serde(default)]
    pub pages: i64,
    /// Where in the book it began and ended, 0..1.
    #[serde(default)]
    pub from: f64,
    #[serde(default)]
    pub to: f64,
    /// Minutes the reader's clock was ahead of UTC, so an evening stays an evening after a trip.
    #[serde(default)]
    pub offset: i64,
}

pub(crate) const COLUMNS: &str =
    "id, book_id, title, author, mode, started_at, ended_at, seconds, words, pages, from_at, to_at, utc_offset";

pub(crate) fn from_row(r: &rusqlite::Row) -> rusqlite::Result<Session> {
    Ok(Session {
        id: r.get(0)?,
        book_id: r.get(1)?,
        title: r.get(2)?,
        author: r.get(3)?,
        mode: r.get(4)?,
        started_at: r.get(5)?,
        ended_at: r.get(6)?,
        seconds: r.get(7)?,
        words: r.get(8)?,
        pages: r.get(9)?,
        from: r.get(10)?,
        to: r.get(11)?,
        offset: r.get(12)?,
    })
}

pub(crate) fn cleared_at(db: &Connection) -> i64 {
    meta_get(db, CLEARED_AT).and_then(|v| v.parse().ok()).unwrap_or(0)
}

pub(crate) fn syncs(db: &Connection) -> bool {
    meta_get(db, SYNC).as_deref() != Some("0")
}

/// Forget everything up to `at`.
pub(crate) fn clear(db: &Connection, at: i64) -> Result<(), String> {
    db.execute("DELETE FROM reading_sessions WHERE started_at <= ?1", [at]).map_err(err)?;
    meta_set(db, CLEARED_AT, Some(&at.to_string()))
}

fn save(db: &Connection, s: &Session) -> Result<bool, String> {
    if s.id.is_empty() || s.book_id.is_empty() || !matches!(s.mode.as_str(), "read" | "listen") {
        return Err("This is not a reading session".into());
    }
    if s.started_at <= cleared_at(db) {
        return Ok(false);
    }
    let share = |v: f64| if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.0 };
    let saved = db
        .execute(
            "INSERT INTO reading_sessions (id, book_id, title, author, mode, started_at, ended_at, seconds, words, pages,
                 from_at, to_at, utc_offset, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT(id) DO UPDATE SET ended_at = excluded.ended_at, seconds = excluded.seconds,
                 words = excluded.words, pages = excluded.pages, to_at = excluded.to_at,
                 updated_at = MAX(excluded.updated_at, reading_sessions.updated_at + 1)
             WHERE reading_sessions.deleted = 0",
            params![
                s.id, s.book_id, s.title, s.author, s.mode, s.started_at, s.ended_at.max(s.started_at), s.seconds.max(0),
                s.words.max(0), s.pages.max(0), share(s.from), share(s.to), s.offset, now()
            ],
        )
        .map_err(err)?;
    Ok(saved > 0)
}

/// Deleted ones stay as a mark, with nothing in it about the book, so that the deletion reaches the other devices.
fn delete(db: &mut Connection, ids: &[String]) -> Result<(), String> {
    let at = now();
    let tx = db.transaction().map_err(err)?;
    for id in ids {
        tx.execute(
            "UPDATE reading_sessions SET deleted = 1, book_id = '', title = '', author = '', ended_at = started_at, seconds = 0,
                 words = 0, pages = 0, from_at = 0, to_at = 0, updated_at = MAX(?2, updated_at + 1)
             WHERE id = ?1 AND deleted = 0",
            params![id, at],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)
}

fn list(db: &Connection) -> Result<Vec<Session>, String> {
    let mut q = db
        .prepare(&format!("SELECT {COLUMNS} FROM reading_sessions WHERE deleted = 0 ORDER BY started_at, id"))
        .map_err(err)?;
    let rows = q.query_map([], from_row).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    Ok(rows)
}

/// Every session, oldest first.
#[tauri::command]
pub async fn list_sessions(lib: State<'_, Library>) -> Result<Vec<Session>, String> {
    list(&*lib.db()?)
}

/// Add a session, or bring it up to date. False if it was deleted or cleared meanwhile: what is read from now on is
/// another one.
#[tauri::command]
pub async fn save_session(lib: State<'_, Library>, session: Session) -> Result<bool, String> {
    save(&*lib.db()?, &session)
}

#[tauri::command]
pub async fn delete_sessions(lib: State<'_, Library>, ids: Vec<String>) -> Result<(), String> {
    delete(&mut *lib.db()?, &ids)
}

/// Delete all statistics, on every device they sync with.
#[tauri::command]
pub async fn clear_sessions(lib: State<'_, Library>) -> Result<(), String> {
    clear(&*lib.db()?, now())
}

#[tauri::command]
pub async fn stats_syncs(lib: State<'_, Library>) -> Result<bool, String> {
    Ok(syncs(&*lib.db()?))
}

#[tauri::command]
pub async fn set_stats_sync(lib: State<'_, Library>, on: bool) -> Result<(), String> {
    meta_set(&*lib.db()?, SYNC, if on { None } else { Some("0") })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::sync::tests::device;

    pub(crate) fn session(id: &str, book: &str, at: i64) -> Session {
        Session {
            id: id.into(),
            book_id: book.into(),
            title: format!("Title of {book}"),
            author: String::new(),
            mode: "read".into(),
            started_at: at,
            ended_at: at + 60_000,
            seconds: 60,
            words: 200,
            pages: 1,
            from: 0.1,
            to: 0.2,
            offset: 120,
        }
    }
    pub(crate) fn put(lib: &Library, s: &Session) -> bool {
        save(&lib.db().unwrap(), s).unwrap()
    }
    pub(crate) fn drop_one(lib: &Library, id: &str) {
        delete(&mut lib.db().unwrap(), &[id.to_string()]).unwrap()
    }
    pub(crate) fn wipe(lib: &Library, at: i64) {
        clear(&lib.db().unwrap(), at).unwrap()
    }
    pub(crate) fn ids(lib: &Library) -> Vec<String> {
        list(&lib.db().unwrap()).unwrap().into_iter().map(|s| s.id).collect()
    }

    #[test]
    fn a_session_grows_until_it_is_deleted_or_cleared() {
        let lib = device("stats");
        let t = now();
        assert!(put(&lib, &session("a", "novel", t)));
        assert!(put(&lib, &Session { seconds: 90, to: 7.0, ..session("a", "novel", t) }));
        let all = list(&lib.db().unwrap()).unwrap();
        assert_eq!((all.len(), all[0].seconds, all[0].to), (1, 90, 1.0));

        drop_one(&lib, "a");
        assert!(!put(&lib, &session("a", "novel", t)), "deleted stays deleted");
        let left: String = lib.db().unwrap().query_row("SELECT book_id || title FROM reading_sessions", [], |r| r.get(0)).unwrap();
        assert_eq!(left, "", "nothing is kept about the book");

        put(&lib, &session("b", "novel", t));
        wipe(&lib, t);
        assert!(!put(&lib, &session("b", "novel", t)));
        assert!(put(&lib, &session("c", "novel", t + 1)));
        assert_eq!(ids(&lib), ["c"]);
        assert!(save(&lib.db().unwrap(), &Session { mode: "skim".into(), ..session("d", "novel", t + 1) }).is_err());
    }
}
