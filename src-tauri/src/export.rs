//! Exporting notes (src/lib/notes/export.ts): the save dialog and writing the file. Markdown is written as given; a PDF
//! is the page itself printed by WebView2 (Windows), the export laid out on it for print only. Phones and other systems
//! make a PDF with their own print dialog instead.

use std::io::Write;

use base64::Engine;
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_fs::{FsExt, OpenOptions};

/// Ask where to save `name`, with the one kind of file offered. None: the reader cancelled.
pub(crate) async fn ask_where(app: &AppHandle, window: &WebviewWindow, name: &str, kind: (&str, &str)) -> Result<Option<FilePath>, String> {
    let dialog = app.dialog().file().set_file_name(name).add_filter(kind.0, &[kind.1]);
    #[cfg(desktop)]
    let dialog = dialog.set_parent(window);
    #[cfg(mobile)]
    let _ = window;
    tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file()).await.map_err(|e| e.to_string())
}

/// What to tell the reader about where the file went: its path on a computer; a phone's document link says nothing.
pub(crate) fn shown(path: &FilePath) -> String {
    match path {
        FilePath::Path(p) => p.to_string_lossy().into_owned(),
        FilePath::Url(_) => String::new(),
    }
}

/// The kinds of text file that can be saved, by their ending: nothing that would run.
const TEXTS: &[(&str, &str)] = &[("Markdown", "md"), ("Text", "txt"), ("CSV", "csv"), ("JSON", "json"), ("XML", "xml")];

/// The kinds of sound file that can be saved, by their ending.
const SOUNDS: &[(&str, &str)] = &[("WebM", "webm"), ("Ogg", "ogg"), ("M4A", "m4a"), ("AAC", "aac"), ("MP3", "mp3"), ("WAV", "wav")];

/// The kinds of book file that can be saved from the editor.
const BOOKS: &[(&str, &str)] = &[("EPUB", "epub"), ("FictionBook", "fb2"), ("Markdown", "md"), ("Text", "txt")];

fn kind_of(name: &str, kinds: &[(&'static str, &'static str)]) -> Result<(&'static str, &'static str), String> {
    let ending = name.rsplit_once('.').map_or("", |(_, e)| e);
    kinds.iter().find(|(_, e)| *e == ending).copied().ok_or_else(|| format!("A .{ending} file cannot be saved"))
}

/// Save Markdown (or any text) where the reader picks. Returns where it went, or None if they cancelled.
#[tauri::command]
pub async fn export_text(app: AppHandle, window: WebviewWindow, name: String, text: String) -> Result<Option<String>, String> {
    let kind = kind_of(&name, TEXTS)?;
    save(&app, &window, &name, kind, text.as_bytes()).await
}

/// Save a sound, given in base64, where the reader picks: what a plugin recorded (src/lib/plugins/calls.ts).
#[tauri::command]
pub async fn export_sound(app: AppHandle, window: WebviewWindow, name: String, sound: String) -> Result<Option<String>, String> {
    let kind = kind_of(&name, SOUNDS)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(sound).map_err(|e| e.to_string())?;
    save(&app, &window, &name, kind, &bytes).await
}

/// Save an edited book file where the reader picks. Raw body = book bytes; header `x-book-name` (percent-encoded).
#[tauri::command]
pub async fn export_book(app: AppHandle, window: WebviewWindow, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    let bytes = crate::library::body_bytes(request.body())?;
    let raw_name = request
        .headers()
        .get("x-book-name")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing x-book-name header")?;
    let name = crate::library::format::percent_decode(raw_name);
    let kind = kind_of(&name, BOOKS)?;
    save(&app, &window, &name, kind, &bytes).await
}

async fn save(app: &AppHandle, window: &WebviewWindow, name: &str, kind: (&str, &str), bytes: &[u8]) -> Result<Option<String>, String> {
    let Some(path) = ask_where(app, window, name, kind).await? else { return Ok(None) };
    let mut options = OpenOptions::new();
    options.read(false).write(true).create(true).truncate(true);
    let mut file = app.fs().open(path.clone(), options).map_err(|e| format!("Could not save the file: {e}"))?;
    file.write_all(bytes).map_err(|e| format!("Could not save the file: {e}"))?;
    Ok(Some(shown(&path)))
}

/// Print the page (the export, laid out for print) to a PDF where the reader picks: A4, or US Letter for `letter`.
/// Windows only; elsewhere the page asks the system's print dialog instead.
#[tauri::command]
pub async fn export_pdf(app: AppHandle, window: WebviewWindow, name: String, letter: bool) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let Some(path) = ask_where(&app, &window, &name, ("PDF", "pdf")).await? else { return Ok(None) };
        let FilePath::Path(file) = &path else { return Err("Pick a folder on this computer".into()) };
        print_to_pdf(&window, file, letter).await?;
        Ok(Some(shown(&path)))
    }
    #[cfg(not(windows))]
    {
        let _ = (app, window, name, letter);
        Err("unsupported".into())
    }
}

#[cfg(windows)]
async fn print_to_pdf(window: &WebviewWindow, file: &std::path::Path, letter: bool) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7};
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let target = HSTRING::from(file.as_os_str());
    // Sizes in inches. The margins are the page's: the export has none of its own.
    let (width, height) = if letter { (8.5, 11.0) } else { (8.27, 11.69) };
    window
        .with_webview(move |webview| {
            let done = tx.clone();
            let start = move || -> windows::core::Result<()> {
                unsafe {
                    let core = webview.controller().CoreWebView2()?;
                    let settings = webview.environment().cast::<ICoreWebView2Environment6>()?.CreatePrintSettings()?;
                    settings.SetPageWidth(width)?;
                    settings.SetPageHeight(height)?;
                    settings.SetMarginTop(0.7)?;
                    settings.SetMarginBottom(0.7)?;
                    settings.SetMarginLeft(0.75)?;
                    settings.SetMarginRight(0.75)?;
                    settings.SetShouldPrintBackgrounds(true)?;
                    settings.SetShouldPrintHeaderAndFooter(false)?;
                    let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, ok| {
                        let _ = done.send(match result {
                            Err(e) => Err(e.message()),
                            Ok(()) if !ok => Err("The PDF could not be made".into()),
                            Ok(()) => Ok(()),
                        });
                        Ok(())
                    }));
                    core.cast::<ICoreWebView2_7>()?.PrintToPdf(&target, &settings, &handler)
                }
            };
            if let Err(e) = start() {
                let _ = tx.send(Err(e.message()));
            }
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or_else(|_| Err("The PDF could not be made".into())))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_text_and_sound_can_be_saved() {
        assert_eq!(kind_of("words.csv", TEXTS), Ok(("CSV", "csv")));
        assert_eq!(kind_of("Moby Dick 1.2.webm", SOUNDS), Ok(("WebM", "webm")));
        assert_eq!(kind_of("Dune.epub", BOOKS), Ok(("EPUB", "epub")));
        assert_eq!(kind_of("Notes.md", BOOKS), Ok(("Markdown", "md")));
        for name in ["run.exe", "note.webm.bat", "webm", "note.", "note.md"] {
            assert!(kind_of(name, SOUNDS).is_err(), "{name}");
        }
        for name in ["run.exe", "book.epub.bat", "book.pdf"] {
            assert!(kind_of(name, BOOKS).is_err(), "{name}");
        }
        assert!(kind_of("note.webm", TEXTS).is_err());
    }
}
