//! Sync through a plain folder: the layout files live at the root and books, covers, and
//! edits live in dedicated subfolders (`books/`, `covers/`, `edits/`). Point the folder at
//! Dropbox, OneDrive, Syncthing, a network share... and whatever keeps that folder in step
//! carries the data between devices.

use super::{
    layout::{validate_file_name, Area, LEGACY_BLOBS_DIR},
    Provider,
};
use crate::library::{err, write_atomic};
use async_trait::async_trait;
use std::{fs, io::ErrorKind, path::PathBuf};

pub struct Folder {
    dir: PathBuf,
}

impl Folder {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    fn root_path(&self, name: &str) -> Result<PathBuf, String> {
        validate_file_name(name)?;
        Ok(self.dir.join(name))
    }

    fn area_dir(&self, area: Area) -> PathBuf {
        self.dir.join(area.dir_name())
    }

    fn area_path(&self, area: Area, name: &str) -> Result<PathBuf, String> {
        validate_file_name(name)?;
        Ok(self.area_dir(area).join(name))
    }

    fn legacy_path(&self, name: &str) -> Result<PathBuf, String> {
        validate_file_name(name)?;
        Ok(self.dir.join(LEGACY_BLOBS_DIR).join(name))
    }

    fn list_dir(path: &PathBuf) -> Result<Vec<String>, String> {
        match fs::read_dir(path) {
            Ok(entries) => Ok(entries
                .filter_map(|e| {
                    let e = e.ok()?;
                    // Only list regular files, never subdirectories or atomic write temp files.
                    if e.file_type().ok()?.is_dir() {
                        return None;
                    }
                    let name = e.file_name().into_string().ok()?;
                    (!name.ends_with(".tmp")).then_some(name)
                })
                .collect()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(vec![]),
            Err(e) => Err(format!("Could not read the sync folder: {e}")),
        }
    }

    pub(super) fn read_root_sync(&self, name: &str) -> Result<Option<Vec<u8>>, String> {
        match fs::read(self.root_path(name)?) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("Could not read {name} from the sync folder: {e}")),
        }
    }

    pub(super) fn write_root_sync(&self, name: &str, data: &[u8]) -> Result<(), String> {
        write_atomic(&self.root_path(name)?, data)
    }

    pub(super) fn list_area_sync(&self, area: Area) -> Result<Vec<String>, String> {
        Self::list_dir(&self.area_dir(area))
    }

    pub(super) fn read_area_sync(&self, area: Area, name: &str) -> Result<Vec<u8>, String> {
        fs::read(self.area_path(area, name)?)
            .map_err(|e| format!("Could not read {name} from the sync folder: {e}"))
    }

    pub(super) fn write_area_sync(&self, area: Area, name: &str, data: &[u8]) -> Result<(), String> {
        fs::create_dir_all(self.area_dir(area)).map_err(err)?;
        write_atomic(&self.area_path(area, name)?, data)
    }

    pub(super) fn delete_area_sync(&self, area: Area, name: &str) -> Result<(), String> {
        match fs::remove_file(self.area_path(area, name)?) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(err(e)),
            _ => Ok(()),
        }
    }

    pub(super) fn list_legacy_sync(&self) -> Result<Vec<String>, String> {
        Self::list_dir(&self.dir.join(LEGACY_BLOBS_DIR))
    }

    pub(super) fn read_legacy_sync(&self, name: &str) -> Result<Vec<u8>, String> {
        fs::read(self.legacy_path(name)?)
            .map_err(|e| format!("Could not read {name} from the sync folder: {e}"))
    }

    pub(super) fn delete_legacy_sync(&self, name: &str) -> Result<(), String> {
        match fs::remove_file(self.legacy_path(name)?) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(err(e)),
            _ => Ok(()),
        }
    }

    /// Move a v1 blob from `readahead-books/` into a v2 subfolder without copying bytes when on the same filesystem.
    pub(super) fn move_legacy_sync(&self, legacy_name: &str, area: Area, new_name: &str) -> Result<(), String> {
        let from = self.legacy_path(legacy_name)?;
        let to = self.area_path(area, new_name)?;
        fs::create_dir_all(self.area_dir(area)).map_err(err)?;
        match fs::rename(&from, &to) {
            Ok(()) => Ok(()),
            Err(_) => {
                // Fallback if rename fails across mounts or Windows locks.
                let bytes = fs::read(&from).map_err(|e| format!("Could not read {legacy_name}: {e}"))?;
                write_atomic(&to, &bytes)?;
                match fs::remove_file(&from) {
                    Err(e) if e.kind() != ErrorKind::NotFound => Err(err(e)),
                    _ => Ok(()),
                }
            }
        }
    }

    /// Remove the old `readahead-books/` directory once empty after migration.
    pub(super) fn cleanup_legacy_sync(&self) {
        let _ = fs::remove_dir(self.dir.join(LEGACY_BLOBS_DIR));
    }
}

#[async_trait]
impl Provider for Folder {
    async fn read_root(&self, name: &str) -> Result<Option<Vec<u8>>, String> {
        self.read_root_sync(name)
    }

    async fn write_root(&self, name: &str, data: Vec<u8>) -> Result<(), String> {
        self.write_root_sync(name, &data)
    }

    async fn list_area(&self, area: Area) -> Result<Vec<String>, String> {
        self.list_area_sync(area)
    }

    async fn read_area(&self, area: Area, name: &str) -> Result<Vec<u8>, String> {
        self.read_area_sync(area, name)
    }

    async fn write_area(&self, area: Area, name: &str, data: Vec<u8>) -> Result<(), String> {
        self.write_area_sync(area, name, &data)
    }

    async fn delete_area(&self, area: Area, name: &str) -> Result<(), String> {
        self.delete_area_sync(area, name)
    }

    async fn list_legacy_blobs(&self) -> Result<Vec<String>, String> {
        self.list_legacy_sync()
    }

    async fn read_legacy_blob(&self, name: &str) -> Result<Vec<u8>, String> {
        self.read_legacy_sync(name)
    }

    async fn delete_legacy_blob(&self, name: &str) -> Result<(), String> {
        self.delete_legacy_sync(name)
    }

    async fn move_legacy_blob(&self, legacy_name: &str, area: Area, new_name: &str) -> Result<(), String> {
        self.move_legacy_sync(legacy_name, area, new_name)
    }

    async fn cleanup_legacy(&self) {
        self.cleanup_legacy_sync();
    }
}
