//! What is being read, on the reader's Discord profile (`discord`). Discord takes this from programs on the same computer,
//! over a pipe or a socket of its app's. A plugin never has that line itself: it says two lines of words, a time and a
//! picture, and the rest, such as links and buttons, is not there for it.
//!
//! There is one line for the whole app, and a plugin runs once in every window. So what each window last said is kept
//! here, and the profile shows the newest of them.

use std::{
    path::PathBuf,
    sync::{Mutex, OnceLock},
    time::Duration,
};

use reqwest::Url;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{Manager, State, WebviewWindow};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    sync::watch,
    time::timeout,
};

use super::{allowed, net::may_ask};
use crate::library::Library;

/// Readahead's "application" at discord.com/developers, put in by build.rs. Its name and picture there are what a profile
/// shows. Empty in a build that was not given one.
const APPLICATION: &str = match option_env!("READAHEAD_DISCORD_APP_ID") {
    Some(id) => id,
    None => "",
};

/// Discord takes five changes in 20 seconds.
const BETWEEN: Duration = Duration::from_secs(4);
/// How often to look whether Discord is there, or is still the one that was told.
const AGAIN: Duration = Duration::from_secs(15);
/// How long Discord has to answer.
const PATIENCE: Duration = Duration::from_secs(5);
/// The most letters in a line, as Discord counts them.
const MAX_LINE: usize = 128;
/// The longest address of a picture Discord takes.
const MAX_ADDRESS: usize = 256;
const MAX_ANSWER: usize = 1024 * 1024;

#[derive(Deserialize, Clone, Debug, PartialEq)]
pub struct Activity {
    details: String,
    #[serde(default)]
    state: String,
    /// When it began, in milliseconds: Discord counts up from there.
    #[serde(default)]
    since: Option<i64>,
    /// The address of a picture, which Discord fetches: from a website the plugin may talk to (`picture`).
    #[serde(default)]
    image: Option<String>,
}

/// A line as Discord takes it, which is from 2 to 128 letters. None for an empty one.
fn line(text: &str) -> Option<String> {
    let text = text.trim();
    match text.chars().count() {
        0 => None,
        1 => Some(format!("“{text}”")),
        _ if text.encode_utf16().count() <= MAX_LINE => Some(text.into()),
        _ => {
            let mut room = MAX_LINE - 1;
            let kept: String = text.chars().take_while(|c| room.checked_sub(c.len_utf16()).map(|left| room = left).is_some()).collect();
            Some(format!("{}…", kept.trim_end()))
        }
    }
}

impl Activity {
    fn json(&self) -> Value {
        let mut it = json!({ "instance": false });
        for (name, text) in [("details", &self.details), ("state", &self.state)] {
            if let Some(text) = line(text) {
                it[name] = text.into();
            }
        }
        if let Some(since) = self.since {
            it["timestamps"] = json!({ "start": since });
        }
        // Without one Discord shows the application's own.
        if let Some(image) = &self.image {
            it["assets"] = json!({ "large_image": image });
        }
        it
    }
}

/// Whether a plugin with these permissions may show this picture. Its address could carry what the plugin knows to whoever
/// is there, as a request of the plugin's own could.
fn picture(granted: &[String], image: &str) -> Result<(), String> {
    if image.len() > MAX_ADDRESS {
        return Err(format!("The address of the picture is longer than {MAX_ADDRESS} characters"));
    }
    may_ask(granted, &Url::parse(image).map_err(|_| format!("{image:?} is not a web address"))?)
}

// ---- Talking to Discord

const HELLO: u32 = 0;
const FRAME: u32 = 1;
const CLOSE: u32 = 2;
const PING: u32 = 3;
const PONG: u32 = 4;

/// A line to Discord's app. What was said over it is on the profile until it is dropped.
struct Line<S> {
    stream: S,
    said: u64,
}

impl<S: AsyncRead + AsyncWrite + Unpin> Line<S> {
    async fn open(stream: S, application: &str) -> Result<Self, String> {
        let mut line = Line { stream, said: 0 };
        line.send(HELLO, &json!({ "v": 1, "client_id": application })).await?;
        while line.hear().await?["evt"] != "READY" {}
        Ok(line)
    }

