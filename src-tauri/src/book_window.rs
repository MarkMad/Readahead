//! Books in windows of their own (a setting on a computer), and the library's window, which can be closed while they
//! stay open. A book's window loads the same page as the library's: the script set here tells it which book to show.

use tauri::{utils::config::WindowConfig, AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder};

/// The library's window: the one the app starts with.
pub const LIBRARY: &str = "main";
const BOOK: &str = "book-";

/// A book's window is named after it, so opening the book again brings that window forward. A book's id is hex.
fn label_of(id: &str) -> Option<String> {
    let fits = !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric());
    fits.then(|| format!("{BOOK}{id}"))
}

/// The book a window shows, if it is a book's window.
pub fn book_of(label: &str) -> Option<&str> {
    label.strip_prefix(BOOK)
}

fn bring_forward(window: &WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

/// The app's window as the config has it (frameless on Windows, its least size), under another name.
fn config_for(app: &AppHandle, label: &str) -> Result<WindowConfig, String> {
    let mut config = app.config().app.windows.first().cloned().ok_or("the app has no window")?;
    config.label = label.to_string();
    Ok(config)
}

/// Bring the library's window forward, opening it again if it was closed while books stayed open.
pub fn library_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(window) = app.get_webview_window(LIBRARY) {
        bring_forward(&window);
        return Ok(window);
    }
    let config = config_for(app, LIBRARY)?;
    WebviewWindowBuilder::from_config(app, &config).and_then(|b| b.build()).map_err(|e| e.to_string())
}

/// Open a book in a window of its own, at `at` (a note's place) or where it was left off. A book that already has its
/// window: that window comes forward, and goes to `at`.
#[tauri::command]
pub async fn open_book_window(app: AppHandle, id: String, title: String, at: Option<String>) -> Result<(), String> {
    let label = label_of(&id).ok_or("This is not a book in the library")?;
    if let Some(window) = app.get_webview_window(&label) {
        bring_forward(&window);
        if let Some(at) = at {
            let _ = window.emit_to(&label, "book-go-to", at);
        }
        return Ok(());
    }
    let mut config = config_for(&app, &label)?;
    if !title.trim().is_empty() {
        config.title = title;
    }
    let start = serde_json::json!({ "id": id, "at": at });
    WebviewWindowBuilder::from_config(&app, &config)
        .map_err(|e| e.to_string())?
        .initialization_script(format!("window.__READAHEAD_BOOK__ = {start};"))
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// "Back to library" in a book's window.
#[tauri::command]
pub async fn show_library(app: AppHandle) -> Result<(), String> {
    library_window(&app).map(|_| ())
}

/// A book's window closed: the library shows where the book was left.
pub fn closed(window: &tauri::Window) {
    if let Some(id) = book_of(window.label()) {
        let _ = window.app_handle().emit_to(LIBRARY, "book-window-closed", id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_is_named_after_its_book() {
        let label = label_of("0123abcd").unwrap();
        assert_eq!(book_of(&label), Some("0123abcd"));
        assert_eq!(book_of(LIBRARY), None);
    }

    #[test]
    fn only_a_book_id_names_a_window() {
        for id in ["", "../x", "a b", "main\"", &"a".repeat(65)] {
            assert_eq!(label_of(id), None, "{id:?}");
        }
    }
}
