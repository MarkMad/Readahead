//! Natural voices made on this computer, for reading aloud: Supertonic, Kokoro (including Russian Kokoro with RUAccent
//! stress & orthoepy), and Piper models run with sherpa-onnx. None comes with the app; each pack is downloaded when
//! asked for, into the app's folder (`voices/<pack>`).

mod catalog;
mod download;
mod synth;

use catalog::{pack, Engine, PACKS, READY};
use crate::library::err;
use crate::ru_g2p::RuG2pCache;
use serde::Serialize;
use sherpa_onnx::OfflineTts;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|d| d.join("voices")).map_err(err)
}

/// How long a voice stays loaded after the last thing it said.
const KEPT_FOR: Duration = Duration::from_secs(5 * 60);

/// The voice that was used last, kept loaded for a while: loading a model takes a moment, but it holds hundreds of MB.
#[derive(Default)]
pub struct Voices {
    pub(super) loaded: Mutex<Option<(String, Arc<OfflineTts>)>>,
    /// One sentence is made at a time (espeak-ng is not to be used from two threads at once).
    pub(super) making: Mutex<()>,
    /// Downloads asked to stop.
    pub(super) cancelled: Mutex<HashSet<String>>,
    /// Cached Russian stress & ё dictionary for Kokoro-RU (and Piper-RU).
    pub(super) ru_g2p: RuG2pCache,
    /// How many times a voice was asked to say something.
    asked: AtomicU64,
}

