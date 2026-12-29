//! The icon picked in Settings (src/lib/appIcon) on a window: its title bar and its button on the taskbar.

use tauri::{
    image::Image,
    ipc::{InvokeBody, Request},
    Manager, WebviewWindow,
};

/// Takes the icon's RGBA pixels, a square of them; none of them puts the app's own icon back.
#[tauri::command]
pub fn set_app_icon(window: WebviewWindow, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(rgba) = request.body() else {
        return Err("expected the pixels".into());
    };
    let side = (rgba.len() / 4).isqrt();
    if side > 512 || side * side * 4 != rgba.len() {
        return Err("not a square picture".into());
    }
    let own = (side > 0).then(|| Image::new(rgba, side as u32, side as u32));
    #[cfg(windows)]
    taskbar(&window, own.as_ref()).map_err(|e| e.to_string())?;
    match own.or_else(|| window.app_handle().default_window_icon().cloned()) {
        Some(icon) => window.set_icon(icon).map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// The taskbar (and Alt+Tab) show the window's big icon, which Tauri does not set. Taking it away again is not enough:
/// the taskbar goes on showing the last one. So for the app's own icon (`None`), the program's is put there.
#[cfg(windows)]
fn taskbar(window: &WebviewWindow, icon: Option<&Image<'_>>) -> Result<(), Box<dyn std::error::Error>> {
    use windows::{
        core::HSTRING,
        Win32::{
            Foundation::{HWND, LPARAM, WPARAM},
            UI::{
                Shell::SHDefExtractIconW,
                WindowsAndMessaging::{CreateIcon, DestroyIcon, SendMessageW, HICON, ICON_BIG, WM_SETICON},
            },
        },
    };
    let hwnd = HWND(window.hwnd()?.0);
    let new = match icon {
        Some(icon) => {
            // Windows wants blue first; the mask is all zeros, as the alpha says what shows.
            let mut bgra = icon.rgba().to_vec();
            bgra.chunks_exact_mut(4).for_each(|p| p.swap(0, 2));
            let mask = vec![0u8; (icon.width().div_ceil(16) * 2 * icon.height()) as usize];
            let (w, h) = (icon.width() as i32, icon.height() as i32);
            unsafe { CreateIcon(None, w, h, 1, 32, mask.as_ptr(), bgra.as_ptr())? }
        }
        None => {
            let program = HSTRING::from(std::env::current_exe()?.as_os_str());
            let mut icon = HICON::default();
            unsafe { SHDefExtractIconW(&program, 0, 0, Some(&mut icon), None, 256).ok()? };
            icon
        }
    };
    let old = unsafe { SendMessageW(hwnd, WM_SETICON, Some(WPARAM(ICON_BIG as usize)), Some(LPARAM(new.0 as isize))) };
    if old.0 != 0 {
        unsafe { DestroyIcon(HICON(old.0 as *mut _))? };
    }
    Ok(())
}
