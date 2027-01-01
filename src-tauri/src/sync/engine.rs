//! Sync orchestration engine (v2 layout + crash-safe v1 -> v2 auto-migration).

use super::{
    layout::{
        book_file_name, cover_book_id, edit_file_name, find_book_blob, format_version, id_tag, parse_book_file,
        parse_edit_file, parse_legacy_blob, parse_version, Area, LegacyBlob, CURRENT_VERSION, LEGACY_STATE_FILE,
        STATE_FILE, UPGRADED_NOTICE, VERSION_FILE,
    },
    state::{merge, BookState, SyncState},
    store::{apply, local_books, read_local},
    plugins, stats,
    transfer::Lanes,
    Provider,
};
use crate::library::{err, now, write_atomic, Library, Removal};
use futures_util::future::{join, join_all, try_join, try_join3};
use rusqlite::params;
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    /// Books on this device that changed: new reading position or notes, downloaded or removed.
    pub(super) books_updated: usize,
    pub(super) books_downloaded: usize,
    pub(super) books_uploaded: usize,
    pub(super) books_removed: usize,
    pub(super) uploaded: bool,
    pub(super) at: i64,
    /// The books behind `books_uploaded`: one that went to two places is still one book.
    #[serde(skip)]
    pub(super) sent: HashSet<String>,
    /// What went wrong with single files, though the rest synced.
    #[serde(skip)]
    pub(super) problem: Option<String>,
}

/// How the last sync with one place went.
pub(super) struct Outcome {
    pub(super) id: String,
    /// When it synced, if it did.
    pub(super) at: Option<i64>,
    pub(super) error: Option<String>,
}

/// Sync with each place in turn. What a later one brought is then taken to those before it, so all of them end up the
/// same. One that fails holds nothing up: the others sync without it.
pub(super) async fn run_all(lib: &Library, places: &[(String, &dyn Provider)]) -> Result<(SyncReport, Vec<Outcome>), String> {
    let snapshot = || {
        let db = lib.db()?;
        Ok::<_, String>((read_local(&db)?, plugins::read_local(&db)?, stats::read_local(&db)?))
    };
    let mut total = SyncReport { at: now(), ..Default::default() };
    let mut outcomes = vec![];
    // The places before this one lack something that came after them.
    let mut behind = 0;
    let mut before = snapshot()?;
    for (i, (id, provider)) in places.iter().enumerate() {
        outcomes.push(run_one(lib, id, *provider, &mut total).await);
        let after = snapshot()?;
        if after != before {
            behind = i;
        }
        before = after;
    }
    for i in 0..behind {
        if outcomes[i].at.is_some() {
            outcomes[i] = run_one(lib, &places[i].0, places[i].1, &mut total).await;
        }
    }
    total.books_uploaded = total.sent.len();
    Ok((total, outcomes))
}

async fn run_one(lib: &Library, id: &str, provider: &dyn Provider, total: &mut SyncReport) -> Outcome {
    match run(lib, provider).await {
        Ok(report) => {
            total.books_updated += report.books_updated;
            total.books_downloaded += report.books_downloaded;
            total.books_removed += report.books_removed;
            total.uploaded |= report.uploaded;
            total.sent.extend(report.sent);
            Outcome { id: id.into(), at: Some(report.at), error: report.problem }
        }
        Err(e) => Outcome { id: id.into(), at: None, error: Some(e) },
    }
}

fn parse_remote_state(bytes: &[u8]) -> Result<SyncState, String> {
    serde_json::from_slice::<SyncState>(bytes)
        // Never overwrite a file we can't read: it may come from a newer version of the app.
        .map_err(|e| format!("The synced file could not be read ({e}). Nothing was changed."))
}

