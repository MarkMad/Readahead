//! A plugin's `manifest.json`: who it is, what it asks for, and the settings it offers. Everything in it was written by
//! someone else, so it is checked here once, and the rest of the app can rely on it.

use serde::{Deserialize, Serialize};

const MAX_NAME: usize = 60;
const MAX_TEXT: usize = 300;
const MAX_PERMISSIONS: usize = 30;
const MAX_SETTINGS: usize = 40;

/// What a plugin may ask for, besides `network:<domain>`. The app explains each in words before installing
/// (src/lib/plugins/permissions.ts), and checks it on every call (src/lib/plugins/calls.ts).
pub const PERMISSIONS: &[&str] = &[
    "reader:content",
    "reader:selection",
    "library:read",
    "highlights:read",
    "highlights:write",
    "bookmarks:read",
    "bookmarks:write",
    "characters:read",
    "characters:write",
    "fs:folder",
];
const NETWORK: &str = "network:";

/// Names Windows keeps for devices: a folder cannot be called one of these.
const RESERVED: &[&str] = &["con", "prn", "aux", "nul"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub author: String,
    /// The oldest Readahead it works with.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_app_version: Option<String>,
    /// Start it only when something it adds is first used: it has nothing to do until then.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub on_demand: bool,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub settings: Vec<Setting>,
}

