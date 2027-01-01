#[cfg(desktop)]
mod app_icon;
mod articles;
mod awake;
mod backup;
mod bars;
#[cfg(desktop)]
mod book_window;
mod characters;
mod export;
mod home_network;
mod jumplist;
mod library;
mod opds;
mod opened;
mod organize;
mod pictures;
#[cfg(desktop)]
mod ort_lite;
mod plugins;
#[cfg(desktop)]
mod portable;
#[cfg(desktop)]
mod ru_g2p;
mod stats;
mod sync;
mod updater;
#[cfg(desktop)]
mod voices;

use tauri::Manager;
#[cfg(desktop)]
use tauri_plugin_window_state::StateFlags;

/// The app used to be called Readiohead (data dir `dev.readiohead.app`).
/// If the library is only in the old folder, move it to the new one.
fn migrate_old_data(root: &std::path::Path) {
    // Only for the real app: a development copy must not take the library.
    if !root.ends_with("dev.readahead.app") {
        return;
    }
    let Some(parent) = root.parent() else { return };
    let old = parent.join("dev.readiohead.app");
    if old.join("library.db").exists() && !root.join("library.db").exists() {
        // Drop the empty folders a first run may have created. remove_dir only
        // succeeds on empty folders, so nothing of value can be deleted here.
        let _ = std::fs::remove_dir(root.join("books"));
        let _ = std::fs::remove_dir(root.join("covers"));
        let _ = std::fs::remove_dir(root);
        if let Err(e) = std::fs::rename(&old, root) {
            eprintln!("Could not move old library: {e}");
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut context = tauri::generate_context!();
    #[cfg(desktop)]
    portable::set_up(&mut context);
    let builder = tauri::Builder::default();
    // Opening a book while the app runs goes to the window that is there. The app is told apart by its identifier, so
    // a development build with the real app's (not Readahead Dev's) would hand itself to the installed app: not then.
    // (This plugin has to be the first.)
    #[cfg(desktop)]
    let builder = if cfg!(debug_assertions) && context.config().identifier == "dev.readahead.app" {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(opened::started_again))
    };
    let builder = builder
        .plugin(plugins::guard())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        // Plugins run in frames served from an address of their own (plugins/serve.rs). Off the main thread: it reads files.
        .register_asynchronous_uri_scheme_protocol(plugins::SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(plugins::respond(&app.state::<library::Library>(), request.uri().path()));
            });
        });
    // Linux's webview has no question of its own for the microphone, and refuses. Only the app's own page can ask, for a
    // plugin the reader let record (plugins/recorder.svelte.ts). Everywhere else the system or the webview asks.
    #[cfg(target_os = "linux")]
    let builder = builder.on_permission_request(|_, kind| match kind {
        tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
        _ => tauri::webview::PermissionResponse::Default,
    });
    // Remember size, position (and so the monitor), maximized and full screen.
    // Decorations are left out: the window is frameless on Windows by config.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build()).plugin(
        tauri_plugin_window_state::Builder::default()
            .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN)
            .build(),
    );
    // A book's own window closing: the library shows where it was left.
    #[cfg(desktop)]
    let builder = builder.on_window_event(|window, event| {
        if let tauri::WindowEvent::Destroyed = event {
            book_window::closed(window);
            plugins::window_closed(window);
        }
    });
    // Before setup: macOS can hand over the book the app was started with (RunEvent::Opened) before that runs.
    let cwd = std::env::current_dir().unwrap_or_default();
    let builder = builder
        .manage(opened::Opened(std::sync::Mutex::new(opened::files_in(std::env::args(), &cwd))))
        .manage(opened::Asked(std::sync::Mutex::new(opened::asks_in(std::env::args()))));
    builder
        .setup(|app| {
            let root = app.path().app_data_dir()?;
            #[cfg(desktop)]
            if portable::on() {
                app.asset_protocol_scope().allow_directory(root.join("covers"), false)?;
            }
            #[cfg(target_os = "ios")]
            for window in app.webview_windows().values() {
                bars::fill_screen(window)?;
            }
            migrate_old_data(&root);
            app.manage(library::Library::open(root)?);
            #[cfg(desktop)]
            app.manage(voices::Voices::default());
            #[cfg(desktop)]
            app.manage(plugins::Discord::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(desktop)]
            app_icon::set_app_icon,
            awake::keep_screen_on,
            bars::show_bars,
            export::export_text,
            export::export_sound,
            export::export_book,
            backup::export_backup,
            backup::import_backup,
            export::export_pdf,
            #[cfg(desktop)]
            book_window::open_book_window,
            #[cfg(desktop)]
            book_window::show_library,
            library::import_book,
            library::scan::scan_folder,
            opened::take_opened_files,
            opened::take_asks,
            jumplist::set_recent_books,
            articles::article_fetch,
            home_network::at_home,
            opds::list_catalogs,
            opds::add_catalog,
            opds::remove_catalog,
            opds::opds_fetch,
            opds::opds_download,
            opds::opds_cover,
            opds::opds_picture,
            opds::set_catalog_sign_in,
            library::import_book_uri,
            library::import_book_bytes,
            library::list_books,
            library::read_library_book,
            library::book_path,
            library::set_book_meta,
            library::set_book_details,
            library::covers::remove_cover,
            library::replace_book_file,
            library::book_was_edited,
            library::restore_book_file,
            library::versions::list_book_versions,
            library::versions::save_book_version,
            library::versions::read_book_version,
            library::versions::delete_book_version,
            library::covers::save_cover,
            library::share_copy,
            pictures::save_picture,
            pictures::share_picture,
            library::save_progress,
            library::remove_book,
            library::set_book_sync,
            library::annotations::list_highlights,
            library::annotations::list_all_highlights,
            library::annotations::save_highlight,
            library::annotations::delete_highlight,
            library::annotations::set_highlight_progress,
            library::annotations::list_bookmarks,
            library::annotations::save_bookmark,
            library::annotations::delete_bookmark,
            library::annotations::rename_bookmark,
            characters::list_characters,
            characters::save_character,
            characters::delete_character,
            stats::list_sessions,
            stats::save_session,
            stats::delete_sessions,
            stats::clear_sessions,
            stats::stats_syncs,
            stats::set_stats_sync,
            organize::list_folders,
            organize::create_folder,
            organize::rename_folder,
            organize::move_folder,
            organize::delete_folder,
            organize::set_book_folder,
            organize::set_book_tags,
            organize::set_book_read,
            organize::set_books_order,
            organize::set_folders_order,
            organize::get_rules,
            organize::save_rules,
            plugins::plugins_list,
            plugins::plugin_inspect,
            plugins::plugin_install,
            plugins::plugin_agree,
            plugins::plugin_remove,
            plugins::plugin_set_enabled,
            plugins::plugin_busy,
            plugins::plugin_save_settings,
            plugins::plugin_data,
            plugins::plugin_save_data,
            plugins::plugin_items,
            plugins::plugin_items_stamp,
            plugins::plugin_set_item,
            plugins::plugins_elsewhere,
            plugins::plugin_stamp,
            plugins::plugin_fetch,
            plugins::plugin_set_server,
            plugins::plugin_cache_list,
            plugins::plugin_cache_get,
            plugins::plugin_cache_set,
            plugins::plugin_cache_remove,
            plugins::plugin_cache_fetch,
            plugins::plugin_choose_folder,
            plugins::plugin_folder_write,
            plugins::plugin_folder_read,
            plugins::plugin_folder_list,
            #[cfg(desktop)]
            plugins::plugin_discord,
            sync::sync_status,
            sync::sync_use_folder,
            sync::sync_connect_gdrive,
            sync::sync_connect_webdav,
            sync::sync_disconnect,
            sync::sync_set_paused,
            sync::sync_set_new,
            sync::sync_cancel_sign_in,
            sync::sync_restore_excluded,
            sync::sync_now,
            updater::update_current_version,
            updater::update_check,
            updater::update_install,
            #[cfg(desktop)]
            voices::voice_packs,
            #[cfg(desktop)]
            voices::voice_download,
            #[cfg(desktop)]
            voices::voice_cancel,
            #[cfg(desktop)]
            voices::voice_delete,
            #[cfg(desktop)]
            voices::voice_say,
        ])
        .build(context)
        .expect("error while building Readahead")
        .run(|_app, _event| {
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = &_event {
                opened::handed_over(_app, urls);
                // The link on the last page of the Google sign-in, which is over the app.
                #[cfg(target_os = "ios")]
                if urls.iter().any(|url| url.scheme() == "readahead") {
                    sync::gdrive::close_sign_in_page(_app);
                }
            }
            // Android: the Google sign-in needs to know when the app is back in front (see gdrive::IN_FRONT).
            #[cfg(target_os = "android")]
            if let tauri::RunEvent::WindowEvent { event, .. } = &_event {
                match event {
                    tauri::WindowEvent::Suspended => sync::gdrive::set_in_front(false),
                    tauri::WindowEvent::Resumed => sync::gdrive::set_in_front(true),
                    _ => {}
                }
            }
        });
}

