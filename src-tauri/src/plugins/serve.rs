//! What a plugin runs in: a page of its own, served from an address of its own (`http://readahead-plugin.a.localhost`
//! on Windows and Android), which the app shows in a frame.
//!
//! Such an address can count as the app's own for Tauri, whose page could call the app's commands. The policy sent
//! with every answer here is what prevents it: `sandbox` puts the page in an origin of its own that Tauri knows nothing
//! of, however it was opened, and `connect-src` (none, by `default-src`) keeps it off the network, the app's own bridge
//! included.
//!
//! Some of what a page has no policy covers: WebRTC, and the bridges the system puts in every page. runtime.js takes
//! those away before the plugin runs, so a plugin must never get a fresh page. Trusted types keep it from making one
//! inside its own; the page around it (cage.js) allows nothing in its place; and guard.js takes the same things away
//! from any page it might still find. None of it may be loosened.

use std::{fs, path::Path};

use tauri::http::{header, Response, StatusCode};

use super::{home, manifest::is_id, package::is_safe_path, row};
use crate::library::Library;

pub const SCHEME: &str = "readahead-plugin";

/// The browser keeps pages of one site in one process, where a plugin stuck in a loop would hold up all the others. So
/// each has a site of its own, one of these: `readahead-plugin.a.localhost` and so on. They are few and named one by
/// one in the app's policy (frame-src in tauri.conf.json), which cannot say "any of the plugins' addresses".
pub const SLOTS: u8 = 16;

/// The slot of the plugin in this row of the database. It is the same in every window for as long as it is installed.
pub fn slot(row: i64) -> char {
    (b'a' + row.rem_euclid(SLOTS.into()) as u8) as char
}

fn base(slot: char) -> String {
    if cfg!(any(windows, target_os = "android")) { format!("http://{SCHEME}.{slot}.localhost") } else { format!("{SCHEME}://{slot}.localhost") }
}

/// The app's side of the frame (runtime.js speaks to the app and hands the plugin its API), and the app's look for what
/// a plugin draws. A dev build reads them as they are now, so they can be worked on without building it again. On a phone
/// it cannot: the files are on the computer it was built on.
macro_rules! frame_file {
    ($name:literal) => {{
        let now = if cfg!(debug_assertions) { fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../src/lib/plugins/frame/", $name)).ok() } else { None };
        now.unwrap_or_else(|| include_bytes!(concat!("../../../src/lib/plugins/frame/", $name)).to_vec())
    }};
}

/// Anything but the frame itself: never a page that can do something.
const INERT: &str = "sandbox; default-src 'none'";

/// Takes away what the system puts in every page, from any page without an origin.
pub fn guard<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("plugin-guard").js_init_script_on_all_frames(include_str!("../../../src/lib/plugins/frame/guard.js")).build()
}

/// The page around the plugin's: the app's own, which lets nothing but that one page into itself.
fn cage_policy(id: &str, slot: char) -> String {
    let base = base(slot);
    format!(
        "sandbox allow-scripts allow-forms; default-src 'none'; script-src {base}/_/cage.js; frame-src {base}/{id}/frame; \
         require-trusted-types-for 'script'; trusted-types 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
    )
}

const CAGE: &str = "<!doctype html><html><head><meta charset=\"utf-8\">\
    <style>html, body, iframe { display: block; width: 100%; height: 100%; margin: 0; border: none; overflow: hidden }</style></head>\
    <body><script type=\"module\" src=\"/_/cage.js\"></script></body></html>";

/// The plugin's page. A thread of a plugin's is a `blob:` made by runtime.js, under these same rules, and only it can make
/// one: the address has to be made by the policy `thread`, which it takes before the plugin's code runs.
fn frame_policy(id: &str, slot: char) -> String {
    let base = base(slot);
    let own = format!("{base}/{id}/");
    format!(
        "sandbox allow-scripts allow-forms; default-src 'none'; script-src {base}/_/runtime.js {own}; worker-src blob:; \
         require-trusted-types-for 'script'; trusted-types thread; style-src {own} 'unsafe-inline'; img-src {own} data: blob:; font-src {own} data:; \
         media-src {own} data: blob:; base-uri 'none'; form-action 'none'"
    )
}