    async fn show(&mut self, activity: &Activity) -> Result<(), String> {
        self.said += 1;
        let nonce = self.said.to_string();
        let args = json!({ "pid": std::process::id(), "activity": activity.json() });
        self.send(FRAME, &json!({ "cmd": "SET_ACTIVITY", "args": args, "nonce": nonce })).await?;
        loop {
            let answer = self.hear().await?;
            if answer["nonce"] != nonce.as_str() {
                continue;
            }
            return if answer["evt"] == "ERROR" { Err(format!("Discord: {}", answer["data"]["message"])) } else { Ok(()) };
        }
    }

    async fn send(&mut self, kind: u32, what: &Value) -> Result<(), String> {
        let text = what.to_string();
        let mut bytes = Vec::with_capacity(8 + text.len());
        bytes.extend(kind.to_le_bytes());
        bytes.extend((text.len() as u32).to_le_bytes());
        bytes.extend(text.as_bytes());
        self.stream.write_all(&bytes).await.map_err(|e| e.to_string())?;
        self.stream.flush().await.map_err(|e| e.to_string())
    }

    /// The next thing it says that is meant for us.
    async fn hear(&mut self) -> Result<Value, String> {
        loop {
            let kind = self.stream.read_u32_le().await.map_err(|e| e.to_string())?;
            let length = self.stream.read_u32_le().await.map_err(|e| e.to_string())? as usize;
            if length > MAX_ANSWER {
                return Err("Discord said too much".into());
            }
            let mut bytes = vec![0; length];
            self.stream.read_exact(&mut bytes).await.map_err(|e| e.to_string())?;
            let what: Value = serde_json::from_slice(&bytes).unwrap_or_default();
            match kind {
                FRAME => return Ok(what),
                PING => self.send(PONG, &what).await?,
                CLOSE => return Err(format!("Discord hung up: {}", what["message"])),
                _ => {}
            }
        }
    }
}

#[cfg(windows)]
type Stream = tokio::net::windows::named_pipe::NamedPipeClient;
#[cfg(unix)]
type Stream = tokio::net::UnixStream;

#[cfg(windows)]
async fn connect(place: &std::path::Path) -> std::io::Result<Stream> {
    tokio::net::windows::named_pipe::ClientOptions::new().open(place)
}
#[cfg(unix)]
async fn connect(place: &std::path::Path) -> std::io::Result<Stream> {
    tokio::net::UnixStream::connect(place).await
}

/// Where Discord may listen. A second Discord (its beta) takes the next number.
fn places() -> Vec<PathBuf> {
    #[cfg(windows)]
    let folders = [PathBuf::from(r"\\.\pipe")];
    #[cfg(unix)]
    let folders = {
        let temp = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"].iter().find_map(std::env::var_os);
        let temp = PathBuf::from(temp.unwrap_or_else(|| "/tmp".into()));
        // As a Flatpak and as a Snap it has a folder of its own there.
        [temp.clone(), temp.join("app/com.discordapp.Discord"), temp.join("snap.discord")]
    };
    folders.iter().flat_map(|folder| (0..10).map(|n| folder.join(format!("discord-ipc-{n}")))).collect()
}

async fn call(application: &str) -> Option<Line<Stream>> {
    for place in places() {
        let Ok(stream) = connect(&place).await else { continue };
        match timeout(PATIENCE, Line::open(stream, application)).await {
            Ok(Ok(line)) => return Some(line),
            Ok(Err(e)) => eprintln!("{e}"),
            Err(_) => eprintln!("Discord does not answer"),
        }
    }
    None
}

/// Keep the profile as it is wanted, for as long as the app runs. Discord may be started later, or again.
async fn keep(mut wanted: watch::Receiver<Option<Activity>>) {
    let mut line = None;
    loop {
        let want = wanted.borrow_and_update().clone();
        let Some(activity) = want else {
            // Hanging up takes it off the profile.
            line = None;
            if wanted.changed().await.is_err() {
                return;
            }
            continue;
        };
        if line.is_none() {
            line = call(APPLICATION).await;
        }
        if let Some(open) = &mut line {
            match timeout(PATIENCE, open.show(&activity)).await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => {
                    eprintln!("{e}");
                    line = None;
                }
                Err(_) => line = None,
            }
        }
        // Not too often, but what should no longer be seen goes at once.
        let _ = timeout(BETWEEN, wanted.wait_for(Option::is_none)).await.is_ok();
        let same = *wanted.borrow() == Some(activity);
        if same {
            let _ = timeout(AGAIN, wanted.changed()).await;
        }
    }
}