#[cfg(test)]
mod tests {
    /// Books can carry scripts, and their frames share the app's origin: only this policy keeps them from running.
    #[test]
    fn book_scripts_are_blocked() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = conf["app"]["security"]["csp"].as_str().expect("a content security policy");
        let scripts = csp.split(';').map(str::trim).find(|d| d.starts_with("script-src ")).expect("script-src");
        for loose in ["'unsafe-inline'", "'unsafe-eval'", "blob:", "data:", "http", "*"] {
            assert!(!scripts.contains(loose), "script-src allows {loose}");
        }
    }

    /// A plugin's frame could otherwise send what it knows to a website by going to it.
    #[test]
    fn frames_stay_in_the_app() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = conf["app"]["security"]["csp"].as_str().unwrap();
        let frames = csp.split(';').map(str::trim).find_map(|d| d.strip_prefix("frame-src ")).expect("frame-src");
        let plugins = crate::plugins::SCHEME;
        let mut known = vec!["'self'".into(), "blob:".into(), format!("{plugins}:")];
        known.extend((0..crate::plugins::SLOTS.into()).map(|n| format!("http://{plugins}.{}.localhost", crate::plugins::slot(n))));
        let mut allowed: Vec<_> = frames.split_whitespace().collect();
        allowed.sort();
        known.sort();
        assert_eq!(allowed, known);
    }
}
