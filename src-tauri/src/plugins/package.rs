//! A plugin's files, from a .zip or a folder: read whole, checked, and only then put in place. Nothing a package names
//! can land outside the plugin's own folder.

use std::{
    collections::BTreeMap,
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
};

use super::manifest::Manifest;
use crate::library::err;

const MAX_FILES: usize = 200;
const MAX_SIZE: u64 = 10 * 1024 * 1024;
/// How deep a plugin's folders may go.
const MAX_DEPTH: usize = 6;

pub struct Package {
    pub manifest: Manifest,
    /// Every file by its path in the plugin, with `/` between folders.
    pub files: BTreeMap<String, Vec<u8>>,
}

/// A path inside a plugin that is safe to write and to serve: plain names, no way up or out.
pub fn is_safe_path(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    parts.len() <= MAX_DEPTH
        && parts.iter().all(|p| {
            !p.is_empty()
                && p.len() <= 100
                && !p.starts_with('.')
                && !p.ends_with('.')
                && p.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-' | b'@'))
        })
}

/// What a package may carry along without it mattering: a repository's own files, a system's leftovers.
fn is_ignored(path: &str) -> bool {
    path.split('/').any(|p| p.starts_with('.') || matches!(p, "__MACOSX" | "node_modules" | "Thumbs.db" | "desktop.ini"))
}

impl Package {
    fn from_files(files: BTreeMap<String, Vec<u8>>) -> Result<Self, String> {
        let manifest = Manifest::read(files.get("manifest.json").ok_or("There is no manifest.json in it")?)?;
        if !files.contains_key("main.js") {
            return Err("There is no main.js in it".into());
        }
        Ok(Self { manifest, files })
    }

    pub fn from_zip(bytes: &[u8]) -> Result<Self, String> {
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "That is not a .zip file")?;
        let mut files = BTreeMap::new();
        let mut size = 0;
        for i in 0..zip.len() {
            let mut file = zip.by_index(i).map_err(err)?;
            if file.is_dir() {
                continue;
            }
            let path = file.name().map_err(err)?.replace('\\', "/");
            if is_ignored(&path) {
                continue;
            }
            if !is_safe_path(&path) {
                return Err(format!("It has a file with an unusable name: {path}"));
            }
            // The size a zip gives for a file is only what it says: count what comes out.
            let mut content = Vec::new();
            (&mut file).take(MAX_SIZE - size + 1).read_to_end(&mut content).map_err(err)?;
            size += content.len() as u64;
            files.insert(path, content);
            check_size(files.len(), size)?;
        }
        Self::from_files(without_top_folder(files))
    }

    pub fn from_folder(folder: &Path) -> Result<Self, String> {
        let mut files = BTreeMap::new();
        let mut size = 0;
        for (path, file) in files_in(folder)? {
            size += fs::metadata(&file).map_err(err)?.len();
            check_size(files.len() + 1, size)?;
            files.insert(path, fs::read(&file).map_err(err)?);
        }
        Self::from_files(files)
    }

    /// Put the files in `folder`, in place of what is there. They are written beside it first, so a failure half way
    /// leaves the old plugin as it was.
    pub fn write_to(&self, folder: &Path) -> Result<(), String> {
        let beside = |ending: &str| {
            let name = folder.file_name().unwrap_or_default().to_string_lossy();
            folder.with_file_name(format!(".{name}.{ending}"))
        };
        let (new, old) = (beside("new"), beside("old"));
        let clear = |dir: &Path| if dir.exists() { fs::remove_dir_all(dir).map_err(err) } else { Ok(()) };
        clear(&new)?;
        clear(&old)?;
        for (path, content) in &self.files {
            let file = new.join(path);
            fs::create_dir_all(file.parent().unwrap_or(&new)).map_err(err)?;
            fs::write(file, content).map_err(err)?;
        }
        if folder.exists() {
            fs::rename(folder, &old).map_err(err)?;
        }
        if let Err(e) = fs::rename(&new, folder) {
            let _ = fs::rename(&old, folder);
            return Err(err(e));
        }
        let _ = clear(&old);
        Ok(())
    }
}

fn check_size(count: usize, size: u64) -> Result<(), String> {
    if count > MAX_FILES || size > MAX_SIZE {
        return Err(format!("It is too large: a plugin may have {MAX_FILES} files and {} MB", MAX_SIZE / 1024 / 1024));
    }
    Ok(())
}

