//! What gets synced, and how two copies of it are merged.
//!
//! Everything a device knows about the reader's own data goes into one JSON
//! document: per book (keyed by the same content hash on every device) the
//! reading position, the highlights, the bookmarks, the characters and tombstones for the ones
//! that were deleted, its folder and tags, and when the book was last added and
//! removed; next to the books are the folders themselves. The book
//! files travel separately (see `mod.rs`); this document says which should exist.
//!
//! Merging is a pure function of two documents, so it works the same whichever
//! provider carries them and can be tested without a network or a database.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Deleted items are remembered this long (so a device that was off for a month
/// still learns about the deletion), then forgotten.
pub(super) const TOMBSTONE_TTL_MS: i64 = 90 * 24 * 60 * 60 * 1000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncState {
    #[serde(default)]
    pub version: u32,
    #[serde(default)]
    pub books: BTreeMap<String, BookState>,
    #[serde(default)]
    pub folders: BTreeMap<String, FolderState>,
    /// The online catalogs the reader added, by address.
    #[serde(default)]
    pub catalogs: BTreeMap<String, CatalogState>,
    /// Automatic library organization rules, as a JSON array string with its last-updated time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rules: Option<RulesState>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RulesState {
    pub rules: String,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CatalogState {
    pub name: String,
    pub removed: bool,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FolderState {
    pub name: String,
    pub parent_id: Option<String>,
    pub deleted: bool,
    pub updated_at: i64,
    /// Custom shelf position chosen by the reader; none if never placed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort_order: Option<f64>,
    /// When the custom position last changed; 0 if never.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub sort_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TagState {
    pub name: String,
    pub removed: bool,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct BookState {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub format: String,
    /// Latest time any device added the book.
    #[serde(default)]
    pub added_at: i64,
    /// Latest time any device removed it. Adding it again later brings it back.
    #[serde(default)]
    pub removed_at: Option<i64>,
    /// When a device took it out of sync and out of the store; 0 if none did, or it was added again since. The devices
    /// that have the book keep it, each for itself.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub left_at: i64,
    #[serde(default)]
    pub progress: Option<ProgressState>,
    #[serde(default)]
    pub highlights: Vec<HighlightState>,
    #[serde(default)]
    pub bookmarks: Vec<BookmarkState>,
    #[serde(default)]
    pub characters: Vec<CharacterState>,
    #[serde(default)]
    pub tombstones: Vec<Tombstone>,
    #[serde(default)]
    pub folder_id: Option<String>,
    /// When the book was last moved to a folder (or out of one); 0 if never.
    #[serde(default)]
    pub folder_at: i64,
    /// Sorted by lower-cased name, removed ones included.
    #[serde(default)]
    pub tags: Vec<TagState>,
    /// Marked read or unread by the reader; none if never (or taken back), when progress decides.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read: Option<bool>,
    /// When it was last marked; 0 if never.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub read_at: i64,
    /// Series, publisher, description... as edited (`BookDetails` as JSON); none if never.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    /// When the title, author or details were last edited; 0 if never (then the title and author read from the file).
    #[serde(default, skip_serializing_if = "is_zero")]
    pub meta_at: i64,
    /// When the book's file was last edited in the app (on any device); 0 if never. The edited file is stored as
    /// `book-<id>.<file_at>.<format>`.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub file_at: i64,
    /// The cover the reader chose, by its file name ("" when they took it away); none if never chosen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover: Option<String>,
    /// When the reader last changed the cover; 0 if never.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub cover_at: i64,
    /// Custom shelf position chosen by the reader; none if never placed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sort_order: Option<f64>,
    /// When the custom position last changed; 0 if never.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub sort_at: i64,
}

fn is_zero(n: &i64) -> bool {
    *n == 0
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProgressState {
    pub location: String,
    pub progress: f64,
    pub page: Option<i64>,
    pub total_pages: Option<i64>,
    pub last_read_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HighlightState {
    pub cfi: String,
    pub section: i64,
    pub color: String,
    pub style: String,
    pub text: String,
    pub progress: Option<f64>,
    pub created_at: i64,
    pub updated_at: i64,
    /// The reader's own words on it: None if never written on, "" if taken off.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkState {
    pub cfi: String,
    pub name: String,
    pub section: i64,
    pub label: String,
    pub excerpt: String,
    pub progress: f64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CharacterState {
    pub id: String,
    pub name: String,
    pub aliases: String,
    pub about: String,
    /// JSON, as the app wrote it.
    #[serde(default)]
    pub quotes: String,
    pub cfi: Option<String>,
    pub progress: Option<f64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tombstone {
    /// "highlight", "bookmark" or "character" (whose id is in `cfi`).
    pub kind: String,
    pub cfi: String,
    pub deleted_at: i64,
}

impl BookState {
    /// Removed more recently than it was added, so it should not be on any device.
    pub fn is_removed(&self) -> bool {
        self.removed_at.is_some_and(|r| r >= self.added_at)
    }

    /// Taken out of sync more recently than it was added: no device syncs it, and those that have it keep it.
    pub fn has_left(&self) -> bool {
        self.left_at > 0 && self.left_at >= self.added_at && !self.is_removed()
    }

    /// Nothing of it should be stored, for either reason.
    pub fn is_gone(&self) -> bool {
        self.is_removed() || self.has_left()
    }
}

/// Something with an address (`cfi`) and a time it last changed.
trait Item: Clone {
    fn cfi(&self) -> &str;
    /// The newer of created and updated: rows from before updates were tracked have only created.
    fn stamp(&self) -> i64;
}

impl Item for HighlightState {
    fn cfi(&self) -> &str {
        &self.cfi
    }
    fn stamp(&self) -> i64 {
        self.updated_at.max(self.created_at)
    }
}

impl Item for BookmarkState {
    fn cfi(&self) -> &str {
        &self.cfi
    }
    fn stamp(&self) -> i64 {
        self.updated_at.max(self.created_at)
    }
}

impl Item for CharacterState {
    fn cfi(&self) -> &str {
        &self.id
    }
    fn stamp(&self) -> i64 {
        self.updated_at.max(self.created_at)
    }
}

/// The newest copy of each address; on a tie, `a`'s.
fn newest<T: Item>(a: &[T], b: &[T]) -> BTreeMap<String, T> {
    let mut out: BTreeMap<String, T> = BTreeMap::new();
    for item in a.iter().chain(b) {
        match out.get(item.cfi()) {
            Some(have) if have.stamp() >= item.stamp() => {}
            _ => {
                out.insert(item.cfi().to_string(), item.clone());
            }
        }
    }
    out
}

fn prefer(a: &str, b: &str) -> String {
    if a.is_empty() { b } else { a }.to_string()
}

/// Per tag (capitals aside), the latest change wins.
fn merge_tags(a: &[TagState], b: &[TagState], now: i64) -> Vec<TagState> {
    let mut out: BTreeMap<String, &TagState> = BTreeMap::new();
    let rank = |t: &TagState| (t.updated_at, t.removed, t.name.clone());
    for tag in a.iter().chain(b) {
        let have = out.entry(tag.name.to_lowercase()).or_insert(tag);
        if rank(tag) > rank(have) {
            *have = tag;
        }
    }
    out.into_values().filter(|t| !t.removed || now - t.updated_at < TOMBSTONE_TTL_MS).cloned().collect()
}

/// Merge two keyed maps by rank, dropping deleted/removed entries older than `TOMBSTONE_TTL_MS`.
pub(super) fn merge_records<V: Clone, R: Ord>(
    a: &BTreeMap<String, V>,
    b: &BTreeMap<String, V>,
    now: i64,
    rank: impl Fn(&V) -> R,
    tombstone_at: impl Fn(&V) -> Option<i64>,
) -> BTreeMap<String, V> {
    let mut out = a.clone();
    for (id, item) in b {
        let have = out.entry(id.clone()).or_insert_with(|| item.clone());
        if rank(item) > rank(have) {
            *have = item.clone();
        }
    }
    out.retain(|_, v| tombstone_at(v).is_none_or(|at| now - at < TOMBSTONE_TTL_MS));
    out
}

fn cmp_opt_f64(a: Option<f64>, b: Option<f64>) -> std::cmp::Ordering {
    match (a, b) {
        (None, None) => std::cmp::Ordering::Equal,
        (None, Some(_)) => std::cmp::Ordering::Less,
        (Some(_), None) => std::cmp::Ordering::Greater,
        (Some(x), Some(y)) => x.total_cmp(&y),
    }
}

fn newest_order(a: (i64, Option<f64>), b: (i64, Option<f64>)) -> (i64, Option<f64>) {
    match a.0.cmp(&b.0).then_with(|| cmp_opt_f64(a.1, b.1)) {
        std::cmp::Ordering::Less => b,
        _ => a,
    }
}

/// Per folder, the latest change wins; custom sort order merges by its own timestamp.
fn merge_folders(
    a: &BTreeMap<String, FolderState>,
    b: &BTreeMap<String, FolderState>,
    now: i64,
) -> BTreeMap<String, FolderState> {
    let mut out = BTreeMap::new();
    let rank = |f: &FolderState| (f.updated_at, f.deleted, f.name.clone(), f.parent_id.clone());
    for id in a.keys().chain(b.keys()) {
        if out.contains_key(id) {
            continue;
        }
        let merged = match (a.get(id), b.get(id)) {
            (Some(x), Some(y)) => {
                let meta = if rank(y) > rank(x) { y } else { x };
                let (sort_at, sort_order) = newest_order((x.sort_at, x.sort_order), (y.sort_at, y.sort_order));
                FolderState {
                    name: meta.name.clone(),
                    parent_id: meta.parent_id.clone(),
                    deleted: meta.deleted,
                    updated_at: meta.updated_at,
                    sort_order,
                    sort_at,
                }
            }
            (Some(x), None) | (None, Some(x)) => x.clone(),
            (None, None) => continue,
        };
        if !merged.deleted || now - merged.updated_at < TOMBSTONE_TTL_MS {
            out.insert(id.clone(), merged);
        }
    }
    out
}

pub fn merge_book(a: &BookState, b: &BookState, now: i64) -> BookState {
    let added_at = a.added_at.max(b.added_at);
    let removed_at = a.removed_at.max(b.removed_at);
    // Forgotten once the book is added again.
    let left_at = Some(a.left_at.max(b.left_at)).filter(|&at| at >= added_at).unwrap_or(0);
    let gone = BookState { added_at, removed_at, left_at, ..Default::default() };
    if gone.has_left() {
        // Its title, notes and the rest leave the document too. Each device has its own.
        return gone;
    }

    // The most recently read position wins.
    let progress = match (&a.progress, &b.progress) {
        (Some(x), Some(y)) => Some(if y.last_read_at > x.last_read_at { y } else { x }.clone()),
        (Some(x), None) => Some(x.clone()),
        (None, y) => y.clone(),
    };

    // A deletion is remembered by its newest time.
    let mut tombs: BTreeMap<(String, String), i64> = BTreeMap::new();
    for t in a.tombstones.iter().chain(&b.tombstones) {
        let at = tombs.entry((t.kind.clone(), t.cfi.clone())).or_insert(t.deleted_at);
        *at = (*at).max(t.deleted_at);
    }
    let deleted = |kind: &str, cfi: &str, stamp: i64| {
        tombs.get(&(kind.to_string(), cfi.to_string())).is_some_and(|&at| at >= stamp)
    };

    // Versions of the app from before written notes save highlights without them: give such a copy back the note of
    // the same highlight. (A note taken off is "", not missing.)
    let mut marked = newest(&a.highlights, &b.highlights);
    let mut noted: Vec<&HighlightState> = a.highlights.iter().chain(&b.highlights).filter(|h| h.note.is_some()).collect();
    noted.sort_by_key(|h| std::cmp::Reverse(h.stamp()));
    for h in marked.values_mut().filter(|h| h.note.is_none()) {
        h.note = noted.iter().find(|n| n.cfi == h.cfi && n.created_at == h.created_at).and_then(|n| n.note.clone());
    }
    let highlights: Vec<_> = marked
        .into_values()
        .filter(|h| !deleted("highlight", &h.cfi, h.stamp()))
        .collect();
    let bookmarks: Vec<_> = newest(&a.bookmarks, &b.bookmarks)
        .into_values()
        .filter(|m| !deleted("bookmark", &m.cfi, m.stamp()))
        .collect();
    let characters: Vec<_> = newest(&a.characters, &b.characters)
        .into_values()
        .filter(|c| !deleted("character", &c.id, c.stamp()))
        .collect();

    // A tombstone stays while it is recent and nothing newer has taken the item's place.
    let tombstones = tombs
        .iter()
        .filter(|((kind, cfi), &at)| {
            let revived = match kind.as_str() {
                "highlight" => highlights.iter().any(|h| h.cfi == *cfi && h.stamp() > at),
                "character" => characters.iter().any(|c| c.id == *cfi && c.stamp() > at),
                _ => bookmarks.iter().any(|m| m.cfi == *cfi && m.stamp() > at),
            };
            now - at < TOMBSTONE_TTL_MS && !revived
        })
        .map(|((kind, cfi), &deleted_at)| Tombstone { kind: kind.clone(), cfi: cfi.clone(), deleted_at })
        .collect();

    // The latest move wins, and the latest mark, and the latest custom order.
    let (folder_at, folder_id) = (a.folder_at, &a.folder_id).max((b.folder_at, &b.folder_id));
    let (read_at, read) = (a.read_at, a.read).max((b.read_at, b.read));
    let (sort_at, sort_order) = newest_order((a.sort_at, a.sort_order), (b.sort_at, b.sort_order));

    // The latest edit of title, author and details wins, all three together; unedited, any title is better than none.
    let edited = if b.meta_at > a.meta_at { b } else { a };
    let (title, author) = if edited.meta_at > 0 {
        (edited.title.clone(), edited.author.clone())
    } else {
        (prefer(&a.title, &b.title), prefer(&a.author, &b.author))
    };

    BookState {
        title,
        author,
        details: edited.details.clone(),
        meta_at: edited.meta_at,
        file_at: a.file_at.max(b.file_at),
        cover: if b.cover_at > a.cover_at { b.cover.clone() } else { a.cover.clone() },
        cover_at: a.cover_at.max(b.cover_at),
        format: prefer(&a.format, &b.format),
        added_at,
        removed_at,
        left_at,
        progress,
        highlights,
        bookmarks,
        characters,
        tombstones,
        folder_id: folder_id.clone(),
        folder_at,
        tags: merge_tags(&a.tags, &b.tags, now),
        read,
        read_at,
        sort_order,
        sort_at,
    }
}

/// Per catalog, the latest change wins.
fn merge_catalogs(
    a: &BTreeMap<String, CatalogState>,
    b: &BTreeMap<String, CatalogState>,
    now: i64,
) -> BTreeMap<String, CatalogState> {
    merge_records(
        a,
        b,
        now,
        |c| (c.updated_at, c.removed, c.name.clone()),
        |c| c.removed.then_some(c.updated_at),
    )
}

/// Merge two documents. Books known to only one side are kept as they are, so
/// a device never drops what another device has synced.
pub fn merge(a: &SyncState, b: &SyncState, now: i64) -> SyncState {
    let empty = BookState::default();
    let mut books = BTreeMap::new();
    for id in a.books.keys().chain(b.books.keys()) {
        books.entry(id.clone()).or_insert_with(|| {
            merge_book(a.books.get(id).unwrap_or(&empty), b.books.get(id).unwrap_or(&empty), now)
        });
    }
    let rules = match (&a.rules, &b.rules) {
        (Some(x), Some(y)) => Some(if (y.updated_at, &y.rules) > (x.updated_at, &x.rules) { y } else { x }.clone()),
        (Some(x), None) => Some(x.clone()),
        (None, y) => y.clone(),
    };
    SyncState {
        version: 1,
        books,
        folders: merge_folders(&a.folders, &b.folders, now),
        catalogs: merge_catalogs(&a.catalogs, &b.catalogs, now),
        rules,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: i64 = 24 * 60 * 60 * 1000;

    fn hl(cfi: &str, color: &str, at: i64) -> HighlightState {
        HighlightState {
            cfi: cfi.into(),
            section: 0,
            color: color.into(),
            style: "highlight".into(),
            text: "t".into(),
            progress: None,
            created_at: at,
            updated_at: at,
            note: None,
        }
    }

    #[test]
    fn a_note_survives_a_copy_that_does_not_know_notes() {
        let written = HighlightState { note: Some("mine".into()), ..hl("x", "yellow", 1) };
        // An older app changed the colour later, and saved no note.
        let recoloured = HighlightState { color: "blue".into(), updated_at: 5, ..hl("x", "blue", 1) };
        let both = merge_book(&book(vec![written.clone()], vec![]), &book(vec![recoloured], vec![]), 10);
        assert_eq!(both.highlights[0].color, "blue");
        assert_eq!(both.highlights[0].note.as_deref(), Some("mine"));
        // A note taken off stays off.
        let cleared = HighlightState { note: Some(String::new()), updated_at: 7, ..written.clone() };
        let both = merge_book(&book(vec![written], vec![]), &book(vec![cleared], vec![]), 10);
        assert_eq!(both.highlights[0].note.as_deref(), Some(""));
    }

    fn person(id: &str, about: &str, at: i64) -> CharacterState {
        CharacterState {
            id: id.into(),
            name: "Anna".into(),
            aliases: String::new(),
            about: about.into(),
            quotes: String::new(),
            cfi: None,
            progress: None,
            created_at: 1,
            updated_at: at,
        }
    }

    #[test]
    fn characters_merge_by_id_and_stay_deleted() {
        let a = BookState { characters: vec![person("x", "old", 2), person("y", "", 2)], ..Default::default() };
        let b = BookState {
            characters: vec![person("x", "new", 5)],
            tombstones: vec![Tombstone { kind: "character".into(), cfi: "y".into(), deleted_at: 3 }],
            ..Default::default()
        };
        let m = merge_book(&a, &b, 10);
        assert_eq!(m.characters.len(), 1);
        assert_eq!(m.characters[0].about, "new");
        assert_eq!(m.tombstones.len(), 1);
    }

    fn book(highlights: Vec<HighlightState>, tombstones: Vec<Tombstone>) -> BookState {
        BookState { highlights, tombstones, ..Default::default() }
    }

    fn state(b: BookState) -> SyncState {
        SyncState { version: 1, books: BTreeMap::from([("b".to_string(), b)]), ..Default::default() }
    }

    fn progress(at: i64, loc: &str) -> Option<ProgressState> {
        Some(ProgressState { location: loc.into(), progress: 0.5, page: None, total_pages: None, last_read_at: at })
    }

    #[test]
    fn newest_reading_position_wins() {
        let a = BookState { progress: progress(100, "old"), ..Default::default() };
        let b = BookState { progress: progress(200, "new"), ..Default::default() };
        assert_eq!(merge_book(&a, &b, 1000).progress.unwrap().location, "new");
        assert_eq!(merge_book(&b, &a, 1000).progress.unwrap().location, "new");
    }

    #[test]
    fn highlights_from_both_sides_are_kept() {
        let a = book(vec![hl("a", "yellow", 1)], vec![]);
        let b = book(vec![hl("b", "blue", 2)], vec![]);
        let m = merge_book(&a, &b, 1000);
        assert_eq!(m.highlights.len(), 2);
    }

    #[test]
    fn the_newer_edit_of_the_same_highlight_wins() {
        let a = book(vec![hl("a", "yellow", 1)], vec![]);
        let b = book(vec![hl("a", "green", 5)], vec![]);
        assert_eq!(merge_book(&a, &b, 1000).highlights[0].color, "green");
        assert_eq!(merge_book(&b, &a, 1000).highlights[0].color, "green");
    }

    #[test]
    fn a_deletion_removes_the_older_copy_everywhere() {
        let a = book(vec![hl("a", "yellow", 1)], vec![]);
        let b = book(vec![], vec![Tombstone { kind: "highlight".into(), cfi: "a".into(), deleted_at: 3 }]);
        let m = merge_book(&a, &b, 1000);
        assert!(m.highlights.is_empty());
        assert_eq!(m.tombstones.len(), 1);
        // Merging the result with the stale copy again changes nothing.
        assert_eq!(merge_book(&m, &a, 1000), m);
    }

    #[test]
    fn a_highlight_made_again_after_deletion_survives_and_clears_the_tombstone() {
        let a = book(vec![hl("a", "pink", 9)], vec![]);
        let b = book(vec![], vec![Tombstone { kind: "highlight".into(), cfi: "a".into(), deleted_at: 3 }]);
        let m = merge_book(&a, &b, 1000);
        assert_eq!(m.highlights.len(), 1);
        assert!(m.tombstones.is_empty());
    }

    #[test]
    fn old_tombstones_are_forgotten() {
        let b = book(vec![], vec![Tombstone { kind: "highlight".into(), cfi: "a".into(), deleted_at: 1 }]);
        let m = merge_book(&BookState::default(), &b, 100 * DAY);
        assert!(m.tombstones.is_empty());
    }

    #[test]
    fn books_known_to_one_side_are_kept() {
        let a = state(book(vec![hl("a", "yellow", 1)], vec![]));
        let b = SyncState { books: BTreeMap::from([("other".to_string(), BookState::default())]), ..Default::default() };
        let m = merge(&a, &b, 1000);
        assert_eq!(m.books.len(), 2);
    }

    #[test]
    fn a_removed_book_stays_removed_until_added_again() {
        let kept = BookState { added_at: 5, ..Default::default() };
        let removed = BookState { added_at: 5, removed_at: Some(9), ..Default::default() };
        assert!(merge_book(&kept, &removed, 1000).is_removed());
        let readded = BookState { added_at: 12, ..Default::default() };
        assert!(!merge_book(&removed, &readded, 1000).is_removed());
    }

    #[test]
    fn a_book_that_left_sync_takes_its_notes_along_until_it_is_added_again() {
        let full = BookState {
            title: "Secret".into(),
            added_at: 5,
            progress: progress(6, "x"),
            ..book(vec![hl("a", "yellow", 5)], vec![])
        };
        let left = BookState { left_at: 9, ..Default::default() };
        let m = merge_book(&full, &left, 1000);
        assert_eq!(m, BookState { added_at: 5, left_at: 9, ..Default::default() });
        assert!(m.has_left() && !m.is_removed());
        assert_eq!(m, merge_book(&left, &full, 1000));
        assert_eq!(m, merge_book(&m, &full, 1000), "a device that has not heard of it changes nothing");

        // Added again later: back with everything, and that it had left is forgotten.
        let again = BookState { added_at: 12, ..full.clone() };
        let m = merge_book(&m, &again, 1000);
        assert_eq!((m.has_left(), m.left_at, m.highlights.len()), (false, 0, 1));
        assert_eq!(m, merge_book(&m, &left, 1000));

        // A removal still counts as one, whichever came first.
        let removed = BookState { removed_at: Some(7), ..full };
        let m = merge_book(&removed, &left, 1000);
        assert!(m.is_removed() && !m.has_left() && m.is_gone());
        let old: BookState = serde_json::from_str(r#"{"title":"Old","addedAt":0}"#).unwrap();
        assert!(!old.is_gone(), "a document from before this still reads");
        assert!(!serde_json::to_string(&old).unwrap().contains("leftAt"));
    }

    #[test]
    fn the_latest_folder_move_and_tag_change_win() {
        let tag = |name: &str, removed: bool, at: i64| TagState { name: name.into(), removed, updated_at: at };
        let a = BookState {
            folder_id: Some("old".into()),
            folder_at: 1,
            tags: vec![tag("classic", false, 1), tag("mine", false, 3)],
            ..Default::default()
        };
        let b = BookState { folder_id: None, folder_at: 2, tags: vec![tag("Classic", true, 5)], ..Default::default() };
        let m = merge_book(&a, &b, 1000);
        assert_eq!(m, merge_book(&b, &a, 1000));
        assert_eq!(m.folder_id, None, "taken out of the folder later than it was put in");
        assert_eq!(m.tags, [tag("Classic", true, 5), tag("mine", false, 3)]);
    }

    #[test]
    fn the_latest_read_mark_wins() {
        let a = BookState { read: Some(true), read_at: 5, ..Default::default() };
        let b = BookState { read: Some(false), read_at: 9, ..Default::default() };
        let m = merge_book(&a, &b, 1000);
        assert_eq!(m, merge_book(&b, &a, 1000));
        assert_eq!((m.read, m.read_at), (Some(false), 9), "marked unread after it was marked read");
        let never = BookState::default();
        assert_eq!(merge_book(&a, &never, 1000).read, Some(true), "a mark beats no mark");
        let old: BookState = serde_json::from_str(r#"{"title":"Old"}"#).unwrap();
        assert_eq!((old.read, old.read_at), (None, 0), "a document from before marks still reads");
    }

    #[test]
    fn a_document_from_before_folders_still_reads() {
        let old: SyncState = serde_json::from_str(r#"{"version":1,"books":{"b":{"title":"T"}}}"#).unwrap();
        assert!(old.folders.is_empty());
        assert!(old.books["b"].tags.is_empty());
    }

    #[test]
    fn merging_is_idempotent_and_symmetric() {
        let a = state(BookState {
            progress: progress(5, "x"),
            highlights: vec![hl("a", "yellow", 1), hl("c", "blue", 7)],
            tombstones: vec![Tombstone { kind: "highlight".into(), cfi: "b".into(), deleted_at: 4 }],
            ..Default::default()
        });
        let b = state(BookState {
            progress: progress(9, "y"),
            highlights: vec![hl("b", "green", 2), hl("c", "pink", 8)],
            ..Default::default()
        });
        let ab = merge(&a, &b, 1000);
        assert_eq!(ab, merge(&b, &a, 1000));
        assert_eq!(ab, merge(&ab, &a, 1000));
        assert_eq!(ab, merge(&ab, &b, 1000));
    }

    #[test]
    fn custom_sort_order_merges_by_timestamp_and_stays_independent_of_folder_renames() {
        let a = BookState { sort_order: Some(1500.0), sort_at: 5, ..Default::default() };
        let b = BookState { sort_order: Some(500.0), sort_at: 9, ..Default::default() };
        let m = merge_book(&a, &b, 1000);
        assert_eq!(m, merge_book(&b, &a, 1000));
        assert_eq!((m.sort_order, m.sort_at), (Some(500.0), 9));

        let fa = FolderState { name: "Renamed".into(), parent_id: None, deleted: false, updated_at: 20, sort_order: Some(2000.0), sort_at: 5 };
        let fb = FolderState { name: "Original".into(), parent_id: None, deleted: false, updated_at: 10, sort_order: Some(500.0), sort_at: 15 };
        let sa = SyncState { version: 1, folders: BTreeMap::from([("f".into(), fa)]), ..Default::default() };
        let sb = SyncState { version: 1, folders: BTreeMap::from([("f".into(), fb)]), ..Default::default() };
        let merged = merge(&sa, &sb, 1000);
        assert_eq!(merged, merge(&sb, &sa, 1000));
        assert_eq!(merged.folders["f"].name, "Renamed");
        assert_eq!(merged.folders["f"].sort_order, Some(500.0));
        assert_eq!(merged.folders["f"].sort_at, 15);

        // Older documents without sortOrder/sortAt still read cleanly and omit them when empty.
        let old: SyncState = serde_json::from_str(r#"{"version":1,"books":{"b":{"title":"T"}},"folders":{"f":{"name":"F","parentId":null,"deleted":false,"updatedAt":1}}}"#).unwrap();
        assert_eq!((old.books["b"].sort_order, old.books["b"].sort_at), (None, 0));
        assert_eq!((old.folders["f"].sort_order, old.folders["f"].sort_at), (None, 0));
        assert!(!serde_json::to_string(&old).unwrap().contains("sortOrder"));
        assert_eq!(old.rules, None);

        // Rules merge by latest updated_at and are symmetric.
        let ra = SyncState { version: 1, rules: Some(RulesState { rules: "[1]".into(), updated_at: 5 }), ..Default::default() };
        let rb = SyncState { version: 1, rules: Some(RulesState { rules: "[2]".into(), updated_at: 9 }), ..Default::default() };
        assert_eq!(merge(&ra, &rb, 1000).rules, rb.rules);
        assert_eq!(merge(&rb, &ra, 1000).rules, rb.rules);
    }
}
