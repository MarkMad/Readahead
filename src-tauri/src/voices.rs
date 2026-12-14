//! Natural voices made on this computer, for reading aloud: Supertonic, Kokoro and Piper models run with sherpa-onnx.
//! None comes with the app; each pack is downloaded when asked for, into the app's folder (`voices/<pack>`).
//! Supertonic reads the text as it is. For Kokoro and Piper the words are turned into sounds (phonemes) with espeak-ng
//! first (piper-phonemize), as sherpa-onnx no longer does that itself.

use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use sherpa_onnx::{
    GenerationConfig, OfflineTts, OfflineTtsConfig, OfflineTtsKokoroModelConfig, OfflineTtsModelConfig,
    OfflineTtsSupertonicModelConfig, OfflineTtsVitsModelConfig,
};
use tauri::{AppHandle, Emitter, Manager, State};

/// Where sherpa-onnx publishes its voice packs.
const BASE: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models";
/// Written last into a pack's folder: without it the folder is an unfinished download.
const READY: &str = ".ready";

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Engine {
    Supertonic,
    Kokoro,
    Piper,
}

struct Pack {
    /// The archive's name, without .tar.bz2, and the folder it unpacks to.
    id: &'static str,
    engine: Engine,
    /// The download, in MB.
    size: u32,
    voices: &'static [V],
    /// Every voice speaks all of these (Supertonic): in the book's language, when it is one of them.
    langs: &'static [&'static str],
}

struct V {
    /// The speaker in the model.
    sid: i32,
    name: &'static str,
    /// BCP 47, as the page's voices have it.
    lang: &'static str,
    /// The espeak-ng voice that turns this language's words into sounds.
    espeak: &'static str,
}

const fn v(sid: i32, name: &'static str, lang: &'static str, espeak: &'static str) -> V {
    V { sid, name, lang, espeak }
}

macro_rules! piper {
    ($id:literal, $size:literal, $name:literal, $lang:literal, $espeak:literal) => {
        Pack { id: $id, engine: Engine::Piper, size: $size, voices: &[v(0, $name, $lang, $espeak)], langs: &[] }
    };
}

/// Kokoro's voices worth offering (of its 54): English, French, Spanish, Italian, Portuguese and Hindi.
const KOKORO: &[V] = &[
    v(3, "Heart", "en-US", "en-us"),
    v(2, "Bella", "en-US", "en-us"),
    v(6, "Nicole", "en-US", "en-us"),
    v(16, "Michael", "en-US", "en-us"),
    v(14, "Fenrir", "en-US", "en-us"),
    v(18, "Puck", "en-US", "en-us"),
    v(21, "Emma", "en-GB", "en-gb"),
    v(22, "Isabella", "en-GB", "en-gb"),
    v(26, "George", "en-GB", "en-gb"),
    v(25, "Fable", "en-GB", "en-gb"),
    v(30, "Siwis", "fr-FR", "fr-fr"),
    v(28, "Dora", "es-ES", "es"),
    v(29, "Alex", "es-ES", "es"),
    v(35, "Sara", "it-IT", "it"),
    v(36, "Nicola", "it-IT", "it"),
    v(42, "Dora", "pt-BR", "pt-br"),
    v(43, "Alex", "pt-BR", "pt-br"),
    v(31, "Alpha", "hi-IN", "hi"),
    v(33, "Omega", "hi-IN", "hi"),
];

/// Supertonic's ten voices, each speaking all its languages ("mul": the language comes with the text).
const SUPERTONIC: &[V] = &[
    v(0, "F1", "mul", ""),
    v(1, "F2", "mul", ""),
    v(2, "F3", "mul", ""),
    v(3, "F4", "mul", ""),
    v(4, "F5", "mul", ""),
    v(5, "M1", "mul", ""),
    v(6, "M2", "mul", ""),
    v(7, "M3", "mul", ""),
    v(8, "M4", "mul", ""),
    v(9, "M5", "mul", ""),
];

