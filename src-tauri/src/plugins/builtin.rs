//! The plugins that come with the app. They are plugins like any other, in the same sandbox and with the same API, but
//! their files are in the app itself, they need no developer mode, and they can be turned off but not removed.

use rusqlite::Connection;

use super::manifest::Manifest;
use crate::library::{err, now};

type Files = &'static [(&'static str, &'static [u8])];

macro_rules! files {
    ($id:literal: $($file:literal),+) => {
        ($id, &[$(($file, include_bytes!(concat!("../../../src/lib/plugins/builtin/", $id, "/", $file)))),+])
    };
}

const BUILTIN: &[(&str, Files)] = &[files!("Dictionary": "manifest.json", "main.js", "wiktionary.js", "words.js", "README.md")];

pub fn is_builtin(id: &str) -> bool {
    BUILTIN.iter().any(|(b, _)| *b == id)
}

/// A file of a plugin that comes with the app.
pub fn file(id: &str, name: &str) -> Option<Vec<u8>> {
    let (_, content) = BUILTIN.iter().find(|(b, _)| *b == id)?.1.iter().find(|(f, _)| *f == name)?;
    // While working on the app, as it is on disk now.
    #[cfg(debug_assertions)]
    if let Ok(now) = std::fs::read(format!("{}/../src/lib/plugins/builtin/{id}/{name}", env!("CARGO_MANIFEST_DIR"))) {
        return Some(now);
    }
    Some(content.to_vec())
}

/// What a built-in plugin may do: all it asks for, as it is the app's own.
pub fn granted(id: &str) -> Vec<String> {
    file(id, "manifest.json").and_then(|json| Manifest::read(&json).ok()).map(|m| m.permissions).unwrap_or_default()
}

/// Give each its row, which has whether it is on and what it keeps.
pub fn add_all(db: &Connection) -> Result<(), String> {
    for (id, _) in BUILTIN {
        db.execute("INSERT OR IGNORE INTO plugins (id, enabled, added_at) VALUES (?1, 1, ?2)", rusqlite::params![id, now()]).map_err(err)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_comes_with_the_app_is_whole() {
        for (id, files) in BUILTIN {
            let manifest = Manifest::read(files.iter().find(|(f, _)| *f == "manifest.json").unwrap().1).unwrap();
            assert_eq!(&manifest.id, id);
            assert!(files.iter().any(|(f, _)| *f == "main.js"));
            // Every file it loads is in the app: a missing one shows only when the plugin starts.
            for (name, content) in files.iter().filter(|(f, _)| f.ends_with(".js")) {
                let code = std::str::from_utf8(content).unwrap();
                for other in code.split("from './").skip(1).map(|rest| rest.split('\'').next().unwrap()) {
                    assert!(files.iter().any(|(f, _)| *f == other), "{id}/{name} loads {other}");
                }
            }
        }
    }
}
