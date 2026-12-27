//! Sync storage layout v2: folder structure, version marker, and readable book filenames.
//!
//! Layout v2 places everything directly under the sync root (Google Drive's "Readahead"
//! folder or the user-chosen local sync folder):
//!
//! ```text
//! <sync-root>/
//! ├── version.txt                     ("v2\n")
//! ├── state.json                      (SyncState JSON)
//! ├── plugins.json                    (PluginsState JSON, once there is a plugin)
//! ├── stats.json                      (StatsState JSON, once something was read)
//! ├── books/
//! │   └── Title - Author [id8].epub   (only books, readable and collision-free)
//! ├── covers/
//! │   └── <id>[.<ts>].jpg
//! └── edits/                          (created lazily when a book is edited in-app)
//!     └── <id>.<file_at>.epub
//! ```

/// Storage layout version written to `version.txt`. Independent of the app version.
pub const CURRENT_VERSION: u32 = 2;

pub const VERSION_FILE: &str = "version.txt";
pub const STATE_FILE: &str = "state.json";
pub const PLUGINS_FILE: &str = "plugins.json";
pub const STATS_FILE: &str = "stats.json";
pub const LEGACY_STATE_FILE: &str = "readahead-sync.json";
pub const LEGACY_BLOBS_DIR: &str = "readahead-books";

/// Plain-text notice left in `readahead-sync.json` after migrating v1 -> v2.
/// Older app versions (<= 0.14) parse `readahead-sync.json` as JSON and refuse to overwrite
/// anything when parsing fails, preventing them from silently recreating a split v1 library.
pub const UPGRADED_NOTICE: &str =
    "This sync folder was upgraded to Readahead sync v2. Please update Readahead to continue syncing.\n";

/// The three blob directories inside a v2 sync root.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Area {
    Books,
    Covers,
    Edits,
}

impl Area {
    pub const fn dir_name(self) -> &'static str {
        match self {
            Area::Books => "books",
            Area::Covers => "covers",
            Area::Edits => "edits",
        }
    }
}

/// Format a layout version for `version.txt` (e.g. `"v2\n"`).
pub fn format_version(version: u32) -> Vec<u8> {
    format!("v{version}\n").into_bytes()
}

/// Parse `version.txt` contents (`"v2"`, `"v2\n"`, `"2"`, etc.) into a version number.
pub fn parse_version(bytes: &[u8]) -> Result<u32, String> {
    let raw = std::str::from_utf8(bytes)
        .map_err(|_| "Could not read version.txt (not valid UTF-8). Nothing was changed.".to_string())?;
    let trimmed = raw.trim();
    let num = trimmed.strip_prefix(['v', 'V']).unwrap_or(trimmed);
    let version = num
        .parse::<u32>()
        .ok()
        .filter(|&v| v >= 1)
        .ok_or_else(|| format!("Could not understand version.txt (“{trimmed}”). Nothing was changed."))?;
    Ok(version)
}

/// Validate a single file name stored inside a sync root or area folder.
pub fn validate_file_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.contains(['/', '\\']) || name.starts_with('.') {
        return Err(format!("Bad file name: {name}"));
    }
    Ok(())
}

/// Short, stable tag taken from the book's content hash ID (8 hex chars for real SHA-256 IDs,
/// or the whole ID if shorter).
pub fn id_tag(id: &str) -> &str {
    let end = id.char_indices().nth(8).map_or(id.len(), |(i, _)| i);
    &id[..end]
}

fn sanitize_part(text: &str, max_chars: usize) -> String {
    let clean: String = text
        .chars()
        .map(|c| if c.is_control() || r#"/\:*?"<>|[]"#.contains(c) { ' ' } else { c })
        .collect();
    let collapsed = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let truncated: String = collapsed.chars().take(max_chars).collect();
    truncated
        .trim_matches(|c: char| c == '.' || c == ' ' || c == '-')
        .to_string()
}

/// Deterministic, human-readable filename for a book inside `books/`:
/// `Title - Author [id8].format` (or `Title [id8].format` when author is empty).
pub fn book_file_name(id: &str, title: &str, author: &str, format: &str) -> String {
    let clean_title = sanitize_part(title, 60);
    let clean_author = sanitize_part(author, 35);
    let label = match (clean_title.is_empty(), clean_author.is_empty()) {
        (true, true) => "Untitled".to_string(),
        (true, false) => format!("Untitled - {clean_author}"),
        (false, true) => clean_title,
        (false, false) => format!("{clean_title} - {clean_author}"),
    };
    format!("{label} [{}].{format}", id_tag(id))
}

/// Parse `(id_tag, format)` from a v2 book filename like `"Dune - Frank Herbert [a1b2c3d4].epub"`.
pub fn parse_book_file(name: &str) -> Option<(&str, &str)> {
    let (stem, format) = name.rsplit_once('.')?;
    if format.is_empty() {
        return None;
    }
    let stem = stem.strip_suffix(']')?;
    let open = stem.rfind('[')?;
    let tag = &stem[open + 1..];
    if tag.is_empty() || !tag.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return None;
    }
    Some((tag, format))
}

