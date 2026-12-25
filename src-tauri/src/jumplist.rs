//! Windows: right-clicking Readahead on the taskbar (or in Start) lists the books read last, and "Open a book…".
//! Each entry starts the app again with an argument (see `opened::asks_in`); the app already running takes it over.
//! The books come from the library's own reading history. Windows keeps an app's "recent" group off the list when it
//! is set not to show recently opened items; the books then go with the tasks, which it always shows.

use serde::Deserialize;

/// `--open-book <id>`: open that book of the library.
pub const OPEN_BOOK: &str = "--open-book";
/// `--add-books`: pick files to add, as the library's Add does.
pub const ADD_BOOKS: &str = "--add-books";

#[derive(Deserialize)]
pub struct RecentBook {
    id: String,
    title: String,
    /// The cover as a small square PNG (drawn by the page), shown as the entry's icon; else the app's icon.
    icon: Option<Vec<u8>>,
}

/// An .ico holding one PNG image, which is what a jump list entry's icon has to be.
#[cfg(windows)]
fn ico(png: &[u8], size: u8) -> Vec<u8> {
    let mut out = Vec::with_capacity(22 + png.len());
    out.extend_from_slice(&[0, 0, 1, 0, 1, 0]); // an icon file with one image
    out.extend_from_slice(&[size, size, 0, 0, 1, 0, 32, 0]); // its size, no palette, 1 plane, 32 bits
    out.extend_from_slice(&(png.len() as u32).to_le_bytes());
    out.extend_from_slice(&22u32.to_le_bytes()); // where the image starts
    out.extend_from_slice(png);
    out
}

/// Write the covers as icons in `<app data>/jumplist`, dropping those of books no longer listed.
#[cfg(windows)]
fn write_icons(dir: &std::path::Path, books: &[RecentBook]) -> Vec<Option<std::path::PathBuf>> {
    let _ = std::fs::create_dir_all(dir);
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name != "add.ico" && !books.iter().any(|b| name == format!("{}.ico", b.id)) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    books
        .iter()
        .map(|b| {
            let png = b.icon.as_deref()?;
            let path = dir.join(format!("{}.ico", b.id));
            std::fs::write(&path, ico(png, 64)).ok()?;
            Some(path)
        })
        .collect()
}

/// Put `books` (newest first) in the jump list. Elsewhere than on Windows there is no such list.
/// The jump list's own words: its group of books and the task that opens one.
#[cfg(windows)]
struct Labels {
    recent: String,
    open: String,
}

#[tauri::command]
pub fn set_recent_books(
    app: tauri::AppHandle,
    books: Vec<RecentBook>,
    add_icon: Option<Vec<u8>>,
    recent_label: Option<String>,
    open_label: Option<String>,
) {
    #[cfg(windows)]
    {
        use tauri::Manager;
        // Windows keeps the list, with the books' names: the portable app leaves nothing on the computer.
        if crate::portable::on() {
            return;
        }
        let dir = app.path().app_data_dir().map(|d| d.join("jumplist")).ok();
        // In the app's language; English when not given.
        let labels = Labels {
            recent: recent_label.unwrap_or_else(|| "Recent books".into()),
            open: open_label.unwrap_or_else(|| "Open a book…".into()),
        };
        // COM wants a thread of its own; the list takes a moment and nothing waits for it.
        std::thread::spawn(move || {
            let icons = match &dir {
                Some(dir) => write_icons(dir, &books),
                None => books.iter().map(|_| None).collect(),
            };
            let add = match (&dir, &add_icon) {
                (Some(dir), Some(png)) => {
                    let path = dir.join("add.ico");
                    std::fs::write(&path, ico(png, 64)).ok().map(|_| path)
                }
                _ => None,
            };
            if let Err(e) = win::build(&books, &icons, add.as_deref(), &labels) {
                eprintln!("Could not update the jump list: {e}");
            }
        });
    }
    #[cfg(not(windows))]
    let _ = (app, books, add_icon, recent_label, open_label);
}