/// Migrate a legacy v1 sync folder (`readahead-sync.json` + flat/legacy blobs) into layout v2.
/// Resumable if interrupted mid-way: writes `state.json`, moves remaining legacy blobs into
/// `books/` / `covers/` / `edits/`, writes `version.txt` (`v2`) as the commit marker, and
/// replaces `readahead-sync.json` with a plain-text notice so older clients refuse to overwrite it.
async fn migrate_v1_to_v2(
    provider: &dyn Provider,
    local: &SyncState,
    legacy_state: &SyncState,
    legacy_bytes: &[u8],
) -> Result<(), String> {
    if provider.read_root(STATE_FILE).await?.is_none() {
        provider.write_root(STATE_FILE, legacy_bytes.to_vec()).await?;
    }

    let legacy_blobs = provider.list_legacy_blobs().await?;
    if !legacy_blobs.is_empty() {
        let mut books = provider.list_area(Area::Books).await?;
        let mut covers = provider.list_area(Area::Covers).await?;
        let mut edits = provider.list_area(Area::Edits).await?;

        for name in &legacy_blobs {
            match parse_legacy_blob(name) {
                Some(LegacyBlob::Book { id, format }) => {
                    if find_book_blob(&books, id, format).is_some() {
                        provider.delete_legacy_blob(name).await?;
                    } else {
                        let meta = legacy_state.books.get(id).or_else(|| local.books.get(id));
                        let title = meta.map_or("", |b| b.title.as_str());
                        let author = meta.map_or("", |b| b.author.as_str());
                        let target = book_file_name(id, title, author, format);
                        provider.move_legacy_blob(name, Area::Books, &target).await?;
                        books.push(target);
                    }
                }
                Some(LegacyBlob::Edit { id, file_at, format }) => {
                    let target = edit_file_name(id, file_at, format);
                    if edits.contains(&target) {
                        provider.delete_legacy_blob(name).await?;
                    } else {
                        provider.move_legacy_blob(name, Area::Edits, &target).await?;
                        edits.push(target);
                    }
                }
                Some(LegacyBlob::Cover { file }) => {
                    if covers.iter().any(|c| c == file) {
                        provider.delete_legacy_blob(name).await?;
                    } else {
                        provider.move_legacy_blob(name, Area::Covers, file).await?;
                        covers.push(file.to_string());
                    }
                }
                // Unrelated user file sitting in the sync folder: leave it alone.
                None => {}
            }
        }
    }

    provider
        .write_root(VERSION_FILE, format_version(CURRENT_VERSION))
        .await?;
    provider
        .write_root(LEGACY_STATE_FILE, UPGRADED_NOTICE.as_bytes().to_vec())
        .await?;
    provider.cleanup_legacy().await;
    Ok(())
}

/// Inspect `version.txt`, reject newer unknown versions, auto-migrate v1 if present,
/// and return `(remote_state_bytes, needs_version_file)`.
async fn prepare_v2(provider: &dyn Provider, local: &SyncState) -> Result<(Option<Vec<u8>>, bool), String> {
    let (version, state) = try_join(provider.read_root(VERSION_FILE), provider.read_root(STATE_FILE)).await?;
    if let Some(bytes) = version {
        let version = parse_version(&bytes)?;
        if version > CURRENT_VERSION {
            return Err(format!(
                "This sync folder uses storage format v{version}. Please update Readahead to sync with it."
            ));
        }
        if version == CURRENT_VERSION {
            return Ok((state, false));
        }
        // Explicitly marked v1: migrate below if `readahead-sync.json` exists.
        if let Some(legacy_bytes) = provider.read_root(LEGACY_STATE_FILE).await? {
            let legacy_state = parse_remote_state(&legacy_bytes)?;
            migrate_v1_to_v2(provider, local, &legacy_state, &legacy_bytes).await?;
            return Ok((provider.read_root(STATE_FILE).await?, false));
        }
        return Ok((state, true));
    }

    // No version.txt yet: check for a legacy v1 folder first.
    if let Some(legacy_bytes) = provider.read_root(LEGACY_STATE_FILE).await? {
        let legacy_state = parse_remote_state(&legacy_bytes)?;
        migrate_v1_to_v2(provider, local, &legacy_state, &legacy_bytes).await?;
        return Ok((provider.read_root(STATE_FILE).await?, false));
    }

    // Fresh sync folder (or partially initialized v2 without version.txt).
    Ok((state, true))
}

/// Put a file another device edited in place of this one's, keeping the file as it came the first time.
fn take_edited_file(lib: &Library, id: &str, format: &str, bytes: &[u8], at: i64) -> Result<(), String> {
    let file = lib.book_file(id, format);
    let original = lib.original_file(id, format);
    if !original.exists() && file.exists() {
        std::fs::copy(&file, &original).map_err(err)?;
    }
    write_atomic(&lib.own_file(id, format), bytes)?;
    let db = lib.db()?;
    db.execute("UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1", params![id, at])
        .map_err(err)?;
    Ok(())
}