/// The packs on offer. Supertonic: one download, 31 languages, Russian and Romanian among them. Kokoro: one download,
/// English, French, Spanish, Italian, Portuguese and Hindi. Piper: a voice per download, small.
const PACKS: &[Pack] = &[
    Pack {
        id: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11",
        engine: Engine::Supertonic,
        size: 122,
        voices: SUPERTONIC,
        langs: &[
            "ar", "bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hi", "hr", "hu", "id", "it", "ja", "ko",
            "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi",
        ],
    },
    Pack { id: "kokoro-int8-multi-lang-v1_0", engine: Engine::Kokoro, size: 126, voices: KOKORO, langs: &[] },
    // The same at full size: twice as fast on processors without int8 instructions (older than about 2019).
    Pack { id: "kokoro-multi-lang-v1_0", engine: Engine::Kokoro, size: 333, voices: KOKORO, langs: &[] },
    piper!("vits-piper-en_US-lessac-medium-int8", 19, "Lessac", "en-US", "en-us"),
    piper!("vits-piper-en_US-ryan-medium-int8", 20, "Ryan", "en-US", "en-us"),
    piper!("vits-piper-en_GB-alba-medium-int8", 20, "Alba", "en-GB", "en-gb"),
    piper!("vits-piper-ru_RU-irina-medium-int8", 20, "Irina", "ru-RU", "ru"),
    piper!("vits-piper-ru_RU-denis-medium-int8", 20, "Denis", "ru-RU", "ru"),
    piper!("vits-piper-ru_RU-dmitri-medium-int8", 20, "Dmitri", "ru-RU", "ru"),
    piper!("vits-piper-ro_RO-mihai-medium-int8", 20, "Mihai", "ro-RO", "ro"),
    piper!("vits-piper-fr_FR-siwis-medium-int8", 19, "Siwis", "fr-FR", "fr-fr"),
    piper!("vits-piper-fr_FR-tom-medium-int8", 20, "Tom", "fr-FR", "fr-fr"),
    piper!("vits-piper-de_DE-thorsten-medium-int8", 19, "Thorsten", "de-DE", "de"),
    piper!("vits-piper-es_ES-davefx-medium-int8", 20, "Davefx", "es-ES", "es"),
    piper!("vits-piper-it_IT-paola-medium-int8", 20, "Paola", "it-IT", "it"),
    piper!("vits-piper-pl_PL-gosia-medium-int8", 20, "Gosia", "pl-PL", "pl"),
    piper!("vits-piper-pt_BR-faber-medium-int8", 20, "Faber", "pt-BR", "pt-br"),
];

fn pack(id: &str) -> Result<&'static Pack, String> {
    PACKS.iter().find(|p| p.id == id).ok_or_else(|| format!("No voice pack {id}"))
}

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|d| d.join("voices")).map_err(|e| e.to_string())
}

/// The voice that was used last, kept loaded: loading a model takes a moment.
#[derive(Default)]
pub struct Voices {
    loaded: Mutex<Option<(String, Arc<OfflineTts>)>>,
    /// One sentence is made at a time (espeak-ng is not to be used from two threads at once).
    making: Mutex<()>,
    /// Downloads asked to stop.
    cancelled: Mutex<HashSet<String>>,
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
                .map(|v| VoiceInfo { id: format!("{}/{}", p.id, v.sid), name: v.name, lang: v.lang })
                .collect(),
            langs: p.langs,
        })
        .collect())
}

#[derive(Clone, Serialize)]
struct Progress<'a> {
    pack: &'a str,
    received: u64,
    total: u64,
}

/// Download a pack and unpack it. Says how far it got with "voice-download" events.
#[tauri::command]
pub async fn voice_download(app: AppHandle, voices: State<'_, Voices>, pack_id: String) -> Result<(), String> {
    let pack = pack(&pack_id)?;
    let root = root(&app)?;
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    voices.cancelled.lock().unwrap().remove(pack.id);
    let archive = root.join(format!("{}.tar.bz2.part", pack.id));
    let result = fetch(&app, &voices, pack, &archive).await;
    if let Err(e) = result {
        let _ = std::fs::remove_file(&archive);
        return Err(e);
    }
    let unpack_to = root.clone();
    let id = pack.id;
    tauri::async_runtime::spawn_blocking(move || unpack(&archive, &unpack_to, id))
        .await
        .map_err(|e| e.to_string())?
}

async fn fetch(app: &AppHandle, voices: &Voices, pack: &Pack, to: &Path) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .user_agent(concat!("Readahead/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    let mut response = client
        .get(format!("{BASE}/{}.tar.bz2", pack.id))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    let total = response.content_length().unwrap_or(pack.size as u64 * 1_048_576);
    let mut file = std::fs::File::create(to).map_err(|e| e.to_string())?;
    let mut received = 0u64;
    let mut said = Instant::now();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if voices.cancelled.lock().unwrap().remove(pack.id) {
            return Err("cancelled".into());
        }
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        received += chunk.len() as u64;
        if said.elapsed() > Duration::from_millis(150) {
            said = Instant::now();
            let _ = app.emit("voice-download", Progress { pack: pack.id, received, total });
        }
    }
    let _ = app.emit("voice-download", Progress { pack: pack.id, received: total, total });
    file.flush().map_err(|e| e.to_string())
}

/// Unpack next to the finished folder, then put it in place, so a pack is there whole or not at all.
fn unpack(archive: &Path, root: &Path, id: &str) -> Result<(), String> {
    let work = root.join(format!(".unpacking-{id}"));
    let _ = std::fs::remove_dir_all(&work);
    let file = std::fs::File::open(archive).map_err(|e| e.to_string())?;
    let result = tar::Archive::new(bzip2::read::BzDecoder::new(std::io::BufReader::new(file)))
        .unpack(&work)
        .map_err(|e| format!("Could not unpack the voice: {e}"));
    let _ = std::fs::remove_file(archive);
    result?;
    let target = root.join(id);
    let _ = std::fs::remove_dir_all(&target);
    std::fs::rename(work.join(id), &target).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&work);
    // Not needed: the phonemes come from piper-phonemize's own copy.
    let _ = std::fs::remove_dir_all(target.join("espeak-ng-data"));
    std::fs::write(target.join(READY), b"").map_err(|e| e.to_string())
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
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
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
    tauri::async_runtime::spawn_blocking(move || {
        let voices = app.state::<Voices>();
        say(&voices, &root, &voice, &text, speed, lang.as_deref().unwrap_or(""))
    })
    .await
    .map_err(|e| e.to_string())?
    .map(tauri::ipc::Response::new)
}

