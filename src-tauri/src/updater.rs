#[cfg(not(desktop))]
use serde::Deserialize;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// Static manifest uploaded to every GitHub Release by `.github/workflows/release.yml`.
/// Using the direct release asset URL avoids GitHub REST API rate limits (60 req/hr).
#[cfg(not(desktop))]
const MANIFEST_URL: &str =
    "https://github.com/TimurCravtov/Readahead/releases/latest/download/latest.json";
const RELEASES_URL: &str = "https://github.com/TimurCravtov/Readahead/releases/latest";

/// Set for the store builds, Google Play's (`.github/workflows/play.yml`), the App Store's (`ios.yml`) and the
/// Microsoft Store's (`scripts/msix.mjs`): the store updates those, and allows no other way.
const FROM_STORE: bool = option_env!("VITE_READAHEAD_STORE").is_some();

/// Whether the app can put the update in place itself. On Linux it can as an AppImage, a .deb or an .rpm; a copy built
/// or packaged another way (a distribution's own, say) is sent to the release page instead. The portable app gets the new
/// ZIP: the installer would put another app on the computer.
#[cfg(desktop)]
fn installs_itself() -> bool {
    if crate::portable::on() {
        return false;
    }
    !cfg!(target_os = "linux") || tauri::utils::platform::bundle_type().is_some()
}

/// Update metadata returned to the frontend on computers and phones.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub version: String,
    pub notes: String,
    pub pub_date: Option<String>,
    /// `"in-app"` on desktop (signed download + install + restart),
    /// `"external"` on Android and iOS (opens the APK's or the .ipa's download in the browser) and for a copy that cannot
    /// replace itself (opens the release page).
    pub mode: &'static str,
    pub download_url: Option<String>,
    pub release_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

/// Current compiled app version (from `Cargo.toml`).
#[tauri::command]
pub fn update_current_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

/// Check whether a newer release is available on GitHub.
///
/// - Desktop: delegates to `tauri-plugin-updater` (which reads `latest.json`
///   configured in `tauri.conf.json` and verifies minisign signatures on install).
/// - Android, and iOS when sideloaded: fetches `latest.json` directly via `reqwest` and compares semver.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    if FROM_STORE {
        return Ok(None);
    }
    #[cfg(desktop)]
    {
        check_desktop(&app).await
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        check_phone().await
    }
}

/// Download and install the latest update.
///
/// - Desktop: downloads with `update-progress` events, verifies the minisign
///   signature, installs the update, and restarts the app.
/// - Android and iOS: opens the APK's or the .ipa's URL (or the GitHub release page) in the
///   system browser; Android's package installer or the sideloading app then upgrades in place.
#[tauri::command]
pub async fn update_install(app: AppHandle, download_url: Option<String>) -> Result<(), String> {
    if FROM_STORE {
        return Ok(());
    }
    #[cfg(desktop)]
    if installs_itself() {
        return install_desktop(&app).await;
    }
    use tauri_plugin_opener::OpenerExt;
    let url = download_url.unwrap_or_else(|| RELEASES_URL.to_string());
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Could not open download link: {e}"))
}

#[cfg(desktop)]
async fn check_desktop(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
    use tauri_plugin_updater::UpdaterExt;

    let updater = app
        .updater()
        .map_err(|e| format!("Updater is not configured: {e}"))?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("Could not check for updates: {e}"))?
    else {
        return Ok(None);
    };

    Ok(Some(UpdateInfo {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
        pub_date: update.date.map(|d| d.to_string()),
        mode: if installs_itself() { "in-app" } else { "external" },
        // Named by scripts/portable.mjs.
        download_url: crate::portable::on().then(|| {
            let version = update.version.trim_start_matches('v');
            format!("https://github.com/TimurCravtov/Readahead/releases/download/v{version}/Readahead_{version}_x64-portable.zip")
        }),
        release_url: format!(
            "https://github.com/TimurCravtov/Readahead/releases/tag/v{}",
            update.version.trim_start_matches('v')
        ),
    }))
}

#[cfg(desktop)]
async fn install_desktop(app: &AppHandle) -> Result<(), String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    use tauri_plugin_updater::UpdaterExt;

    let updater = app
        .updater()
        .map_err(|e| format!("Updater is not configured: {e}"))?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("Could not check for updates: {e}"))?
    else {
        return Ok(());
    };

    let downloaded = AtomicU64::new(0);
    let app_for_progress = app.clone();

    update
        .download_and_install(
            move |chunk_len, total| {
                let so_far = downloaded.fetch_add(chunk_len as u64, Ordering::Relaxed)
                    + chunk_len as u64;
                let _ = app_for_progress.emit(
                    "update-progress",
                    UpdateProgress {
                        downloaded: so_far,
                        total,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|e| format!("Could not install update: {e}"))?;

    app.restart();
}

#[cfg(not(desktop))]
#[derive(Debug, Deserialize)]
struct ReleaseManifest {
    version: String,
    #[serde(default)]
    notes: String,
    pub_date: Option<String>,
    /// Added by the release workflow beside `platforms` (not inside it: the desktop updater
    /// requires a signature in every entry of `platforms`, and an APK has none).
    android: Option<ManifestPlatform>,
    /// The .ipa to sideload, beside `platforms` for the same reason.
    ios: Option<ManifestPlatform>,
}

#[cfg(not(desktop))]
#[derive(Debug, Deserialize)]
struct ManifestPlatform {
    url: String,
}

#[cfg(not(desktop))]
async fn check_phone() -> Result<Option<UpdateInfo>, String> {
    let client = reqwest::Client::builder()
        .user_agent(concat!("Readahead/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let resp = client
        .get(MANIFEST_URL)
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Update server returned HTTP {}", resp.status()));
    }

    let manifest: ReleaseManifest = resp
        .json()
        .await
        .map_err(|e| format!("Invalid update manifest: {e}"))?;

    let current = env!("CARGO_PKG_VERSION");
    if !is_newer_version(&manifest.version, current) {
        return Ok(None);
    }

    let package = if cfg!(target_os = "ios") { manifest.ios } else { manifest.android };
    let download_url = package.map(|p| p.url);

    let clean_ver = manifest.version.trim_start_matches('v');
    Ok(Some(UpdateInfo {
        current_version: current.to_string(),
        version: clean_ver.to_string(),
        notes: manifest.notes,
        pub_date: manifest.pub_date,
        mode: "external",
        download_url,
        release_url: format!(
            "https://github.com/TimurCravtov/Readahead/releases/tag/v{clean_ver}"
        ),
    }))
}

/// Compare two `major.minor.patch` version strings (ignoring leading `v` and any `-prerelease` suffix).
#[allow(dead_code)]
fn is_newer_version(candidate: &str, current: &str) -> bool {
    fn parse(v: &str) -> (u64, u64, u64) {
        let core = v.trim().trim_start_matches('v').split('-').next().unwrap_or("");
        let mut parts = core.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
        (
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
        )
    }
    parse(candidate) > parse(current)
}

#[cfg(test)]
mod tests {
    use super::is_newer_version;

    #[test]
    fn compares_semver_triples() {
        assert!(is_newer_version("0.2.0", "0.1.0"));
        assert!(is_newer_version("v1.0.0", "0.9.9"));
        assert!(is_newer_version("0.1.1", "0.1.0"));
        assert!(!is_newer_version("0.1.0", "0.1.0"));
        assert!(!is_newer_version("0.0.9", "0.1.0"));
    }
}