// ---- What the windows want

struct Said {
    window: String,
    plugin: String,
    activity: Activity,
}

#[derive(Default)]
pub struct Discord {
    /// By every plugin in every window, the newest last.
    said: Mutex<Vec<Said>>,
    wanted: OnceLock<watch::Sender<Option<Activity>>>,
}

impl Discord {
    fn change(&self, how: impl FnOnce(&mut Vec<Said>)) {
        let mut said = self.said.lock().unwrap_or_else(|e| e.into_inner());
        how(&mut said);
        let newest = said.last().map(|s| s.activity.clone());
        if newest.is_none() && self.wanted.get().is_none() {
            return; // nothing was ever shown
        }
        let wanted = self.wanted.get_or_init(|| {
            let (tell, wanted) = watch::channel(None);
            tauri::async_runtime::spawn(keep(wanted));
            tell
        });
        wanted.send_if_modified(|now| {
            let other = *now != newest;
            *now = newest;
            other
        });
    }

    fn set(&self, window: &str, plugin: &str, activity: Option<Activity>) {
        self.change(|said| {
            said.retain(|s| s.window != window || s.plugin != plugin);
            said.extend(activity.map(|activity| Said { window: window.into(), plugin: plugin.into(), activity }));
        });
    }

    fn forget(&self, window: &str) {
        self.change(|said| said.retain(|s| s.window != window));
    }
}

/// Show this on the reader's profile, or nothing more of this plugin's from this window. The last needs no permission: a
/// plugin that was turned off is cleaned up after.
#[tauri::command]
pub async fn plugin_discord(
    window: WebviewWindow,
    lib: State<'_, Library>,
    discord: State<'_, Discord>,
    id: String,
    activity: Option<Activity>,
) -> Result<(), String> {
    if let Some(activity) = &activity {
        let row = allowed(&*lib.db()?, &id, "discord")?;
        if let Some(image) = &activity.image {
            picture(&row.granted, image)?;
        }
        if APPLICATION.is_empty() {
            return Err("This build of Readahead is not known to Discord".into());
        }
    }
    discord.set(window.label(), &id, activity);
    Ok(())
}