/// Fetch a book (and its cover) that another device added, and put it in the catalogue.
async fn download_book(
    lib: &Library,
    provider: &dyn Provider,
    lanes: &Lanes,
    id: &str,
    book: &BookState,
    orig_name: &str,
    covers: &[String],
    edits: &[String],
) -> Result<(), String> {
    let edited = edit_file_name(id, book.file_at, &book.format);
    let (area, name, at) = if book.file_at > 0 && edits.contains(&edited) {
        (Area::Edits, edited.as_str(), book.file_at)
    } else {
        (Area::Books, orig_name, 0)
    };
    let _turn = lanes.enter(provider.size_of(area, name).await).await;

    let preferred_cover = book
        .cover
        .as_deref()
        .filter(|c| !c.is_empty())
        .filter(|c| covers.iter().any(|x| x == c))
        .map(str::to_string);
    let cover_prefix = format!("{id}.");
    let cover_file = preferred_cover.or_else(|| covers.iter().find(|n| n.starts_with(&cover_prefix)).cloned());
    let fetch_cover = async {
        let file = cover_file?;
        let bytes = provider.read_area(Area::Covers, &file).await.ok()?;
        Some((file, bytes))
    };
    let (bytes, cover) = join(provider.read_area(area, name), fetch_cover).await;
    write_atomic(&lib.own_file(id, &book.format), &bytes?)?;
    let cover = cover.and_then(|(file, bytes)| std::fs::write(lib.root.join("covers").join(&file), bytes).is_ok().then_some(file));
    let db = lib.db()?;
    db.execute(
        "INSERT OR IGNORE INTO books (id, title, author, format, cover, added_at, synced_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            id,
            if book.title.is_empty() { "Untitled" } else { &book.title },
            book.author,
            book.format,
            cover,
            book.added_at.max(1),
            now()
        ],
    )
    .map_err(err)?;
    db.execute("DELETE FROM tombstones WHERE book_id = ?1 AND kind IN ('book', 'left')", [id])
        .map_err(err)?;
    if at > 0 {
        db.execute("UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1", params![id, at])
            .map_err(err)?;
    }
    Ok(())
}

