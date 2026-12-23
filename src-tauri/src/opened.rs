//! Books the computer asks the app to open ("Open with", a double click). Android's come in through MainActivity.kt.

use std::path::Path;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};

use crate::jumplist;

/// Files waiting for the page to take them.
#[derive(Default)]
pub struct Opened(pub Mutex<Vec<String>>);

/// What the jump list asked for (jumplist.rs), waiting for the page: `book:<id>` or `add`.
#[derive(Default)]
pub struct Asked(pub Mutex<Vec<String>>);

/// The files among a program's arguments, made whole against the folder it was started in.
pub fn files_in(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    let mut files = Vec::new();
    let mut args = args.into_iter().skip(1);
    while let Some(a) = args.next() {
        if a == jumplist::OPEN_BOOK {
            args.next(); // a book's id, not a file
        } else if !a.starts_with('-') && cwd.join(&a).is_file() {
            files.push(cwd.join(a).to_string_lossy().into_owned());
        }
    }
    files
}

/// What the jump list asks for among a program's arguments.
pub fn asks_in(args: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut asks = Vec::new();
    let mut args = args.into_iter().skip(1);
    while let Some(a) = args.next() {
        if a == jumplist::ADD_BOOKS {
            asks.push("add".to_string());
        } else if a == jumplist::OPEN_BOOK {
            if let Some(id) = args.next() {
                asks.push(format!("book:{id}"));
            }
        }
    }
    asks
}

/// A second start of the app: hand its files to the one already running, and bring that forward.
#[cfg(desktop)]
pub fn started_again(app: &AppHandle, args: Vec<String>, cwd: String) {
    let args_again = args.clone();
    if let (Some(opened), files) = (app.try_state::<Opened>(), files_in(args, Path::new(&cwd))) {
        if !files.is_empty() {
            if let Ok(mut waiting) = opened.0.lock() {
                waiting.extend(files);
            }
            let _ = app.emit("open-files", ());
        }
    }
    if let (Some(asked), asks) = (app.try_state::<Asked>(), asks_in(args_again.iter().cloned())) {
        if !asks.is_empty() {
            if let Ok(mut waiting) = asked.0.lock() {
                waiting.extend(asks);
            }
            let _ = app.emit("open-asks", ());
        }
    }
    // The library's window may have been closed while books stayed open in their own: it opens again, and takes the
    // files then. (Off the main thread: a window is not made while handling a message to another.)
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = crate::book_window::library_window(&app) {
            eprintln!("Could not show the library: {e}");
        }
    });
}

/// Books macOS and iOS hand over: they come as an event with links, not as arguments, also when the app is started by it.
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn handed_over(app: &AppHandle, urls: &[tauri::Url]) {
    let files: Vec<String> = urls
        .iter()
        .filter(|url| url.scheme() == "file")
        .map(|url| match url.to_file_path() {
            // On iOS the file is read through its link, which carries the permission for it.
            Ok(path) if cfg!(desktop) => path.to_string_lossy().into_owned(),
            _ => url.to_string(),
        })
        .collect();
    if files.is_empty() {
        return;
    }
    if let Ok(mut waiting) = app.state::<Opened>().0.lock() {
        waiting.extend(files);
    }
    let _ = app.emit("open-files", ());
    // The library's window may have been closed while a book stayed open in its own. With no window at all the app is
    // still starting, and makes it itself.
    #[cfg(desktop)]
    if !app.webview_windows().is_empty() {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(e) = crate::book_window::library_window(&app) {
                eprintln!("Could not show the library: {e}");
            }
        });
    }
}

#[tauri::command]
pub fn take_opened_files(opened: State<'_, Opened>) -> Vec<String> {
    opened.0.lock().map(|mut waiting| std::mem::take(&mut *waiting)).unwrap_or_default()
}

#[tauri::command]
pub fn take_asks(asked: State<'_, Asked>) -> Vec<String> {
    asked.0.lock().map(|mut waiting| std::mem::take(&mut *waiting)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_existing_files_are_taken_from_the_arguments() {
        let dir = std::env::temp_dir();
        let name = format!("readahead-open-{}.epub", std::process::id());
        std::fs::write(dir.join(&name), "x").unwrap();
        let args = ["readahead.exe", "--flag", name.as_str(), "missing.epub"].map(String::from);
        assert_eq!(files_in(args, &dir), vec![dir.join(&name).to_string_lossy().into_owned()]);
        std::fs::remove_file(dir.join(&name)).unwrap();
    }

    #[test]
    fn the_jump_list_arguments_are_asks_not_files() {
        let args = ["readahead.exe", "--open-book", "0123abcd", "--add-books"].map(String::from);
        assert_eq!(asks_in(args.clone()), vec!["book:0123abcd".to_string(), "add".to_string()]);
        assert!(files_in(args, &std::env::temp_dir()).is_empty());
    }
}