impl Voices {
    /// Let go of the voice and the Russian dictionary, unless something was asked for after `last`. Says whether it did.
    fn rest(&self, last: u64) -> bool {
        let _one = self.making.lock().unwrap();
        if self.asked.load(Ordering::SeqCst) != last {
            return false;
        }
        *self.loaded.lock().unwrap() = None;
        self.ru_g2p.invalidate();
        true
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackInfo {
    id: &'static str,
    engine: Engine,
    size: u32,
    installed: bool,
    voices: Vec<VoiceInfo>,
    langs: &'static [&'static str],
}

#[derive(Serialize)]
pub struct VoiceInfo {
    /// `<pack>/<speaker>`, as voice_say takes it.
    id: String,
    name: &'static str,
    lang: &'static str,
}

/// The packs on offer, and which are downloaded.
#[tauri::command]
pub fn voice_packs(app: AppHandle) -> Result<Vec<PackInfo>, String> {
    let root = root(&app)?;
    Ok(PACKS
        .iter()
        .map(|p| PackInfo {
            id: p.id,
            engine: p.engine,
            size: p.size,
            installed: root.join(p.id).join(READY).exists(),
            voices: p
                .voices
                .iter()
                .map(|v| VoiceInfo {
                    id: format!("{}/{}", p.id, v.sid),
                    name: v.name,
                    lang: v.lang,
                })
                .collect(),
            langs: p.langs,
        })
        .collect())
}

/// Download a pack and unpack it. Says how far it got with "voice-download" events.
#[tauri::command]
pub async fn voice_download(app: AppHandle, voices: State<'_, Voices>, pack_id: String) -> Result<(), String> {
    let pack = pack(&pack_id)?;
    let root = root(&app)?;
    download::download_pack(&app, &voices, pack, &root).await
}

#[tauri::command]
pub fn voice_cancel(voices: State<'_, Voices>, pack_id: String) {
    voices.cancelled.lock().unwrap().insert(pack_id);
}

#[tauri::command]
pub fn voice_delete(app: AppHandle, voices: State<'_, Voices>, pack_id: String) -> Result<(), String> {
    let pack = pack(&pack_id)?;
    let mut loaded = voices.loaded.lock().unwrap();
    if loaded.as_ref().is_some_and(|(id, _)| id == pack.id) {
        *loaded = None;
    }
    let dir = root(&app)?.join(pack.id);
    match std::fs::remove_dir_all(dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

/// Say `text` with a voice (`<pack>/<speaker>`, from voice_packs), in `lang` where the voice speaks several. The
/// sound comes back as bytes: the sample rate (u32), then the samples (f32), all little-endian.
#[tauri::command]
pub async fn voice_say(
    app: AppHandle,
    voice: String,
    text: String,
    speed: f32,
    lang: Option<String>,
) -> Result<tauri::ipc::Response, String> {
    let root = root(&app)?;
    let last = app.state::<Voices>().asked.fetch_add(1, Ordering::SeqCst) + 1;
    let later = app.clone();
    let said = tauri::async_runtime::spawn_blocking(move || {
        let voices = app.state::<Voices>();
        synth::say(&voices, &root, &voice, &text, speed, lang.as_deref().unwrap_or(""))
    })
    .await;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(KEPT_FOR).await;
        // Off the async threads: it waits for a sentence being made.
        let _ = tauri::async_runtime::spawn_blocking(move || later.state::<Voices>().rest(last)).await;
    });
    said.map_err(err)?.map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn a_voice_rests_only_when_nothing_was_asked_since() {
        let voices = Voices::default();
        voices.asked.store(2, Ordering::SeqCst);
        assert!(!voices.rest(1));
        assert!(voices.rest(2));
    }

    /// Times each voice in `VOICES` (comma separated, "pack/sid") on the lines of `RU_IN`, from the voices folder
    /// `VOICES_ROOT`, and writes what it said to `<OUT_DIR>/<pack>-<sid>.wav`: `cargo test --release time_voices -- --ignored`.
    #[test]
    #[ignore]
    fn time_voices() {
        let root = PathBuf::from(std::env::var("VOICES_ROOT").unwrap());
        let out_dir = PathBuf::from(std::env::var("OUT_DIR").unwrap());
        let input = std::fs::read_to_string(std::env::var("RU_IN").unwrap()).unwrap();
        let lines: Vec<&str> = input.lines().filter(|l| !l.trim().is_empty()).collect();
        let voices = Voices::default();
        for voice in std::env::var("VOICES").unwrap().split(',') {
            let t = Instant::now();
            if let Err(e) = synth::say(&voices, &root, voice, "Да.", 1.0, "ru") {
                eprintln!("{voice}: {e}");
                continue;
            }
            let load = t.elapsed();
            let (mut made, mut said, mut rate, mut all) = (Duration::ZERO, 0f64, 0u32, Vec::<f32>::new());
            for line in &lines {
                let t = Instant::now();
                let out = synth::say(&voices, &root, voice, line, 1.0, "ru").unwrap();
                made += t.elapsed();
                rate = u32::from_le_bytes(out[..4].try_into().unwrap());
                let samples: Vec<f32> = out[4..].chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect();
                said += samples.len() as f64 / rate as f64;
                all.extend(samples);
                all.extend(std::iter::repeat_n(0.0, rate as usize / 3));
            }
            eprintln!(
                "{voice}: loads in {load:.1?}, {:.0} ms a sentence, {:.2}× real time",
                made.as_secs_f64() * 1000.0 / lines.len() as f64,
                made.as_secs_f64() / said
            );
            let mut wav = Vec::new();
            let data_len = (all.len() * 2) as u32;
            for part in [
                &b"RIFF"[..],
                &(36 + data_len).to_le_bytes(),
                b"WAVEfmt ",
                &16u32.to_le_bytes(),
                &1u16.to_le_bytes(),
                &1u16.to_le_bytes(),
                &rate.to_le_bytes(),
                &(rate * 2).to_le_bytes(),
                &2u16.to_le_bytes(),
                &16u16.to_le_bytes(),
                b"data",
                &data_len.to_le_bytes(),
            ] {
                wav.extend_from_slice(part);
            }
            for s in all {
                wav.extend_from_slice(&((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
            }
            std::fs::write(out_dir.join(format!("{}.wav", voice.replace('/', "-"))), wav).unwrap();
        }
    }
}
