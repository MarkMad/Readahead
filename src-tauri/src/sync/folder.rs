//! Sync through a plain folder: the document is a file in it and the books sit in
//! a subfolder. Point the folder at Dropbox, OneDrive, Syncthing, a network
//! share... and whatever keeps that folder in step carries the data between devices.

use super::{Provider, FILE_NAME};
use crate::library::{err, write_atomic};
use async_trait::async_trait;
use std::{fs, io::ErrorKind, path::PathBuf};

const BLOBS: &str = "readahead-books";

pub struct Folder {
    dir: PathBuf,
}

impl Folder {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    fn blob(&self, name: &str) -> Result<PathBuf, String> {
        // Names come from the sync code, but never let one point outside the folder.
        if name.contains(['/', '\\']) || name.starts_with('.') {
            return Err(format!("Bad file name: {name}"));
        }
        Ok(self.dir.join(BLOBS).join(name))
    }
}

#[async_trait]
impl Provider for Folder {
    async fn read(&self) -> Result<Option<Vec<u8>>, String> {
        match fs::read(self.dir.join(FILE_NAME)) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("Could not read the sync folder: {e}")),
        }
    }

    async fn write(&self, data: Vec<u8>) -> Result<(), String> {
        write_atomic(&self.dir.join(FILE_NAME), &data)
    }

    async fn list_blobs(&self) -> Result<Vec<String>, String> {
        match fs::read_dir(self.dir.join(BLOBS)) {
            Ok(entries) => Ok(entries
                .filter_map(|e| e.ok()?.file_name().into_string().ok())
                .filter(|n| !n.ends_with(".tmp"))
                .collect()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(vec![]),
            Err(e) => Err(format!("Could not read the sync folder: {e}")),
        }
    }

    async fn read_blob(&self, name: &str) -> Result<Vec<u8>, String> {
        fs::read(self.blob(name)?).map_err(|e| format!("Could not read {name} from the sync folder: {e}"))
    }

    async fn write_blob(&self, name: &str, data: Vec<u8>) -> Result<(), String> {
        fs::create_dir_all(self.dir.join(BLOBS)).map_err(err)?;
        write_atomic(&self.blob(name)?, &data)
    }

    async fn delete_blob(&self, name: &str) -> Result<(), String> {
        match fs::remove_file(self.blob(name)?) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(err(e)),
            _ => Ok(()),
        }
    }
}