fn say(voices: &Voices, root: &Path, voice: &str, text: &str, speed: f32, lang: &str) -> Result<Vec<u8>, String> {
    let (pack_id, sid) = voice.rsplit_once('/').ok_or("Not a voice")?;
    let pack = pack(pack_id)?;
    let sid: i32 = sid.parse().map_err(|_| "Not a voice")?;
    let v = pack.voices.iter().find(|v| v.sid == sid).ok_or("Not a voice")?;
    let _one = voices.making.lock().unwrap();
    let tts = engine(voices, root, pack)?;
    let rate = tts.sample_rate() as u32;
    let mut out = rate.to_le_bytes().to_vec();
    if text.trim().is_empty() {
        return Ok(out);
    }
    let config = if pack.engine == Engine::Supertonic {
        // Its own language code, or "na": read without one.
        let base = lang.split(['-', '_']).next().unwrap_or("").to_lowercase();
        let lang = pack.langs.iter().find(|l| **l == base).copied().unwrap_or("na");
        GenerationConfig {
            sid,
            speed: speed.clamp(0.3, 4.0),
            num_steps: 6,
            extra: Some([("lang".to_string(), serde_json::json!(lang))].into()),
            ..Default::default()
        }
    } else {
        phonemized(v, sid, text, speed)?
    };
    if config.phoneme_codepoints.as_ref().is_some_and(|s| s.is_empty()) {
        return Ok(out);
    }
    let text = if pack.engine == Engine::Supertonic { text } else { "" };
    let audio = tts
        .generate_with_config(text, &config, None::<fn(&[f32], f32) -> bool>)
        .ok_or("The voice could not say it")?;
    out.reserve(audio.samples().len() * 4);
    for s in audio.samples() {
        out.extend_from_slice(&s.to_le_bytes());
    }
    Ok(out)
}

fn phonemized(v: &V, sid: i32, text: &str, speed: f32) -> Result<GenerationConfig, String> {
    let phonemes = piper_phonemize::phonemize(text, v.espeak).ok_or("The voice could not read that")?;
    let sentences: Vec<Vec<i32>> = (0..phonemes.num_sentences())
        .filter_map(|i| phonemes.get_phonemes(i))
        .filter(|s| !s.is_empty())
        .collect();
    Ok(GenerationConfig {
        sid,
        speed: speed.clamp(0.3, 4.0),
        phoneme_codepoints: Some(sentences),
        ..Default::default()
    })
}

/// The pack's model, loaded (or the one kept from last time).
fn engine(voices: &Voices, root: &Path, pack: &Pack) -> Result<Arc<OfflineTts>, String> {
    let mut loaded = voices.loaded.lock().unwrap();
    if let Some((id, tts)) = loaded.as_ref() {
        if *id == pack.id {
            return Ok(tts.clone());
        }
    }
    *loaded = None; // one model in memory at a time
    let dir = root.join(pack.id);
    if !dir.join(READY).exists() {
        return Err("That voice is not downloaded".into());
    }
    let path = |name: &str| Some(dir.join(name).to_string_lossy().into_owned());
    let mut model = OfflineTtsModelConfig {
        num_threads: std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(1, 4)) as i32,
        ..Default::default()
    };
    match pack.engine {
        Engine::Supertonic => {
            model.supertonic = OfflineTtsSupertonicModelConfig {
                duration_predictor: path("duration_predictor.int8.onnx"),
                text_encoder: path("text_encoder.int8.onnx"),
                vector_estimator: path("vector_estimator.int8.onnx"),
                vocoder: path("vocoder.int8.onnx"),
                tts_json: path("tts.json"),
                unicode_indexer: path("unicode_indexer.bin"),
                voice_style: path("voice.bin"),
            }
        }
        Engine::Kokoro => {
            let file = if dir.join("model.onnx").exists() { "model.onnx" } else { "model.int8.onnx" };
            model.kokoro = OfflineTtsKokoroModelConfig {
                model: path(file),
                voices: path("voices.bin"),
                tokens: path("tokens.txt"),
                ..Default::default()
            }
        }
        Engine::Piper => {
            let onnx = std::fs::read_dir(&dir)
                .map_err(|e| e.to_string())?
                .filter_map(|e| e.ok().map(|e| e.path()))
                .find(|p| p.extension().is_some_and(|x| x == "onnx"))
                .ok_or("The voice's model is missing")?;
            model.vits = OfflineTtsVitsModelConfig {
                model: Some(onnx.to_string_lossy().into_owned()),
                tokens: path("tokens.txt"),
                ..Default::default()
            }
        }
    }
    let tts = OfflineTts::create(&OfflineTtsConfig { model, ..Default::default() })
        .map(Arc::new)
        .ok_or("The voice could not be loaded")?;
    *loaded = Some((pack.id.to_string(), tts.clone()));
    Ok(tts)
}
