//! Folders and tags: how the reader organises the library.
//!
//! A book is in at most one folder and can have any number of tags. Folders nest
//! up to `MAX_DEPTH` levels. Nothing is ever dropped from these tables right away:
//! a deleted folder and a removed tag stay as marked rows, each with the time it
//! changed, so syncing can tell which device had the last word.
//!
//! Two devices can move folders in ways that only conflict once merged (a loop, or
//! a fourth level), so the stored parents are never shown directly: `Tree` turns
//! them into a hierarchy that is always valid.

use crate::library::{err, now, Library};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use tauri::State;

pub const MAX_DEPTH: usize = 3;
const MAX_FOLDER_NAME: usize = 60;
const MAX_TAG_NAME: usize = 30;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub name: String,
    /// None at the top level.
    pub parent_id: Option<String>,
    /// Custom shelf position chosen by the reader; none if never placed.
    pub sort_order: Option<f64>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OrderEntry {
    pub id: String,
    pub sort_order: f64,
}

struct Row {
    name: String,
    parent_id: Option<String>,
    deleted: bool,
    sort_order: Option<f64>,
}

/// The folders as a valid hierarchy: no loops, nothing deeper than `MAX_DEPTH`.
pub struct Tree {
    rows: BTreeMap<String, Row>,
    /// Every folder that exists, with its parent and depth (1 is the top level).
    placed: HashMap<String, (Option<String>, usize)>,
}

impl Tree {
    pub fn load(db: &Connection) -> rusqlite::Result<Self> {
        let mut q = db.prepare("SELECT id, name, parent_id, deleted, sort_order FROM folders")?;
        let rows = q
            .query_map([], |r| {
                Ok((
                    r.get(0)?,
                    Row {
                        name: r.get(1)?,
                        parent_id: r.get(2)?,
                        deleted: r.get::<_, i64>(3)? != 0,
                        sort_order: r.get(4)?,
                    },
                ))
            })?
            .collect::<rusqlite::Result<BTreeMap<String, Row>>>()?;
        let mut tree = Self { rows, placed: HashMap::new() };
        let ids: Vec<String> = tree.rows.iter().filter(|(_, r)| !r.deleted).map(|(id, _)| id.clone()).collect();
        for id in ids {
            tree.place(&id, &mut HashSet::new());
        }
        Ok(tree)
    }

    /// The folder itself if it exists, else the closest one above it that does.
    pub fn resolve(&self, id: Option<&str>) -> Option<String> {
        let mut id = id?;
        let mut seen = HashSet::new();
        while seen.insert(id) {
            let row = self.rows.get(id)?;
            if !row.deleted {
                return Some(id.to_string());
            }
            id = row.parent_id.as_deref()?;
        }
        None
    }

    fn place(&mut self, id: &str, visiting: &mut HashSet<String>) -> usize {
        if let Some((_, depth)) = self.placed.get(id) {
            return *depth;
        }
        visiting.insert(id.to_string());
        let parent = self.resolve(self.rows[id].parent_id.as_deref()).filter(|p| !visiting.contains(p));
        let (parent, depth) = match parent {
            None => (None, 1),
            Some(p) => match self.place(&p, visiting) {
                // Too deep: sit next to the would-be parent instead of under it.
                d if d >= MAX_DEPTH => (self.placed[&p].0.clone(), d),
                d => (Some(p), d + 1),
            },
        };
        self.placed.insert(id.to_string(), (parent, depth));
        depth
    }

    fn parent(&self, id: &str) -> Option<String> {
        self.placed.get(id).and_then(|(p, _)| p.clone())
    }

    fn depth(&self, id: &str) -> usize {
        self.placed.get(id).map_or(0, |(_, d)| *d)
    }

    fn children<'a>(&'a self, parent: Option<&'a str>) -> impl Iterator<Item = &'a str> {
        self.placed.iter().filter(move |(_, (p, _))| p.as_deref() == parent).map(|(id, _)| id.as_str())
    }