/// One setting, which the app draws and keeps for the plugin.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Setting {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(flatten)]
    pub kind: SettingKind,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SettingKind {
    Toggle {
        #[serde(default)]
        default: bool,
    },
    Text {
        #[serde(default)]
        default: String,
        /// A key or a password: shown as dots.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        secret: bool,
    },
    Number {
        default: f64,
        min: f64,
        max: f64,
        #[serde(default = "one")]
        step: f64,
    },
    Select {
        default: String,
        options: Vec<Choice>,
    },
    Color {
        default: String,
    },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Choice {
    pub value: String,
    pub name: String,
}

fn one() -> f64 {
    1.0
}

/// The plugin's name in PascalCase, which is also the name of its folder.
pub fn is_id(id: &str) -> bool {
    (2..=64).contains(&id.len())
        && id.starts_with(|c: char| c.is_ascii_uppercase())
        && id.bytes().all(|b| b.is_ascii_alphanumeric())
        && !RESERVED.contains(&id.to_ascii_lowercase().as_str())
        // COM1, LPT1 and so on.
        && !(id.len() == 4 && (id.to_ascii_lowercase().starts_with("com") || id.to_ascii_lowercase().starts_with("lpt")))
}

/// `1.2.3`, as numbers.
fn numbers(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.split('.').map(|p| p.parse::<u32>().ok());
    let found = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(found)
}

/// A website a plugin may talk to: a plain name with a dot in it, no address, port or wildcard.
fn is_domain(name: &str) -> bool {
    let labels: Vec<&str> = name.split('.').collect();
    name.len() <= 253
        && labels.len() >= 2
        && labels.iter().all(|l| {
            !l.is_empty()
                && l.len() <= 63
                && !l.starts_with('-')
                && !l.ends_with('-')
                && l.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
        // The last part of a name is never a number; of an address it is.
        && !labels[labels.len() - 1].bytes().all(|b| b.is_ascii_digit())
}

pub fn is_permission(name: &str) -> bool {
    PERMISSIONS.contains(&name) || name.strip_prefix(NETWORK).is_some_and(is_domain)
}

/// Whether the permissions let a plugin talk to `host`. Only the very name asked for: not its subdomains.
pub fn allows_host(granted: &[String], host: &str) -> bool {
    granted.iter().filter_map(|p| p.strip_prefix(NETWORK)).any(|d| d.eq_ignore_ascii_case(host))
}

fn short(what: &str, text: &str, most: usize) -> Result<(), String> {
    if text.chars().count() > most {
        return Err(format!("{what} is longer than {most} characters"));
    }
    if text.chars().any(|c| c.is_control()) {
        return Err(format!("{what} has characters that cannot be shown"));
    }
    Ok(())
}

fn is_color(text: &str) -> bool {
    text.len() == 7 && text.starts_with('#') && text[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

impl Setting {
    fn check(&self) -> Result<(), String> {
        let key = &self.key;
        if key.is_empty() || key.len() > 40 || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
            return Err(format!("The setting key {key:?} may only have letters, digits and _"));
        }
        if self.name.trim().is_empty() {
            return Err(format!("The setting {key} needs a name"));
        }
        short(&format!("The name of the setting {key}"), &self.name, MAX_NAME)?;
        short(&format!("The description of the setting {key}"), &self.description, MAX_TEXT)?;
        match &self.kind {
            SettingKind::Number { default, min, max, step } => {
                if !(min < max && *step > 0.0 && (min..=max).contains(&default)) {
                    return Err(format!("The setting {key} needs min < max, a step above 0 and a default between them"));
                }
            }
            SettingKind::Select { default, options } => {
                if !options.iter().any(|o| o.value == *default) {
                    return Err(format!("The default of the setting {key} is not one of its options"));
                }
                for o in options {
                    short(&format!("An option of the setting {key}"), &o.name, MAX_NAME)?;
                }
            }
            SettingKind::Color { default } if !is_color(default) => {
                return Err(format!("The setting {key} needs a colour like #a4202a"));
            }
            _ => {}
        }
        Ok(())
    }
}

impl Manifest {
    /// Read and check a manifest. What is wrong is said in words, as it is mostly the plugin's author who sees it.
    pub fn read(json: &[u8]) -> Result<Self, String> {
        // Notepad and others start a file with a byte order mark.
        let json = json.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(json);
        let m: Manifest = serde_json::from_slice(json).map_err(|e| format!("manifest.json could not be read: {e}"))?;
        if !is_id(&m.id) {
            return Err(format!("The id {:?} must be in PascalCase, like MyPlugin", m.id));
        }
        if m.name.trim().is_empty() {
            return Err("The plugin needs a name".into());
        }
        short("The name", &m.name, MAX_NAME)?;
        short("The author", &m.author, MAX_NAME)?;
        if numbers(&m.version).is_none() {
            return Err(format!("The version {:?} must look like 1.0.0", m.version));
        }
        if let Some(least) = &m.min_app_version {
            let least_numbers = numbers(least).ok_or(format!("minAppVersion {least:?} must look like 1.0.0"))?;
            if numbers(env!("CARGO_PKG_VERSION")).is_some_and(|app| app < least_numbers) {
                return Err(format!("This plugin needs Readahead {least} or newer"));
            }
        }
        if m.permissions.len() > MAX_PERMISSIONS || m.settings.len() > MAX_SETTINGS {
            return Err("The plugin asks for too many permissions or settings".into());
        }
        if let Some(unknown) = m.permissions.iter().find(|p| !is_permission(p)) {
            return Err(format!("This version of Readahead does not know the permission {unknown:?}"));
        }
        for (i, s) in m.settings.iter().enumerate() {
            s.check()?;
            if m.settings[..i].iter().any(|other| other.key == s.key) {
                return Err(format!("Two settings are called {}", s.key));
            }
        }
        Ok(m)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(json: serde_json::Value) -> Result<Manifest, String> {
        Manifest::read(json.to_string().as_bytes())
    }

    #[test]
    fn a_plain_manifest_is_read() {
        let m = read(serde_json::json!({
            "id": "FixationReader", "name": "FixationReader", "version": "0.1.0", "permissions": ["reader:content"]
        }))
        .unwrap();
        assert_eq!(m.permissions, ["reader:content"]);
        assert!(m.settings.is_empty());
    }

    #[test]
    fn an_id_is_safe_as_a_folder() {
        for id in ["MyPlugin", "A1", "Abc123"] {
            assert!(is_id(id), "{id}");
        }
        for id in ["", "A", "myPlugin", "My-Plugin", "My.Plugin", "../Up", "A/B", "Con", "Nul", "Com1", "Lpt9", "Ünï", &"A".repeat(65)] {
            assert!(!is_id(id), "{id:?}");
        }
    }

    #[test]
    fn only_known_permissions_and_plain_websites() {
        for p in ["library:read", "network:api.example.com", "network:xn--e1afmkfd.com"] {
            assert!(is_permission(p), "{p}");
        }
        for p in [
            "everything", "network:", "network:*", "network:*.example.com", "network:localhost", "network:127.0.0.1",
            "network:example.com:80", "network:example.com/path", "network:Example.com", "network:[::1]", "network:a..b",
        ] {
            assert!(!is_permission(p), "{p}");
        }
    }

    #[test]
    fn a_website_is_only_itself() {
        let granted = vec!["library:read".to_string(), "network:example.com".to_string()];
        assert!(allows_host(&granted, "example.com"));
        assert!(allows_host(&granted, "EXAMPLE.com"));
        for host in ["evil.com", "api.example.com", "example.com.evil.com", "library:read", ""] {
            assert!(!allows_host(&granted, host), "{host}");
        }
    }

    #[test]
    fn what_is_wrong_is_said() {
        let base = |patch: serde_json::Value| {
            let mut m = serde_json::json!({ "id": "MyPlugin", "name": "My plugin", "version": "1.0.0" });
            m.as_object_mut().unwrap().extend(patch.as_object().unwrap().clone());
            read(m)
        };
        assert!(base(serde_json::json!({})).is_ok());
        for (patch, said) in [
            (serde_json::json!({ "id": "my-plugin" }), "PascalCase"),
            (serde_json::json!({ "version": "1.0" }), "1.0.0"),
            (serde_json::json!({ "name": " " }), "name"),
            (serde_json::json!({ "permissions": ["root"] }), "root"),
            (serde_json::json!({ "minAppVersion": "999.0.0" }), "999.0.0"),
            (serde_json::json!({ "settings": [{ "key": "a b", "name": "A", "type": "toggle" }] }), "letters"),
            (serde_json::json!({ "settings": [{ "key": "a", "name": "A", "type": "number", "default": 9, "min": 0, "max": 5 }] }), "min < max"),
            (serde_json::json!({ "settings": [{ "key": "a", "name": "A", "type": "select", "default": "x", "options": [] }] }), "options"),
            (serde_json::json!({ "settings": [{ "key": "a", "name": "A", "type": "color", "default": "red;}" }] }), "colour"),
        ] {
            let e = base(patch.clone()).unwrap_err();
            assert!(e.contains(said), "{patch}: {e}");
        }
    }

    #[test]
    fn settings_come_back_as_they_were_written() {
        let json = serde_json::json!({ "key": "size", "name": "Size", "description": "", "type": "number", "default": 2.0, "min": 1.0, "max": 5.0, "step": 0.5 });
        let s: Setting = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(serde_json::to_value(&s).unwrap(), json);
    }
}