/// A window closed, and the plugins in it with it.
pub fn window_closed(window: &tauri::Window) {
    window.state::<Discord>().forget(window.label());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reading(details: &str) -> Activity {
        Activity { details: details.into(), state: String::new(), since: None, image: None }
    }

    fn run<T>(what: impl std::future::Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(what)
    }

    #[test]
    fn a_line_is_as_long_as_discord_takes() {
        assert_eq!(line("  "), None);
        assert_eq!(line("V").unwrap(), "“V”");
        assert_eq!(line(" It ").unwrap(), "It");
        assert_eq!(line(&"a".repeat(128)).unwrap(), "a".repeat(128));
        assert_eq!(line(&"a".repeat(129)).unwrap(), format!("{}…", "a".repeat(127)));
        // These count for two each.
        assert_eq!(line(&"📚".repeat(65)).unwrap(), format!("{}…", "📚".repeat(63)));
    }

    #[test]
    fn what_is_left_out_is_not_sent() {
        assert_eq!(reading("Dune").json(), json!({ "instance": false, "details": "Dune" }));
        let all = Activity { details: "Dune".into(), state: "44%".into(), since: Some(5), image: Some("https://a.com/1".into()) };
        assert_eq!(
            all.json(),
            json!({ "instance": false, "details": "Dune", "state": "44%", "timestamps": { "start": 5 }, "assets": { "large_image": "https://a.com/1" } })
        );
    }

    #[test]
    fn a_picture_is_from_a_website_the_plugin_may_use() {
        let granted = ["discord".to_string(), "network:covers.example.com".to_string()];
        assert!(picture(&granted, "https://covers.example.com/b/1-L.jpg").is_ok());
        for bad in ["https://example.com/1.jpg", "http://covers.example.com/1.jpg", "https://covers.example.com@evil.com/1.jpg", "logo", ""] {
            assert!(picture(&granted, bad).is_err(), "{bad}");
        }
        assert!(picture(&granted, &format!("https://covers.example.com/{}", "a".repeat(256))).is_err());
    }

    #[test]
    fn it_says_hello_answers_a_ping_and_shows_a_book() {
        run(async {
            let (ours, theirs) = tokio::io::duplex(4096);
            let discord = tokio::spawn(async move {
                // The same line from the other end.
                let mut d = Line { stream: theirs, said: 0 };
                assert_eq!(d.stream.read_u32_le().await.unwrap(), HELLO);
                let mut hello = vec![0; d.stream.read_u32_le().await.unwrap() as usize];
                d.stream.read_exact(&mut hello).await.unwrap();
                assert_eq!(serde_json::from_slice::<Value>(&hello).unwrap(), json!({ "v": 1, "client_id": "42" }));
                d.send(FRAME, &json!({ "cmd": "DISPATCH", "evt": "READY" })).await.unwrap();

                let asked = d.hear().await.unwrap();
                assert_eq!(asked["cmd"], "SET_ACTIVITY");
                assert_eq!(asked["args"]["activity"]["details"], "Dune");
                d.send(PING, &json!({ "n": 1 })).await.unwrap();
                assert_eq!(d.stream.read_u32_le().await.unwrap(), PONG);
                let mut pong = vec![0; d.stream.read_u32_le().await.unwrap() as usize];
                d.stream.read_exact(&mut pong).await.unwrap();
                d.send(FRAME, &json!({ "evt": "SOMETHING_ELSE", "nonce": null })).await.unwrap();
                d.send(FRAME, &json!({ "evt": null, "nonce": asked["nonce"] })).await.unwrap();

                let asked = d.hear().await.unwrap();
                d.send(FRAME, &json!({ "evt": "ERROR", "nonce": asked["nonce"], "data": { "message": "no" } })).await.unwrap();
                d.send(CLOSE, &json!({ "code": 4000, "message": "Invalid Client ID" })).await.unwrap();
            });
            let mut line = Line::open(ours, "42").await.unwrap();
            line.show(&reading("Dune")).await.unwrap();
            assert!(line.show(&reading("Dune")).await.unwrap_err().contains("no"));
            assert!(line.hear().await.unwrap_err().contains("Invalid Client ID"));
            discord.await.unwrap();
        });
    }

    #[test]
    fn the_newest_window_is_the_one_shown() {
        // Not the real one: a channel in place of the line to Discord.
        let discord = Discord::default();
        let (tell, now) = watch::channel(None);
        discord.wanted.set(tell).unwrap();
        let shown = || now.borrow().as_ref().map(|a| a.details.clone());
        discord.set("main", "A", Some(reading("One")));
        discord.set("book-1", "A", Some(reading("Two")));
        assert_eq!(shown().as_deref(), Some("Two"));
        discord.set("main", "A", Some(reading("One, page 2")));
        assert_eq!(shown().as_deref(), Some("One, page 2"));
        discord.set("main", "A", None);
        assert_eq!(shown().as_deref(), Some("Two"));
        discord.set("book-1", "B", None);
        assert_eq!(shown().as_deref(), Some("Two"));
        discord.forget("book-1");
        assert_eq!(shown(), None);
    }

    /// Against the Discord on this computer, which refuses a made-up application: cargo test real_discord -- --ignored
    #[test]
    #[ignore]
    fn real_discord_answers() {
        run(async {
            for place in places() {
                let Ok(stream) = connect(&place).await else { continue };
                let refused = timeout(PATIENCE, Line::open(stream, "1")).await.expect("no answer").err();
                println!("{}: {refused:?}", place.display());
                assert!(refused.unwrap().contains("hung up"));
                return;
            }
            panic!("Discord is not running");
        });
    }
}