#[cfg(windows)]
mod win {
    use super::{RecentBook, ADD_BOOKS, OPEN_BOOK};
    use windows::core::{Interface, Result, HSTRING};
    use windows::Win32::Storage::EnhancedStorage::PKEY_Title;
    use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PROPVARIANT};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::System::Variant::VT_LPWSTR;
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{
        DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW, SHStrDupW, ShellLink,
    };

    /// An entry: the app itself, with `args`, shown as `title` with the icon in `icon` (the app's when none).
    unsafe fn link(exe: &HSTRING, args: &str, title: &str, icon: Option<&std::path::Path>) -> Result<IShellLinkW> {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        link.SetPath(exe)?;
        link.SetArguments(&HSTRING::from(args))?;
        match icon {
            Some(icon) => link.SetIconLocation(&HSTRING::from(icon.as_os_str()), 0)?,
            None => link.SetIconLocation(exe, 0)?,
        }
        link.SetDescription(&HSTRING::from(title))?;
        // The name shown is the link's title, set as a property.
        let store: IPropertyStore = link.cast()?;
        let mut value = PROPVARIANT::default();
        let inner = &mut *value.Anonymous.Anonymous;
        inner.vt = VT_LPWSTR;
        inner.Anonymous.pwszVal = SHStrDupW(&HSTRING::from(title))?;
        let set = store.SetValue(&PKEY_Title, &value).and_then(|_| store.Commit());
        let _ = PropVariantClear(&mut value);
        set?;
        Ok(link)
    }

    /// The arguments of the entries the person took off the list: Windows refuses them back.
    unsafe fn removed(list: &IObjectArray) -> Vec<String> {
        let mut gone = Vec::new();
        for i in 0..list.GetCount().unwrap_or(0) {
            if let Ok(link) = list.GetAt::<IShellLinkW>(i) {
                let mut buf = [0u16; 512];
                if link.GetArguments(&mut buf).is_ok() {
                    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                    gone.push(String::from_utf16_lossy(&buf[..end]));
                }
            }
        }
        gone
    }

    pub fn build(
        books: &[RecentBook],
        icons: &[Option<std::path::PathBuf>],
        add_icon: Option<&std::path::Path>,
        labels: &super::Labels,
    ) -> Result<()> {
        let exe = match std::env::current_exe() {
            Ok(path) => HSTRING::from(path.as_os_str()),
            Err(_) => return Ok(()),
        };
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let result = (|| {
                // No app ID given: the list goes to the one Windows already gave the app (its shortcut's, or one
                // from where it is installed), the same the taskbar button has. Giving one of our own left the button
                // without the app's icon when no shortcut carries that ID.
                let list: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
                let mut slots = 0u32;
                let gone = removed(&list.BeginList::<IObjectArray>(&mut slots)?);

                let recent: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
                let mut any = false;
                for (book, icon) in books.iter().zip(icons) {
                    let args = format!("{OPEN_BOOK} {}", book.id);
                    if !gone.contains(&args) {
                        recent.AddObject(&link(&exe, &args, &book.title, icon.as_deref())?)?;
                        any = true;
                    }
                }
                let recent: IObjectArray = recent.cast()?;
                // Refused (E_ACCESSDENIED) when Windows is set not to show recently opened items.
                let grouped = any && list.AppendCategory(&HSTRING::from(labels.recent.as_str()), &recent).is_ok();

                let tasks: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
                if any && !grouped {
                    tasks.AddFromArray(&recent)?;
                }
                tasks.AddObject(&link(&exe, ADD_BOOKS, &labels.open, add_icon)?)?;
                list.AddUserTasks(&tasks.cast::<IObjectArray>()?)?;
                list.CommitList()
            })();
            CoUninitialize();
            result
        }
    }
}
