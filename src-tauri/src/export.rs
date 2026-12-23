//! Exporting notes (src/lib/notes/export.ts): the save dialog and writing the file. Markdown is written as given; a PDF
//! is the page itself printed by WebView2 (Windows), the export laid out on it for print only. Phones and other systems
//! make a PDF with their own print dialog instead.

use std::io::Write;

use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_fs::{FsExt, OpenOptions};

/// Ask where to save `name`, with the one kind of file offered. None: the reader cancelled.
async fn ask_where(app: &AppHandle, window: &WebviewWindow, name: &str, kind: (&str, &str)) -> Result<Option<FilePath>, String> {
    let dialog = app.dialog().file().set_file_name(name).add_filter(kind.0, &[kind.1]);
    #[cfg(desktop)]
    let dialog = dialog.set_parent(window);
    #[cfg(mobile)]
    let _ = window;
    tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file()).await.map_err(|e| e.to_string())
}

/// What to tell the reader about where the file went: its path on a computer; a phone's document link says nothing.
fn shown(path: &FilePath) -> String {
    match path {
        FilePath::Path(p) => p.to_string_lossy().into_owned(),
        FilePath::Url(_) => String::new(),
    }
}

/// The kinds of text file that can be saved, by their ending: nothing that would run.
const TEXTS: &[(&str, &str)] = &[("Markdown", "md"), ("Text", "txt"), ("CSV", "csv"), ("JSON", "json"), ("XML", "xml")];

/// Save Markdown (or any text) where the reader picks. Returns where it went, or None if they cancelled.
#[tauri::command]
pub async fn export_text(app: AppHandle, window: WebviewWindow, name: String, text: String) -> Result<Option<String>, String> {
    let ending = name.rsplit_once('.').map_or("", |(_, e)| e);
    let kind = TEXTS.iter().find(|(_, e)| *e == ending).ok_or_else(|| format!("A .{ending} file cannot be saved"))?;
    let Some(path) = ask_where(&app, &window, &name, *kind).await? else { return Ok(None) };
    let mut options = OpenOptions::new();
    options.read(false).write(true).create(true).truncate(true);
    let mut file = app.fs().open(path.clone(), options).map_err(|e| format!("Could not save the file: {e}"))?;
    file.write_all(text.as_bytes()).map_err(|e| format!("Could not save the file: {e}"))?;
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
