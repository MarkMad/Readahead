use std::{env, fs};

/// The Google OAuth client built into the app (see src/sync/gdrive.rs). It comes from
/// the environment (READAHEAD_GOOGLE_CLIENT_ID / READAHEAD_GOOGLE_CLIENT_SECRET) or,
/// failing that, from the git-ignored `.env` at the project root: either those two
/// variables as KEY=value lines, or just the client ID on the first line and the
/// secret on the second.
fn google_client() {
    const ID: &str = "READAHEAD_GOOGLE_CLIENT_ID";
    const SECRET: &str = "READAHEAD_GOOGLE_CLIENT_SECRET";
    println!("cargo:rerun-if-env-changed={ID}");
    println!("cargo:rerun-if-env-changed={SECRET}");
    println!("cargo:rerun-if-changed=../.env");
    if env::var(ID).is_ok_and(|v| !v.is_empty()) {
        return; // the environment wins; option_env! reads it directly
    }
    let Ok(text) = fs::read_to_string("../.env") else { return };
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')).collect();
    let named = |key: &str| {
        lines.iter().find_map(|l| l.strip_prefix(key)?.trim_start().strip_prefix('=')).map(|v| v.trim().trim_matches('"'))
    };
    let (id, secret) = match (named(ID), named(SECRET)) {
        (Some(id), Some(secret)) => (id, secret),
        _ if lines.len() >= 2 && !lines[0].contains('=') => (lines[0], lines[1]),
        _ => return,
    };
    println!("cargo:rustc-env={ID}={id}");
    println!("cargo:rustc-env={SECRET}={secret}");
}

/// Readahead's application at Discord (see src/plugins/discord.rs), from the environment or `.env` as above. It is not a
/// secret. Without it plugins cannot show anything on Discord.
fn discord_application() {
    const ID: &str = "READAHEAD_DISCORD_APP_ID";
    println!("cargo:rerun-if-env-changed={ID}");
    if env::var(ID).is_ok_and(|v| !v.is_empty()) {
        return;
    }
    let Ok(text) = fs::read_to_string("../.env") else { return };
    if let Some(id) = text.lines().find_map(|l| l.trim().strip_prefix(ID)?.trim_start().strip_prefix('=')) {
        println!("cargo:rustc-env={ID}={}", id.trim().trim_matches('"'));
    }
}

/// New Android phones have memory pages of 16 KB, and Google Play asks for libraries that are laid out for them. The NDK
/// does that by itself from r28 on. scripts/check-16kb.mjs looks at the outcome.
fn android_pages() {
    if env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "android") {
        println!("cargo:rustc-link-arg=-Wl,-z,max-page-size=16384");
        println!("cargo:rustc-link-arg=-Wl,-z,common-page-size=16384");
    }
}

fn main() {
    google_client();
    discord_application();
    android_pages();
    tauri_build::build()
}
