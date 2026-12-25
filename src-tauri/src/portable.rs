//! The portable app for Windows (scripts/portable.mjs): everything it keeps is in the folder `Data` beside it, and
//! nothing on the computer, so it can live on a USB stick and move to another computer with its books.
//!
//! It is the same program as the installed one. Its name tells it apart (`Readahead-portable.exe`) or, if somebody
//! renamed it, the library in the folder beside it.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use tauri::utils::config::{AppDirectoriesOverride, FsScope};
use tauri::{Context, Runtime};

static ON: OnceLock<bool> = OnceLock::new();

/// Whether this is the portable app.
pub fn on() -> bool {
    ON.get().copied().unwrap_or(false)
}

/// Where the app at `exe` keeps everything, if it is the portable one.
fn data_of(exe: &Path) -> Option<PathBuf> {
    let data = exe.parent()?.join("Data");
    let named = exe.file_stem()?.to_string_lossy().to_lowercase().contains("portable");
    (named || data.join("library.db").is_file()).then_some(data)
}

/// Started from inside the ZIP: Windows and the ZIP programs unpack the app alone into a temporary folder, which is
/// emptied later, and the books with it.
fn is_temporary(exe: &Path, temp: &Path) -> bool {
    // Both whole: Windows gives the temporary folder in its short form (TIMUR~1).
    let whole = |p: &Path| p.canonicalize().unwrap_or_else(|_| p.to_path_buf());
    whole(exe).starts_with(whole(temp))
}

/// Make the folder, and see that it can be written to.
fn ready(data: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(data)?;
    let probe = data.join(".writable");
    std::fs::write(&probe, b"")?;
    std::fs::remove_file(probe)
}

/// A name for this copy of the app alone. The app tells whether it is running already by its identifier: a copy in
/// another folder, or the installed app, is another app with other books.
fn identifier_for(data: &Path) -> String {
    use sha2::{Digest, Sha256};
    let hash = Sha256::digest(data.to_string_lossy().to_lowercase().as_bytes());
    let short: String = hash.iter().take(8).map(|b| format!("{b:02x}")).collect();
    format!("dev.readahead.app.portable-{short}")
}

fn keep_in<R: Runtime>(context: &mut Context<R>, data: PathBuf) {
    let config = context.config_mut();
    config.identifier = identifier_for(&data);
    // The library, the voices, the window's place, and the web view's own files (the settings are in those).
    config.app.app_directories_override = Some(AppDirectoriesOverride::Root(data));
    // The covers' folder is a pattern there, and one named "[Books]" would mean something else: lib.rs allows the
    // folder itself.
    config.app.security.asset_protocol.scope = FsScope::AllowedPaths(vec![]);
}

/// Before anything else is set up: if this is the portable app, keep everything beside it. If it cannot run from where
/// it is, say why and stop.
pub fn set_up<R: Runtime>(context: &mut Context<R>) {
    let data = std::env::current_exe().ok().filter(|_| cfg!(windows)).and_then(|exe| Some((data_of(&exe)?, exe)));
    let _ = ON.set(data.is_some());
    let Some((data, exe)) = data else { return };
    if is_temporary(&exe, &std::env::temp_dir()) {
        stop("Take the Readahead folder out of the ZIP file first (right-click the file, then Extract All), and start it from there.\n\nHere, Windows would delete your books later.");
    }
    if let Err(e) = ready(&data) {
        stop(&format!("Readahead keeps your books beside itself, and cannot write to this folder:\n\n{}\n\n{e}\n\nMove the Readahead folder somewhere else, such as Documents or a USB stick.", data.display()));
    }
    // The installer brings it along; Windows 11 and most of Windows 10 have it.
    if tauri::webview_version().is_err() {
        stop("Readahead needs Microsoft Edge WebView2, which this computer does not have.\n\nGet it from Microsoft, then start Readahead again:\nhttps://developer.microsoft.com/microsoft-edge/webview2");
    }
    keep_in(context, data);
}

fn stop(why: &str) -> ! {
    #[cfg(windows)]
    unsafe {
        use windows::{core::HSTRING, Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONWARNING, MB_SETFOREGROUND}};
        MessageBoxW(None, &HSTRING::from(why), &HSTRING::from("Readahead"), MB_ICONWARNING | MB_SETFOREGROUND);
    }
    eprintln!("{why}");
    std::process::exit(1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("readahead-portable-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn its_name_or_its_library_tells_it_apart() {
        let dir = folder("name");
        let data = dir.join("Data");
        assert_eq!(data_of(&dir.join("readahead.exe")), None, "the installed app");
        for name in ["Readahead-portable.exe", "readahead-PORTABLE (1).exe"] {
            assert_eq!(data_of(&dir.join(name)), Some(data.clone()), "{name}");
        }
        // Renamed, it still finds its books.
        fs::create_dir_all(&data).unwrap();
        assert_eq!(data_of(&dir.join("Books.exe")), None);
        fs::write(data.join("library.db"), b"").unwrap();
        assert_eq!(data_of(&dir.join("Books.exe")), Some(data));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_folder_that_will_be_emptied_is_noticed() {
        let dir = folder("temp");
        let exe = dir.join("Temp1_Readahead.zip/Readahead-portable.exe");
        fs::create_dir_all(exe.parent().unwrap()).unwrap();
        fs::write(&exe, b"").unwrap();
        assert!(is_temporary(&exe, &dir));
        assert!(!is_temporary(&exe, &dir.join("other")));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn each_copy_is_an_app_of_its_own() {
        let id = identifier_for(Path::new("E:\\Readahead\\Data"));
        assert_eq!(id, identifier_for(Path::new("e:\\readahead\\data")));
        assert_ne!(id, identifier_for(Path::new("F:\\Readahead\\Data")));
        assert_ne!(id, "dev.readahead.app");
    }

    #[test]
    fn a_folder_that_cannot_be_made_is_an_error() {
        let dir = folder("write");
        ready(&dir.join("Data")).unwrap();
        assert_eq!(fs::read_dir(dir.join("Data")).unwrap().count(), 0, "it leaves nothing behind");
        fs::write(dir.join("file"), b"").unwrap();
        assert!(ready(&dir.join("file")).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