/// The style is in the page, not linked: a `link` in it could be turned to look up a website's name.
fn frame(id: &str) -> String {
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>{id}</title><style>{}</style></head>\
         <body><script type=\"module\" src=\"/_/runtime.js\"></script></body></html>",
        String::from_utf8_lossy(&frame_file!("look.css"))
    )
}

fn answer(status: StatusCode, kind: &str, policy: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, kind)
        .header(header::CONTENT_SECURITY_POLICY, policy)
        // A module is fetched with CORS, and the frame's origin is no one's: anyone may read these files.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        // Looking up a name is a way out too.
        .header("X-DNS-Prefetch-Control", "off")
        // A plugin being written is loaded again as soon as a file changes.
        .header(header::CACHE_CONTROL, "no-store")
        .body(body)
        .expect("the headers are fixed")
}

fn nothing() -> Response<Vec<u8>> {
    answer(StatusCode::NOT_FOUND, "text/plain", INERT, Vec::new())
}

/// The kinds of file a plugin can use, by their ending. A page is not one of them.
fn kind_of(path: &str) -> Option<&'static str> {
    Some(match path.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "json" => "application/json",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => return None,
    })
}

/// Answer a request to the plugins' address: `/<id>/` is what the app puts in a frame, `/<id>/frame` the plugin's page
/// inside that, `/<id>/<file>` a file of the plugin, and `/_/` has the app's own scripts for the two pages.
pub fn respond(lib: &Library, path: &str) -> Response<Vec<u8>> {
    let Some((id, file)) = path.trim_start_matches('/').split_once('/') else { return nothing() };
    match (id, file) {
        ("_", "runtime.js") => return answer(StatusCode::OK, "text/javascript", INERT, frame_file!("runtime.js")),
        ("_", "cage.js") => return answer(StatusCode::OK, "text/javascript", INERT, frame_file!("cage.js")),
        _ => {}
    }
    if !is_id(id) {
        return nothing();
    }
    let Some(row) = lib.db().ok().and_then(|db| row(&db, id).ok()) else { return nothing() };
    match file {
        "" | "frame" if !row.enabled => return nothing(),
        "" => return answer(StatusCode::OK, "text/html", &cage_policy(id, row.slot), CAGE.into()),
        "frame" => return answer(StatusCode::OK, "text/html", &frame_policy(id, row.slot), frame(id).into()),
        _ => {}
    }
    let Some(kind) = kind_of(file).filter(|_| is_safe_path(file)) else { return nothing() };
    // The picture is shown in the settings whether the plugin is on or not; its code only runs when it is.
    if !row.enabled && file != "banner.png" {
        return nothing();
    }
    match read_inside(&home(&lib.root, &row), file) {
        Some(body) => answer(StatusCode::OK, kind, INERT, body),
        None => nothing(),
    }
}