/// Find the remote filename in `books/` matching a book's `(id, format)`.
pub fn find_book_blob<'a>(books: &'a [String], id: &str, format: &str) -> Option<&'a str> {
    let want_tag = id_tag(id);
    books
        .iter()
        .find(|name| parse_book_file(name).is_some_and(|(tag, ext)| tag == want_tag && ext == format))
        .map(String::as_str)
}

/// Filename for an in-app edited book stored inside `edits/`.
pub fn edit_file_name(id: &str, file_at: i64, format: &str) -> String {
    format!("{id}.{file_at}.{format}")
}

/// Parse `(id, file_at, format)` from an edit filename inside `edits/`.
pub fn parse_edit_file(name: &str) -> Option<(&str, i64, &str)> {
    let mut parts = name.split('.');
    let id = parts.next()?;
    let at_str = parts.next()?;
    let format = parts.next()?;
    if parts.next().is_some() || id.is_empty() || format.is_empty() {
        return None;
    }
    let file_at = at_str.parse::<i64>().ok()?;
    Some((id, file_at, format))
}

/// Extract the book ID from a cover filename inside `covers/` (e.g. `<id>.jpg` or `<id>.<ts>.png`).
pub fn cover_book_id(name: &str) -> &str {
    name.split('.').next().unwrap_or("")
}

/// Parse a legacy v1 blob name (`book-<id>.<ext>`, `book-<id>.<ts>.<ext>`, `cover-<file>`).
pub enum LegacyBlob<'a> {
    Book { id: &'a str, format: &'a str },
    Edit { id: &'a str, file_at: i64, format: &'a str },
    Cover { file: &'a str },
}

pub fn parse_legacy_blob(name: &str) -> Option<LegacyBlob<'_>> {
    if let Some(rest) = name.strip_prefix("book-") {
        let parts: Vec<&str> = rest.split('.').collect();
        return match parts.as_slice() {
            [id, format] if !id.is_empty() && !format.is_empty() => Some(LegacyBlob::Book { id, format }),
            [id, at_str, format] if !id.is_empty() && !format.is_empty() => {
                let file_at = at_str.parse::<i64>().ok()?;
                Some(LegacyBlob::Edit { id, file_at, format })
            }
            _ => None,
        };
    }
    if let Some(file) = name.strip_prefix("cover-") {
        if !file.is_empty() && file.contains('.') {
            return Some(LegacyBlob::Cover { file });
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_version_variants_and_rejects_bad_input() {
        assert_eq!(parse_version(b"v2\n").unwrap(), 2);
        assert_eq!(parse_version(b"V3").unwrap(), 3);
        assert_eq!(parse_version(b" 2 \r\n").unwrap(), 2);
        assert!(parse_version(b"").is_err());
        assert!(parse_version(b"v0").is_err());
        assert!(parse_version(b"hello").is_err());
    }

    #[test]
    fn formats_and_parses_readable_book_names() {
        let id = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
        let name = book_file_name(id, "Dune", "Frank Herbert", "epub");
        assert_eq!(name, "Dune - Frank Herbert [a1b2c3d4].epub");
        assert_eq!(parse_book_file(&name), Some(("a1b2c3d4", "epub")));

        // Strips forbidden filesystem chars and brackets so parsing stays unambiguous.
        let messy = book_file_name(id, "War: Part [1] / \"Draft\"?", "Leo *Tolstoy*", "pdf");
        assert_eq!(messy, "War Part 1 Draft - Leo Tolstoy [a1b2c3d4].pdf");
        assert_eq!(parse_book_file(&messy), Some(("a1b2c3d4", "pdf")));

        // Empty author & Unicode titles.
        let ru = book_file_name(id, "Война и мир", "", "fb2");
        assert_eq!(ru, "Война и мир [a1b2c3d4].fb2");
        assert_eq!(parse_book_file(&ru), Some(("a1b2c3d4", "fb2")));

        // Empty title falls back to Untitled; short test IDs work verbatim.
        assert_eq!(book_file_name("book", "", "", "epub"), "Untitled [book].epub");
        assert_eq!(parse_book_file("Untitled [book].epub"), Some(("book", "epub")));
    }

    #[test]
    fn parses_edits_and_legacy_blobs() {
        let edit = edit_file_name("abc123", 1700000000, "epub");
        assert_eq!(edit, "abc123.1700000000.epub");
        assert_eq!(parse_edit_file(&edit), Some(("abc123", 1700000000, "epub")));
        assert_eq!(parse_edit_file("abc123.epub"), None);

        assert!(matches!(
            parse_legacy_blob("book-abc123.epub"),
            Some(LegacyBlob::Book { id: "abc123", format: "epub" })
        ));
        assert!(matches!(
            parse_legacy_blob("book-abc123.999.epub"),
            Some(LegacyBlob::Edit { id: "abc123", file_at: 999, format: "epub" })
        ));
        assert!(matches!(
            parse_legacy_blob("cover-abc123.jpg"),
            Some(LegacyBlob::Cover { file: "abc123.jpg" })
        ));
        assert!(parse_legacy_blob("notes.txt").is_none());
    }
}