    /// How many levels the folder and everything in it take up.
    fn height(&self, id: &str) -> usize {
        1 + self.children(Some(id)).map(|c| self.height(c)).max().unwrap_or(0)
    }

    fn is_within(&self, id: &str, ancestor: &str) -> bool {
        let mut at = Some(id.to_string());
        while let Some(a) = at {
            if a == ancestor {
                return true;
            }
            at = self.parent(&a);
        }
        false
    }

    fn require(&self, id: &str) -> Result<(), String> {
        self.placed.contains_key(id).then_some(()).ok_or_else(|| "That folder no longer exists".into())
    }

    fn check_name_free(&self, parent: Option<&str>, name: &str, except: Option<&str>) -> Result<(), String> {
        let wanted = name.to_lowercase();
        let taken = self.children(parent).any(|c| Some(c) != except && self.rows[c].name.to_lowercase() == wanted);
        if taken {
            return Err(format!("There is already a folder called “{name}” here"));
        }
        Ok(())
    }

    pub fn list(&self) -> Vec<Folder> {
        let mut out: Vec<Folder> = self
            .placed
            .iter()
            .map(|(id, (parent, _))| Folder {
                id: id.clone(),
                name: self.rows[id].name.clone(),
                parent_id: parent.clone(),
                sort_order: self.rows[id].sort_order,
            })
            .collect();
        out.sort_by(|a, b| (a.name.to_lowercase(), &a.id).cmp(&(b.name.to_lowercase(), &b.id)));
        out
    }
}

/// Trim and collapse the spaces of a name typed by the user.
fn clean(name: &str, max: usize) -> Result<String, String> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err("Enter a name".into());
    }
    if name.chars().count() > max {
        return Err(format!("Names can be up to {max} characters"));
    }
    Ok(name)
}

/// A change time that is later than the one it replaces, even if that came from a device with a faster clock.
const NEWER: &str = "MAX(?1, updated_at + 1)";

fn create(db: &Connection, name: &str, parent: Option<&str>) -> Result<Folder, String> {
    let name = clean(name, MAX_FOLDER_NAME)?;
    let tree = Tree::load(db).map_err(err)?;
    if let Some(p) = parent {
        tree.require(p)?;
        if tree.depth(p) >= MAX_DEPTH {
            return Err(format!("Folders can only go {MAX_DEPTH} levels deep"));
        }
    }
    tree.check_name_free(parent, &name, None)?;
    let id: String = db.query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0)).map_err(err)?;
    db.execute(
        "INSERT INTO folders (id, name, parent_id, updated_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, name, parent, now()],
    )
    .map_err(err)?;
    Ok(Folder { id, name, parent_id: parent.map(str::to_string), sort_order: None })
}

fn rename(db: &Connection, id: &str, name: &str) -> Result<(), String> {
    let name = clean(name, MAX_FOLDER_NAME)?;
    let tree = Tree::load(db).map_err(err)?;
    tree.require(id)?;
    tree.check_name_free(tree.parent(id).as_deref(), &name, Some(id))?;
    db.execute(
        &format!("UPDATE folders SET name = ?3, updated_at = {NEWER} WHERE id = ?2"),
        params![now(), id, name],
    )
    .map_err(err)?;
    Ok(())
}

fn set_parent(db: &Connection, id: &str, parent: Option<&str>) -> Result<(), String> {
    db.execute(
        &format!("UPDATE folders SET parent_id = ?3, updated_at = {NEWER} WHERE id = ?2"),
        params![now(), id, parent],
    )
    .map_err(err)?;
    Ok(())
}

fn move_to(db: &Connection, id: &str, parent: Option<&str>) -> Result<(), String> {
    let tree = Tree::load(db).map_err(err)?;
    tree.require(id)?;
    if let Some(p) = parent {
        tree.require(p)?;
        if tree.is_within(p, id) {
            return Err("A folder cannot be moved into itself".into());
        }
        if tree.depth(p) + tree.height(id) > MAX_DEPTH {
            return Err(format!("Folders can only go {MAX_DEPTH} levels deep"));
        }
    }
    tree.check_name_free(parent, &tree.rows[id].name, Some(id))?;
    set_parent(db, id, parent)
}