/// Zipping a folder, as GitHub and most people do, puts everything one folder down.
fn without_top_folder(files: BTreeMap<String, Vec<u8>>) -> BTreeMap<String, Vec<u8>> {
    if files.contains_key("manifest.json") {
        return files;
    }
    let Some(top) = files.keys().next().and_then(|p| p.split_once('/')).map(|(top, _)| format!("{top}/")) else { return files };
    if !files.contains_key(&format!("{top}manifest.json")) || !files.keys().all(|p| p.starts_with(&top)) {
        return files;
    }
    files.into_iter().map(|(path, content)| (path[top.len()..].to_string(), content)).collect()
}

/// The files of a plugin's folder: its path in the plugin, and where it is. Links are not followed.
pub fn files_in(folder: &Path) -> Result<Vec<(String, PathBuf)>, String> {
    fn walk(dir: &Path, at: &str, out: &mut Vec<(String, PathBuf)>) -> Result<(), String> {
        for entry in fs::read_dir(dir).map_err(|e| format!("Could not read the folder: {e}"))? {
            let entry = entry.map_err(err)?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = if at.is_empty() { name } else { format!("{at}/{name}") };
            let kind = entry.file_type().map_err(err)?;
            if is_ignored(&path) || !is_safe_path(&path) || kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                walk(&entry.path(), &path, out)?;
            } else {
                out.push((path, entry.path()));
            }
            if out.len() > MAX_FILES {
                return check_size(out.len(), 0);
            }
        }
        Ok(())
    }
    let mut out = Vec::new();
    walk(folder, "", &mut out)?;
    Ok(out)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::io::Write;

    pub const MANIFEST: &str = r#"{ "id": "MyPlugin", "name": "My plugin", "version": "1.0.0" }"#;

    pub fn zip(files: &[(&str, &str)]) -> Vec<u8> {
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, content) in files {
            out.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            out.write_all(content.as_bytes()).unwrap();
        }
        out.finish().unwrap().into_inner()
    }

    pub fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("readahead-plugins-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_zip_with_or_without_its_folder() {
        for top in ["", "MyPlugin/"] {
            let p = Package::from_zip(&zip(&[
                (&format!("{top}manifest.json"), MANIFEST),
                (&format!("{top}main.js"), "export default {}"),
                (&format!("{top}lib/words.js"), ""),
                (&format!("{top}.git/config"), "left out"),
            ]))
            .unwrap();
            assert_eq!(p.files.keys().collect::<Vec<_>>(), ["lib/words.js", "main.js", "manifest.json"], "{top}");
        }
    }

    #[test]
    fn a_zip_cannot_write_outside_its_folder() {
        for bad in ["../evil.js", "a/../../evil.js", "/etc/evil", "C:/evil.js", "..\\evil.js", "a//b.js", "main.js.", "ev\u{202e}il.js"] {
            let e = Package::from_zip(&zip(&[("manifest.json", MANIFEST), ("main.js", ""), (bad, "x")]));
            // Either refused or, for names starting with a dot, left out.
            if let Ok(p) = e {
                assert_eq!(p.files.len(), 2, "{bad}");
            }
        }
    }

    #[test]
    fn a_zip_bomb_is_refused() {
        let big = "0".repeat(MAX_SIZE as usize + 1);
        let bytes = zip(&[("manifest.json", MANIFEST), ("main.js", &big)]);
        assert!(bytes.len() < 1024 * 1024);
        assert!(Package::from_zip(&bytes).err().unwrap().contains("too large"));
    }

    #[test]
    fn what_is_missing_is_said() {
        assert!(Package::from_zip(b"not a zip").err().unwrap().contains(".zip"));
        assert!(Package::from_zip(&zip(&[("main.js", "")])).err().unwrap().contains("manifest.json"));
        assert!(Package::from_zip(&zip(&[("manifest.json", MANIFEST)])).err().unwrap().contains("main.js"));
    }

    #[test]
    fn an_update_replaces_every_file() {
        let dir = temp("update");
        let home = dir.join("MyPlugin");
        Package::from_zip(&zip(&[("manifest.json", MANIFEST), ("main.js", "1"), ("old.js", "")])).unwrap().write_to(&home).unwrap();
        Package::from_zip(&zip(&[("manifest.json", MANIFEST), ("main.js", "2")])).unwrap().write_to(&home).unwrap();
        assert_eq!(fs::read_to_string(home.join("main.js")).unwrap(), "2");
        assert!(!home.join("old.js").exists());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1, "nothing is left beside it");
        assert_eq!(Package::from_folder(&home).unwrap().files.len(), 2);
        let _ = fs::remove_dir_all(dir);
    }
}