/// A file of the plugin, unless a link leads it out of its folder.
fn read_inside(home: &Path, file: &str) -> Option<Vec<u8>> {
    let home = home.canonicalize().ok()?;
    let file = home.join(file).canonicalize().ok()?;
    file.starts_with(&home).then(|| fs::read(file).ok()).flatten()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::package::tests::{temp, MANIFEST};

    fn setup(name: &str, enabled: bool) -> Library {
        let lib = Library::open(temp(name)).unwrap();
        lib.db().unwrap().execute("INSERT INTO plugins (id, enabled, added_at) VALUES ('MyPlugin', ?1, 0)", [enabled]).unwrap();
        let home = lib.root.join("plugins/MyPlugin");
        fs::create_dir_all(&home).unwrap();
        for (file, content) in [("manifest.json", MANIFEST), ("main.js", "export default {}"), ("page.html", "<script>"), ("banner.png", "png")] {
            fs::write(home.join(file), content).unwrap();
        }
        lib
    }

    fn policy(r: &Response<Vec<u8>>) -> String {
        r.headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap().to_string()
    }

    /// The one thing between a plugin and every command of the app.
    #[test]
    fn every_answer_is_sandboxed_and_off_the_network() {
        let lib = setup("policy", true);
        for path in ["/MyPlugin/", "/MyPlugin/frame", "/MyPlugin/main.js", "/MyPlugin/banner.png", "/_/runtime.js", "/_/cage.js", "/_/look.css", "/nothing", "/Nobody/"] {
            let policy = policy(&respond(&lib, path));
            assert!(policy.starts_with("sandbox"), "{path}: {policy}");
            assert!(policy.contains("default-src 'none'"), "{path}: {policy}");
            for loose in ["allow-same-origin", "allow-top-navigation", "allow-popups", "connect-src", "unsafe-eval", "*"] {
                assert!(!policy.contains(loose), "{path} allows {loose}");
            }
            let scripts = policy.split(';').find(|d| d.trim().starts_with("script-src")).unwrap_or_default();
            assert!(!scripts.contains("unsafe") && !scripts.contains("data:") && !scripts.contains("blob:"), "{scripts}");
        }
        // Only the plugin's own page can be in the one around it, and nothing in the plugin's.
        let frames = |path: &str| {
            let policy = policy(&respond(&lib, path));
            policy.split(';').find_map(|d| d.trim().strip_prefix("frame-src ").map(str::to_string))
        };
        assert_eq!(frames("/MyPlugin/"), Some(format!("{}/MyPlugin/frame", base(slot(1)))));
        for path in ["/MyPlugin/frame", "/MyPlugin/main.js", "/_/runtime.js", "/_/cage.js"] {
            assert_eq!(frames(path), None, "{path}");
        }
        let frame = respond(&lib, "/MyPlugin/frame");
        assert!(policy(&respond(&lib, "/MyPlugin/")).contains("require-trusted-types-for 'script'; trusted-types 'none'"));
        // The one policy there can be is runtime.js's own, for the threads it starts.
        assert!(policy(&frame).contains("worker-src blob:; require-trusted-types-for 'script'; trusted-types thread;"));
        assert!(String::from_utf8(frame_file!("runtime.js")).unwrap().contains("createPolicy('thread'"));
        let html = String::from_utf8(frame.into_body()).unwrap();
        assert!(html.contains("--accent") && !html.contains("<link"), "the look is in the page, not linked");
    }

    #[test]
    fn plugins_have_sites_of_their_own() {
        let lib = setup("sites", true);
        lib.db().unwrap().execute("INSERT INTO plugins (id, enabled, added_at) VALUES ('Another', 1, 0)", []).unwrap();
        let [one, two] = ["/MyPlugin/frame", "/Another/frame"].map(|p| policy(&respond(&lib, p)));
        let site = |policy: &str| policy.split("/_/runtime.js").next().unwrap().rsplit(' ').next().unwrap().to_string();
        assert_ne!(site(&one), site(&two));
        assert!((0..100).map(slot).all(|s| ('a'..='p').contains(&s)));
    }

    #[test]
    fn only_a_plugins_own_files_are_served() {
        let lib = setup("files", true);
        fs::write(lib.root.join("plugins/secret.js"), "x").unwrap();
        assert_eq!(respond(&lib, "/MyPlugin/main.js").body(), b"export default {}");
        for path in [
            "/MyPlugin/page.html", "/MyPlugin/../secret.js", "/MyPlugin/..%2Fsecret.js", "/MyPlugin/%2e%2e/secret.js", "/MyPlugin/gone.js",
            "/MyPlugin//main.js", "/../library.db", "/Other/main.js", "/myplugin/main.js", "/", "",
        ] {
            assert_eq!(respond(&lib, path).status(), StatusCode::NOT_FOUND, "{path}");
        }
    }

    #[test]
    fn a_plugin_that_is_off_has_only_its_picture() {
        let lib = setup("off", false);
        assert_eq!(respond(&lib, "/MyPlugin/banner.png").status(), StatusCode::OK);
        for path in ["/MyPlugin/", "/MyPlugin/frame", "/MyPlugin/main.js"] {
            assert_eq!(respond(&lib, path).status(), StatusCode::NOT_FOUND, "{path}");
        }
    }
}