fn set_folder_of(db: &Connection, book_id: &str, folder: Option<&str>) -> Result<(), String> {
    db.execute(
        "UPDATE books SET folder_id = ?2, folder_at = MAX(?3, folder_at + 1) WHERE id = ?1",
        params![book_id, folder, now()],
    )
    .map_err(err)?;
    Ok(())
}

/// Delete a folder. Its books and subfolders move up to where it was; no book is deleted.
fn delete(db: &mut Connection, id: &str) -> Result<(), String> {
    let tx = db.transaction().map_err(err)?;
    let tree = Tree::load(&tx).map_err(err)?;
    tree.require(id)?;
    let parent = tree.parent(id);
    for child in tree.children(Some(id)) {
        set_parent(&tx, child, parent.as_deref())?;
    }
    let books: Vec<(String, String)> = {
        let mut q = tx.prepare("SELECT id, folder_id FROM books WHERE folder_id IS NOT NULL").map_err(err)?;
        let rows = q.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?;
        rows.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    for (book, folder) in books {
        if tree.resolve(Some(&folder)).as_deref() == Some(id) {
            set_folder_of(&tx, &book, parent.as_deref())?;
        }
    }
    // The parent is kept: a book another device puts in this folder meanwhile ends up there.
    tx.execute(
        &format!("UPDATE folders SET deleted = 1, parent_id = ?3, updated_at = {NEWER} WHERE id = ?2"),
        params![now(), id, parent],
    )
    .map_err(err)?;
    tx.commit().map_err(err)
}

/// Make `tags` the book's tags. Tags that differ only in capitals are the same tag.
fn set_tags_of(db: &mut Connection, book_id: &str, tags: &[String]) -> Result<(), String> {
    let mut wanted: BTreeMap<String, String> = BTreeMap::new();
    for tag in tags {
        let name = clean(tag, MAX_TAG_NAME)?;
        wanted.entry(name.to_lowercase()).or_insert(name);
    }
    let tx = db.transaction().map_err(err)?;
    let have: Vec<String> = {
        let mut q = tx.prepare("SELECT key FROM book_tags WHERE book_id = ?1 AND removed = 0").map_err(err)?;
        let rows = q.query_map([book_id], |r| r.get(0)).map_err(err)?;
        rows.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    for key in have.iter().filter(|k| !wanted.contains_key(*k)) {
        tx.execute(
            &format!("UPDATE book_tags SET removed = 1, updated_at = {NEWER} WHERE book_id = ?2 AND key = ?3"),
            params![now(), book_id, key],
        )
        .map_err(err)?;
    }
    for (key, name) in wanted.iter().filter(|(k, _)| !have.contains(k)) {
        // Spell it the way other books already do.
        let existing: Option<String> = tx
            .query_row(
                "SELECT name FROM book_tags WHERE key = ?1 AND removed = 0 ORDER BY updated_at LIMIT 1",
                [key],
                |r| r.get(0),
            )
            .optional()
            .map_err(err)?;
        tx.execute(
            "INSERT INTO book_tags (book_id, key, name, updated_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(book_id, key) DO UPDATE SET
                 name = excluded.name, removed = 0, updated_at = MAX(excluded.updated_at, updated_at + 1)",
            params![book_id, key, existing.as_ref().unwrap_or(name), now()],
        )
        .map_err(err)?;
    }
    tx.commit().map_err(err)
}

/// The tags of every book that has some, in alphabetical order.
pub fn all_tags(db: &Connection) -> rusqlite::Result<HashMap<String, Vec<String>>> {
    let mut q = db.prepare("SELECT book_id, name FROM book_tags WHERE removed = 0 ORDER BY key")?;
    let mut out: HashMap<String, Vec<String>> = HashMap::new();
    for row in q.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (book, name) = row?;
        out.entry(book).or_default().push(name);
    }
    Ok(out)
}

// ----- commands ---------------------------------------------------------------

#[tauri::command]
pub async fn list_folders(lib: State<'_, Library>) -> Result<Vec<Folder>, String> {
    let db = lib.db.lock().map_err(err)?;
    Ok(Tree::load(&db).map_err(err)?.list())
}

#[tauri::command]
pub async fn create_folder(lib: State<'_, Library>, name: String, parent_id: Option<String>) -> Result<Folder, String> {
    let db = lib.db.lock().map_err(err)?;
    create(&db, &name, parent_id.as_deref())
}

#[tauri::command]
pub async fn rename_folder(lib: State<'_, Library>, id: String, name: String) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    rename(&db, &id, &name)
}

#[tauri::command]
pub async fn move_folder(lib: State<'_, Library>, id: String, parent_id: Option<String>) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    move_to(&db, &id, parent_id.as_deref())
}

#[tauri::command]
pub async fn delete_folder(lib: State<'_, Library>, id: String) -> Result<(), String> {
    let mut db = lib.db.lock().map_err(err)?;
    delete(&mut db, &id)
}

#[tauri::command]
pub async fn set_book_folder(lib: State<'_, Library>, book_id: String, folder_id: Option<String>) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    if let Some(f) = &folder_id {
        Tree::load(&db).map_err(err)?.require(f)?;
    }
    set_folder_of(&db, &book_id, folder_id.as_deref())
}