/// One full sync through `provider`. Problems with single book files are collected
/// and told in the report, so one bad file doesn't stop the rest from syncing.
pub(super) async fn run(lib: &Library, provider: &dyn Provider) -> Result<SyncReport, String> {
    provider.begin().await;
    let lanes = Lanes::new();
    let mut local = {
        let db = lib.db()?;
        read_local(&db)?
    };
    let (remote_bytes, needs_version_file) = prepare_v2(provider, &local).await?;
    let remote = match remote_bytes {
        Some(bytes) => parse_remote_state(&bytes)?,
        None => SyncState::default(),
    };
    let at = now();
    let (books_blobs, covers_blobs, mut edits_blobs) =
        try_join3(provider.list_area(Area::Books), provider.list_area(Area::Covers), provider.list_area(Area::Edits)).await?;
    // An edited book may be stored in another place only. This one is told once the file is here to fetch (step 3).
    for (id, book) in &mut local.books {
        if book.file_at > 0 && !edits_blobs.contains(&edit_file_name(id, book.file_at, &book.format)) {
            book.file_at = 0;
        }
    }
    let mut merged = merge(&local, &remote, at);
    let mut report = SyncReport { at, ..Default::default() };
    let mut problems: Vec<String> = vec![];

    // 1. Books another device added that this one lacks (and that weren't deleted from here on purpose).
    let (have, excluded) = {
        let db = lib.db()?;
        let mut q = db.prepare("SELECT book_id FROM excluded").map_err(err)?;
        let excluded = q
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(err)?;
        (local_books(&db)?, excluded)
    };
    let mut downloads = vec![];
    for (id, book) in &merged.books {
        if book.is_gone() || have.contains_key(id) || excluded.contains(id) || book.format.is_empty() {
            continue;
        }
        let Some(orig_name) = find_book_blob(&books_blobs, id, &book.format) else {
            continue;
        };
        let (lanes, covers, edits) = (&lanes, &covers_blobs, &edits_blobs);
        downloads.push(async move {
            download_book(lib, provider, lanes, id, book, orig_name, covers, edits)
                .await
                .map_err(|e| format!("“{}”: {e}", book.title))
        });
    }
    for done in join_all(downloads).await {
        match done {
            Ok(()) => report.books_downloaded += 1,
            Err(e) => problems.push(e),
        }
    }

    // 2. Books another device removed (unless this one keeps that book to itself).
    for (id, book) in &merged.books {
        if book.is_removed() && have.get(id).is_some_and(|b| b.enabled) {
            match lib.remove(id, Removal::Follow(book.removed_at.unwrap_or(at))) {
                Ok(()) => report.books_removed += 1,
                Err(e) => problems.push(e),
            }
        }
    }
    // And those another device took out of sync: this one keeps its copy, for itself.
    for (id, book) in &merged.books {
        if book.has_left() && have.get(id).is_some_and(|b| b.enabled) && lib.leave_sync(id, book.left_at)? {
            report.books_updated += 1;
        }
    }

    // 3. Edited book files that this place lacks: stored before the sync document tells other devices about them.
    let edits: Vec<(String, String, i64)> = {
        let db = lib.db()?;
        let mut q = db
            .prepare("SELECT id, format, file_at FROM books WHERE sync_enabled = 1 AND file_at > 0")
            .map_err(err)?;
        let rows = q
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        rows
    };
    let mut uploaded_edits = false;
    for (id, format, edit_at) in edits {
        if merged.books.get(&id).is_none_or(|b| b.is_gone() || b.file_at > edit_at) {
            continue;
        }
        let edit_name = edit_file_name(&id, edit_at, &format);
        if edits_blobs.contains(&edit_name) {
            continue;
        }
        match std::fs::read(lib.book_file(&id, &format)) {
            Ok(bytes) => match provider.write_area(Area::Edits, &edit_name, bytes).await {
                Ok(()) => {
                    let db = lib.db()?;
                    db.execute("UPDATE books SET file_stored_at = ?2 WHERE id = ?1", params![id, edit_at])
                        .map_err(err)?;
                    if let Some(b) = merged.books.get_mut(&id) {
                        b.file_at = b.file_at.max(edit_at);
                    }
                    report.sent.insert(id);
                    uploaded_edits = true;
                }
                Err(e) => problems.push(e),
            },
            Err(e) => problems.push(format!("Could not read the edited book: {e}")),
        }
    }
    if uploaded_edits {
        edits_blobs = provider.list_area(Area::Edits).await?;
    }

    // 4. Book files and covers another device changed later than this one did.
    for (id, book) in &merged.books {
        if book.is_gone() || !have.get(id).is_some_and(|b| b.enabled) || (book.file_at == 0 && book.cover_at == 0) {
            continue;
        }
        let (local_at, cover_at) = {
            let db = lib.db()?;
            db.query_row("SELECT file_at, cover_at FROM books WHERE id = ?1", [id], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
            })
            .map_err(err)?
        };
        let edit_name = edit_file_name(id, book.file_at, &book.format);
        if book.file_at > local_at && edits_blobs.contains(&edit_name) {
            match provider.read_area(Area::Edits, &edit_name).await {
                Ok(bytes) => match take_edited_file(lib, id, &book.format, &bytes, book.file_at) {
                    Ok(()) => report.books_updated += 1,
                    Err(e) => problems.push(e),
                },
                Err(e) => problems.push(e),
            }
        }
        if book.cover_at > cover_at {
            let cover = book.cover.clone().filter(|c| !c.is_empty());
            let fetched = match &cover {
                Some(c) => match provider.read_area(Area::Covers, c).await {
                    Ok(bytes) => std::fs::write(lib.root.join("covers").join(c), bytes).map_err(err),
                    Err(e) => Err(e),
                },
                None => Ok(()),
            };
            match fetched {
                Ok(()) => {
                    let db = lib.db()?;
                    let old: Option<String> = db
                        .query_row("SELECT cover FROM books WHERE id = ?1", [id], |r| r.get(0))
                        .ok()
                        .flatten();
                    db.execute("UPDATE books SET cover = ?2, cover_at = ?3 WHERE id = ?1", params![id, cover, book.cover_at])
                        .map_err(err)?;
                    if let Some(old) = old.filter(|o| cover.as_deref() != Some(o.as_str())) {
                        let _ = std::fs::remove_file(lib.root.join("covers").join(old));
                    }
                }
                Err(e) => problems.push(e),
            }
        }
    }

    // 5. Reading positions, notes, and v2 version marker.
    let changed = {
        let mut db = lib.db()?;
        apply(&mut db, &local, &merged)?
    };
    report.books_updated += changed + report.books_removed;
    report.uploaded = merged != remote;
    if needs_version_file {
        provider
            .write_root(VERSION_FILE, format_version(CURRENT_VERSION))
            .await?;
    }
    if report.uploaded {
        provider
            .write_root(STATE_FILE, serde_json::to_vec(&merged).map_err(err)?)
            .await?;
    }

    // 6. Upload missing local books/covers and prune removed or superseded files.
    let current = {
        let db = lib.db()?;
        local_books(&db)?
    };
    let mut stored = vec![];
    let mut uploads = vec![];
    for (id, b) in &current {
        if !b.enabled || merged.books.get(id).is_some_and(BookState::is_gone) {
            continue;
        }
        let lacks_book = find_book_blob(&books_blobs, id, &b.format).is_none();
        if !lacks_book {
            stored.push(id);
        }
        let cover = b.cover.as_ref().filter(|c| !covers_blobs.contains(c));
        if !lacks_book && cover.is_none() {
            continue;
        }
        let lanes = &lanes;
        uploads.push(async move {
            let file = lib.book_file(id, &b.format);
            let size = if lacks_book { std::fs::metadata(&file).map_or(0, |m| m.len()) } else { 0 };
            let _turn = lanes.enter(Some(size)).await;
            let mut problems = vec![];
            let mut sent = None;
            if lacks_book {
                let name = book_file_name(id, &b.title, &b.author, &b.format);
                match std::fs::read(file) {
                    Ok(bytes) => match provider.write_area(Area::Books, &name, bytes).await {
                        Ok(()) => sent = Some(id),
                        Err(e) => problems.push(e),
                    },
                    Err(e) => problems.push(format!("Could not read {name}: {e}")),
                }
            }
            if let Some(cover) = cover {
                if let Ok(bytes) = std::fs::read(lib.root.join("covers").join(cover)) {
                    problems.extend(provider.write_area(Area::Covers, cover, bytes).await.err());
                }
            }
            (sent, problems)
        });
    }
    for (sent, wrong) in join_all(uploads).await {
        if let Some(id) = sent {
            report.sent.insert(id.clone());
            stored.push(id);
        }
        problems.extend(wrong);
    }
    {
        // All at once: each write on its own would wait for the disk.
        let mut db = lib.db()?;
        let tx = db.transaction().map_err(err)?;
        for id in stored {
            tx.execute("UPDATE books SET synced_at = ?2 WHERE id = ?1", params![id, now()]).map_err(err)?;
        }
        tx.commit().map_err(err)?;
    }

    // Prune books whose IDs are marked removed, or taken out of sync.
    let mut all_gone: HashMap<&str, bool> = HashMap::new();
    for (id, b) in &merged.books {
        *all_gone.entry(id_tag(id)).or_insert(true) &= b.is_gone();
    }
    for name in &books_blobs {
        let Some((tag, _)) = parse_book_file(name) else { continue };
        if all_gone.get(tag) == Some(&true) {
            if let Err(e) = provider.delete_area(Area::Books, name).await {
                problems.push(e);
            }
        }
    }

    // Prune covers of books that are gone and superseded covers once the newer cover is stored.
    for name in &covers_blobs {
        let id = cover_book_id(name);
        let Some(book) = merged.books.get(id) else { continue };
        if book.is_gone() {
            if let Err(e) = provider.delete_area(Area::Covers, name).await {
                problems.push(e);
            }
            continue;
        }
        if book.cover_at > 0 && book.cover.as_deref() != Some(name.as_str()) {
            let replacement_ready = book
                .cover
                .as_deref()
                .is_none_or(|c| c.is_empty() || covers_blobs.iter().any(|x| x == c));
            if replacement_ready {
                if let Err(e) = provider.delete_area(Area::Covers, name).await {
                    problems.push(e);
                }
            }
        }
    }

    // Prune edits of books that are gone and edits older than the latest stored edit.
    for name in &edits_blobs {
        let Some((id, file_at, _)) = parse_edit_file(name) else { continue };
        let Some(book) = merged.books.get(id) else { continue };
        if book.is_gone()
            || (file_at < book.file_at && edits_blobs.contains(&edit_file_name(id, book.file_at, &book.format)))
        {
            if let Err(e) = provider.delete_area(Area::Edits, name).await {
                problems.push(e);
            }
        }
    }

    // 7. Plugins and reading statistics: a document each, which holds up nothing else.
    let left = |id: &str| merged.books.get(id).is_some_and(|b| b.has_left());
    let (plugins, stats) = join(plugins::run(lib, provider), stats::run(lib, provider, &left)).await;
    problems.extend(plugins.err());
    problems.extend(stats.err());

    if !problems.is_empty() {
        let more = if problems.len() > 1 {
            format!(" (and {} more problems)", problems.len() - 1)
        } else {
            String::new()
        };
        report.problem = Some(format!("Synced, but: {}{more}", problems[0]));
    }
    report.books_uploaded = report.sent.len();
    Ok(report)
}
