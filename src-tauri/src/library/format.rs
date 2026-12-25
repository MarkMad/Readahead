//! Book format detection and file-name helpers.

pub(crate) const SUPPORTED: &[&str] = &[
    "epub", "mobi", "azw3", "azw", "fb2", "fbz", "cbz", "cbr", "cb7", "pdf", "djvu", "djv", "txt", "md", "markdown", "docx", "pptx", "xlsx", "csv",
    "rtf",
];

/// The title of a book whose name nothing told.
pub(super) const UNTITLED: &str = "Untitled";

/// A book's title and lower-case extension from its file name, or from a content:// link, which ends in the name or
/// in an id like primary%3ADownload%2Fbook.epub or document/1234. An id says nothing: that is "Untitled".
pub(super) fn name_parts(name: &str) -> (String, String) {
    let name = percent_decode(name);
    let name = name.rsplit(['/', '\\', ':']).next().unwrap_or("").trim();
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !ext.contains(' ') => (stem.trim(), ext.to_lowercase()),
        _ => (name, String::new()),
    };
    let title = if stem.is_empty() || stem.chars().all(|c| c.is_ascii_digit()) {
        UNTITLED.to_string()
    } else {
        stem.to_string()
    };
    (title, ext)
}

/// Undo percent-encoding (`%20` and so on) in a header value.
pub(crate) fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Work out a book's format from its first bytes, for files that arrive without a usable name.
pub(crate) fn sniff_format(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"%PDF") {
        return Some("pdf");
    }
    if bytes.starts_with(b"AT&TFORM") && matches!(bytes.get(12..16), Some(b"DJVU" | b"DJVM")) {
        return Some("djvu");
    }
    if bytes.starts_with(b"{\\rtf") {
        return Some("rtf");
    }
    if bytes.starts_with(b"PK\x03\x04") {
        // Office files are zips too; the names of their parts are listed at the end.
        let tail = &bytes[bytes.len().saturating_sub(256 * 1024)..];
        for (part, format) in [
            ("word/document.xml", "docx"),
            ("ppt/presentation.xml", "pptx"),
            ("xl/workbook.xml", "xlsx"),
        ] {
            if tail.windows(part.len()).any(|w| w == part.as_bytes()) {
                return Some(format);
            }
        }
        // An EPUB is a zip whose first entry is "mimetype", holding this text; other zips are comics.
        let head = &bytes[..bytes.len().min(120)];
        return Some(if head.windows(20).any(|w| w == b"application/epub+zip") { "epub" } else { "cbz" });
    }
    if bytes.starts_with(b"Rar!\x1a\x07") {
        return Some("cbr");
    }
    if bytes.starts_with(b"7z\xbc\xaf\x27\x1c") {
        return Some("cb7");
    }
    if bytes.len() > 68 && matches!(&bytes[60..68], b"BOOKMOBI" | b"TEXtREAd") {
        return Some("mobi");
    }
    let head = &bytes[..bytes.len().min(4096)];
    if String::from_utf8_lossy(&head[..head.len().min(512)]).contains("<FictionBook") {
        return Some("fb2");
    }
    // Anything else readable as text (no NUL bytes) is shown as plain text.
    (!head.is_empty() && !head.contains(&0)).then_some("txt")
}

/// A title as a file name: without the characters file systems refuse, and short enough for them.
pub(super) fn safe_file_name(title: &str) -> String {
    let clean: String = title
        .chars()
        .map(|c| if c.is_control() || r#"/\:*?"<>|"#.contains(c) { ' ' } else { c })
        .collect();
    let short: String = clean.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
    let name = short.trim_matches(|c| c == '.' || c == ' ');
    if name.is_empty() { "book".into() } else { name.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_are_recognised_from_content() {
        assert_eq!(sniff_format(b"%PDF-1.7 ..."), Some("pdf"));
        assert_eq!(sniff_format(b"{\\rtf1\\ansi Hello}"), Some("rtf"));
        assert_eq!(sniff_format(b"AT&TFORM\x00\x00\x10\x00DJVMDIRM"), Some("djvu"));
        let mut epub = b"PK\x03\x04".to_vec();
        epub.extend_from_slice(&[0; 26]);
        epub.extend_from_slice(b"mimetypeapplication/epub+zip");
        assert_eq!(sniff_format(&epub), Some("epub"));
        assert_eq!(sniff_format(b"PK\x03\x04 and a page.jpg"), Some("cbz"));
        assert_eq!(sniff_format(b"PK\x03\x04 .. word/document.xml"), Some("docx"));
        assert_eq!(sniff_format(b"PK\x03\x04 .. ppt/presentation.xml"), Some("pptx"));
        assert_eq!(sniff_format(b"PK\x03\x04 .. xl/workbook.xml"), Some("xlsx"));
        assert_eq!(sniff_format(b"Rar!\x1a\x07\x01\x00"), Some("cbr"));
        assert_eq!(sniff_format(b"7z\xbc\xaf\x27\x1c\x00\x04"), Some("cb7"));
        let mut mobi = vec![0u8; 60];
        mobi.extend_from_slice(b"BOOKMOBI");
        mobi.extend_from_slice(&[0; 20]);
        assert_eq!(sniff_format(&mobi), Some("mobi"));
        assert_eq!(sniff_format(b"<?xml version=\"1.0\"?><FictionBook>"), Some("fb2"));
        assert_eq!(sniff_format(b"Just some words."), Some("txt"));
        assert_eq!(sniff_format(&[0, 1, 2, 0, 9]), None);
        assert_eq!(sniff_format(b""), None);
    }

    #[test]
    fn names_come_from_the_file_name_or_the_link() {
        let parts = |s: &str| {
            let (t, e) = name_parts(s);
            (t, e)
        };
        assert_eq!(parts("Dune.pdf"), ("Dune".into(), "pdf".into()));
        assert_eq!(parts("My Book (draft).EPUB"), ("My Book (draft)".into(), "epub".into()));
        assert_eq!(
            parts("content://com.android.providers.downloads.documents/document/1234"),
            ("Untitled".into(), "".into())
        );
        assert_eq!(
            parts("content://com.android.externalstorage.documents/document/primary%3ADownload%2FSolaris.pdf"),
            ("Solaris".into(), "pdf".into())
        );
        assert_eq!(parts("Notes. Chapter one"), ("Notes. Chapter one".into(), "".into()));
    }

    #[test]
    fn percent_encoded_names_are_decoded() {
        assert_eq!(percent_decode("My%20Book%20%28draft%29.epub"), "My Book (draft).epub");
        assert_eq!(percent_decode("%D0%9A%D0%BD%D0%B8%D0%B3%D0%B0.txt"), "Книга.txt");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("a%zzb"), "a%zzb");
    }
}