/// Mark a book read or unread; `None` leaves it to how far the reader got.
fn set_read_of(db: &Connection, book_id: &str, read: Option<bool>) -> Result<(), String> {
    db.execute(
        "UPDATE books SET read = ?2, read_at = MAX(?3, read_at + 1) WHERE id = ?1",
        params![book_id, read, now()],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn set_book_read(lib: State<'_, Library>, book_id: String, read: Option<bool>) -> Result<(), String> {
    let db = lib.db.lock().map_err(err)?;
    set_read_of(&db, &book_id, read)
}

fn clean_order(value: f64) -> Result<f64, String> {
    if !value.is_finite() {
        return Err("Invalid sort order".into());
    }
    Ok(if value == 0.0 { 0.0 } else { value })
}

fn set_order(db: &mut Connection, table: &str, entries: &[OrderEntry]) -> Result<(), String> {
    if entries.is_empty() {
        return Ok(());
    }
    let tx = db.transaction().map_err(err)?;
    let at = now();
    let sql = match table {
        "books" => "UPDATE books SET sort_order = ?2, sort_at = MAX(?3, sort_at + 1) WHERE id = ?1",
        "folders" => "UPDATE folders SET sort_order = ?2, sort_at = MAX(?3, sort_at + 1) WHERE id = ?1 AND deleted = 0",
        _ => return Err("Unknown table".into()),
    };
    {
        let mut stmt = tx.prepare(sql).map_err(err)?;
        for entry in entries {
            let order = clean_order(entry.sort_order)?;
            stmt.execute(params![entry.id, order, at]).map_err(err)?;
        }
    }
    tx.commit().map_err(err)
}

#[tauri::command]
pub async fn set_books_order(lib: State<'_, Library>, entries: Vec<OrderEntry>) -> Result<(), String> {
    let mut db = lib.db.lock().map_err(err)?;
    set_order(&mut db, "books", &entries)
}

#[tauri::command]
pub async fn set_folders_order(lib: State<'_, Library>, entries: Vec<OrderEntry>) -> Result<(), String> {
    let mut db = lib.db.lock().map_err(err)?;
    set_order(&mut db, "folders", &entries)
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RulesPayload {
    pub rules: String,
    pub updated_at: i64,
}

#[tauri::command]
pub async fn get_rules(lib: State<'_, Library>) -> Result<RulesPayload, String> {
    let db = lib.db.lock().map_err(err)?;
    let rules = db
        .query_row("SELECT value FROM meta WHERE key = 'rules.json'", [], |r| r.get::<_, String>(0))
        .optional()
        .map_err(err)?
        .unwrap_or_else(|| "[]".into());
    let updated_at = db
        .query_row("SELECT value FROM meta WHERE key = 'rules.at'", [], |r| r.get::<_, String>(0))
        .optional()
        .map_err(err)?
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
    Ok(RulesPayload { rules, updated_at })
}

#[tauri::command]
pub async fn save_rules(lib: State<'_, Library>, rules: String) -> Result<i64, String> {
    // Ensure valid JSON array before saving.
    let parsed: serde_json::Value = serde_json::from_str(&rules).map_err(err)?;
    if !parsed.is_array() {
        return Err("Rules must be a JSON array".into());
    }
    let mut db = lib.db.lock().map_err(err)?;
    let prev = db
        .query_row("SELECT value FROM meta WHERE key = 'rules.at'", [], |r| r.get::<_, String>(0))
        .optional()
        .map_err(err)?
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
    let at = now().max(prev + 1);
    let tx = db.transaction().map_err(err)?;
    tx.execute(
        "INSERT INTO meta (key, value) VALUES ('rules.json', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [&rules],
    )
    .map_err(err)?;
    tx.execute(
        "INSERT INTO meta (key, value) VALUES ('rules.at', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [at.to_string()],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(at)
}

#[tauri::command]
pub async fn set_book_tags(lib: State<'_, Library>, book_id: String, tags: Vec<String>) -> Result<(), String> {
    let mut db = lib.db.lock().map_err(err)?;
    set_tags_of(&mut db, &book_id, &tags)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library(name: &str) -> Library {
        let root = std::env::temp_dir().join(format!("readahead-organize-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        Library::open(root).unwrap()
    }

    fn add_book(db: &Connection, id: &str) {
        db.execute("INSERT INTO books (id, title, format, added_at) VALUES (?1, 'T', 'epub', 1)", [id]).unwrap();
    }

    fn folder_of(db: &Connection, book: &str) -> Option<String> {
        db.query_row("SELECT folder_id FROM books WHERE id = ?1", [book], |r| r.get(0)).unwrap()
    }

    #[test]
    fn folders_nest_three_levels_and_no_more() {
        let lib = library("depth");
        let db = lib.db.lock().unwrap();
        let a = create(&db, "a", None).unwrap().id;
        let b = create(&db, "b", Some(&a)).unwrap().id;
        let c = create(&db, "c", Some(&b)).unwrap().id;
        assert!(create(&db, "d", Some(&c)).is_err());

        // Moving is held to the same limit, counting what is inside the folder.
        let x = create(&db, "x", None).unwrap().id;
        create(&db, "y", Some(&x)).unwrap();
        assert!(move_to(&db, &x, Some(&b)).is_err());
        assert!(move_to(&db, &x, Some(&a)).is_ok());
        assert!(move_to(&db, &a, Some(&c)).is_err(), "not into itself");
    }

    #[test]
    fn names_are_cleaned_and_unique_among_siblings() {
        let lib = library("names");
        let db = lib.db.lock().unwrap();
        let a = create(&db, "  Sci   Fi ", None).unwrap();
        assert_eq!(a.name, "Sci Fi");
        assert!(create(&db, "sci fi", None).is_err());
        assert!(create(&db, "Sci Fi", Some(&a.id)).is_ok());
        assert!(create(&db, "   ", None).is_err());
        assert!(rename(&db, &a.id, "SCI FI").is_ok(), "its own name does not block it");
    }

    #[test]
    fn deleting_a_folder_moves_its_contents_up() {
        let lib = library("delete");
        let mut db = lib.db.lock().unwrap();
        let a = create(&db, "a", None).unwrap().id;
        let b = create(&db, "b", Some(&a)).unwrap().id;
        let c = create(&db, "c", Some(&b)).unwrap().id;
        add_book(&db, "book");
        set_folder_of(&db, "book", Some(&b)).unwrap();

        delete(&mut db, &b).unwrap();
        let tree = Tree::load(&db).unwrap();
        assert_eq!(tree.list().len(), 2);
        assert_eq!(tree.parent(&c).as_deref(), Some(a.as_str()));
        assert_eq!(folder_of(&db, "book").as_deref(), Some(a.as_str()));
        assert_eq!(tree.resolve(Some(&b)).as_deref(), Some(a.as_str()));
    }

    #[test]
    fn loops_and_extra_levels_from_syncing_are_flattened() {
        let lib = library("repair");
        let db = lib.db.lock().unwrap();
        let put = |id: &str, parent: Option<&str>| {
            db.execute(
                "INSERT INTO folders (id, name, parent_id, updated_at) VALUES (?1, ?1, ?2, 1)",
                params![id, parent],
            )
            .unwrap();
        };
        put("a", Some("b"));
        put("b", Some("a"));
        put("p", None);
        put("q", Some("p"));
        put("r", Some("q"));
        put("s", Some("r"));
        let tree = Tree::load(&db).unwrap();
        assert!(tree.parent("a").is_none() || tree.parent("b").is_none());
        assert_eq!(tree.list().len(), 6);
        assert_eq!(tree.depth("s"), MAX_DEPTH);
        assert_eq!(tree.parent("s").as_deref(), Some("q"));
    }

    #[test]
    fn tags_ignore_capitals_and_removals_are_remembered() {
        let lib = library("tags");
        let mut db = lib.db.lock().unwrap();
        add_book(&db, "one");
        add_book(&db, "two");
        let tags = |list: &[&str]| list.iter().map(|t| t.to_string()).collect::<Vec<_>>();
        set_tags_of(&mut db, "one", &tags(&["Classic", "classic", "To read"])).unwrap();
        set_tags_of(&mut db, "two", &tags(&["CLASSIC"])).unwrap();
        let all = all_tags(&db).unwrap();
        assert_eq!(all["one"], ["Classic", "To read"]);
        assert_eq!(all["two"], ["Classic"]);

        set_tags_of(&mut db, "one", &tags(&["To read"])).unwrap();
        assert_eq!(all_tags(&db).unwrap()["one"], ["To read"]);
        let removed: i64 = db.query_row("SELECT COUNT(*) FROM book_tags WHERE removed = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(removed, 1);
    }

    #[test]
    fn custom_sort_order_updates_books_and_folders_and_rejects_non_finite() {
        let lib = library("order");
        let mut db = lib.db.lock().unwrap();
        add_book(&db, "one");
        add_book(&db, "two");
        let a = create(&db, "Alpha", None).unwrap().id;
        let b = create(&db, "Beta", None).unwrap().id;

        set_order(
            &mut db,
            "books",
            &[OrderEntry { id: "two".into(), sort_order: 1000.0 }, OrderEntry { id: "one".into(), sort_order: 2000.0 }],
        )
        .unwrap();
        set_order(
            &mut db,
            "folders",
            &[OrderEntry { id: b.clone(), sort_order: 500.0 }, OrderEntry { id: a.clone(), sort_order: 1500.0 }],
        )
        .unwrap();

        let (ord, at): (Option<f64>, i64) =
            db.query_row("SELECT sort_order, sort_at FROM books WHERE id = 'two'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!(ord, Some(1000.0));
        assert!(at > 0);

        let listed = Tree::load(&db).unwrap().list();
        let by_id: HashMap<_, _> = listed.into_iter().map(|f| (f.id, f.sort_order)).collect();
        assert_eq!(by_id[&a], Some(1500.0));
        assert_eq!(by_id[&b], Some(500.0));

        assert!(set_order(&mut db, "books", &[OrderEntry { id: "one".into(), sort_order: f64::NAN }]).is_err());
        assert!(set_order(&mut db, "folders", &[OrderEntry { id: a, sort_order: f64::INFINITY }]).is_err());
    }
}
