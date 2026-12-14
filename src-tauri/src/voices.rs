//! Natural voices made on this computer, for reading aloud: Supertonic, Kokoro (including Russian Kokoro with RUAccent
//! stress & orthoepy), and Piper models run with sherpa-onnx. None comes with the app; each pack is downloaded when
//! asked for, into the app's folder (`voices/<pack>`).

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

use crate::ru_g2p::{self, RuG2pCache};

/// Where sherpa-onnx publishes its voice packs.
const BASE: &str = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models";
/// HuggingFace repository for Russian Kokoro-82M (OpenRAIL-M).
const KOKORO_RU_BASE: &str = "https://huggingface.co/zaakirio/kokoro-ru/resolve/main";
/// Shared directory for the Russian stress dictionary and acute-aware espeak-ng ru_dict.
const RU_G2P_DIR: &str = ".ru-g2p";
/// Written last into a pack's folder: without it the folder is an unfinished download.
const READY: &str = ".ready";

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Engine {
    Supertonic,
    Kokoro,
    Piper,
}

#[derive(Clone, Copy)]
enum Source {
    /// A `.tar.bz2` release archive from k2-fsa/sherpa-onnx.
    SherpaArchive,
    /// Russian Kokoro-82M from zaakirio/kokoro-ru + RUAccent stress dictionary.
    KokoroRu {
        model_file: &'static str,
        out_name: &'static str,
        voices: &'static [(&'static str, &'static str)],
    },
}

struct Pack {
    /// The archive's name (without .tar.bz2), and the folder it unpacks to.
    id: &'static str,
    engine: Engine,
    source: Source,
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
        Pack {
            id: $id,
            engine: Engine::Piper,
            source: Source::SherpaArchive,
            size: $size,
            voices: &[v(0, $name, $lang, $espeak)],
            langs: &[],
        }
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

const KOKORO_RU_FEMALE: &[V] = &[
    v(0, "Sveta", "ru-RU", "ru"),
    v(1, "Masha", "ru-RU", "ru"),
];

const KOKORO_RU_MALE: &[V] = &[
    v(0, "Dima", "ru-RU", "ru"),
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

/// The packs on offer. Russian Kokoro (native studio voices + RUAccent stress), Supertonic (31 languages),
/// multilingual Kokoro (EN/FR/ES/IT/PT/HI), and Piper (lightweight per-voice packs).
const PACKS: &[Pack] = &[
    Pack {
        id: "kokoro-ru-v2-fp32",
        engine: Engine::Kokoro,
        source: Source::KokoroRu {
            model_file: "onnx/model.onnx",
            out_name: "model.onnx",
            voices: &[("sveta", "voices/sveta.bin"), ("masha", "voices/masha.bin")],
        },
        size: 312,
        voices: KOKORO_RU_FEMALE,
        langs: &[],
    },
    Pack {
        id: "kokoro-ru-v2",
        engine: Engine::Kokoro,
        source: Source::KokoroRu {
            model_file: "onnx/model_quantized.onnx",
            out_name: "model.int8.onnx",
            voices: &[("sveta", "voices/sveta.bin"), ("masha", "voices/masha.bin")],
        },
        size: 154,
        voices: KOKORO_RU_FEMALE,
        langs: &[],
    },
    Pack {
        id: "kokoro-ru-v2-dima-fp32",
        engine: Engine::Kokoro,
        source: Source::KokoroRu {
            model_file: "onnx/model_dima.onnx",
            out_name: "model.onnx",
            voices: &[("dima", "voices/dima.bin")],
        },
        size: 311,
        voices: KOKORO_RU_MALE,
        langs: &[],
    },
    Pack {
        id: "kokoro-ru-v2-dima",
        engine: Engine::Kokoro,
        source: Source::KokoroRu {
            model_file: "onnx/model_dima_quantized.onnx",
            out_name: "model.int8.onnx",
            voices: &[("dima", "voices/dima.bin")],
        },
        size: 133,
        voices: KOKORO_RU_MALE,
        langs: &[],
    },
    Pack {
        id: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11",
        engine: Engine::Supertonic,
        source: Source::SherpaArchive,
        size: 122,
        voices: SUPERTONIC,
        langs: &[
            "ar", "bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hi", "hr", "hu", "id", "it", "ja", "ko",
            "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi",
        ],
    },
    Pack {
        id: "kokoro-int8-multi-lang-v1_0",
        engine: Engine::Kokoro,
        source: Source::SherpaArchive,
        size: 126,
        voices: KOKORO,
        langs: &[],
    },
    // The same at full size: twice as fast on processors without int8 instructions (older than about 2019).
    Pack {
        id: "kokoro-multi-lang-v1_0",
        engine: Engine::Kokoro,
        source: Source::SherpaArchive,
        size: 333,
        voices: KOKORO,
        langs: &[],
    },
    piper!("vits-piper-en_US-lessac-medium-int8", 19, "Lessac", "en-US", "en-us"),
    piper!("vits-piper-en_US-ryan-medium-int8", 20, "Ryan", "en-US", "en-us"),
    piper!("vits-piper-en_GB-alba-medium-int8", 20, "Alba", "en-GB", "en-gb"),
    piper!("vits-piper-ru_RU-irina-medium-int8", 20, "Irina", "ru-RU", "ru"),
    piper!("vits-piper-ru_RU-denis-medium-int8", 20, "Denis", "ru-RU", "ru"),
    piper!("vits-piper-ru_RU-dmitri-medium-int8", 20, "Dmitri", "ru-RU", "ru"),
    piper!("vits-piper-ru_RU-ruslan-medium-int8", 20, "Ruslan", "ru-RU", "ru"),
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
    /// Cached Russian stress & ё dictionary for Kokoro-RU (and Piper-RU).
    ru_g2p: RuG2pCache,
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

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("Readahead/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| e.to_string())
}

/// Download a pack and unpack it. Says how far it got with "voice-download" events.
#[tauri::command]
pub async fn voice_download(app: AppHandle, voices: State<'_, Voices>, pack_id: String) -> Result<(), String> {
    let pack = pack(&pack_id)?;
    let root = root(&app)?;
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    voices.cancelled.lock().unwrap().remove(pack.id);

    match pack.source {
        Source::SherpaArchive => {
            // Russian Piper voices read with the stress finder too: fetched first, so the voice is ready once it shows.
            if pack.voices.iter().any(|v| v.espeak == "ru") {
                let need = ru_g2p_missing(&root);
                let total = need.iter().map(|f| f.size).sum::<u64>();
                let (mut received, mut said) = (0u64, Instant::now());
                fetch_ru_g2p(&http_client()?, &app, &voices, pack.id, &root, &need, &mut received, total, &mut said)
                    .await?;
            }
            let archive = root.join(format!("{}.tar.bz2.part", pack.id));
            let result = fetch_archive(&app, &voices, pack, &archive).await;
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
        Source::KokoroRu { model_file, out_name, voices: voice_files } => {
            download_kokoro_ru(&app, &voices, pack, model_file, out_name, voice_files, &root).await
        }
    }
}

async fn stream_file(
    client: &reqwest::Client,
    app: &AppHandle,
    voices: &Voices,
    pack_id: &'static str,
    url: &str,
    to: &Path,
    received: &mut u64,
    total: u64,
    said: &mut Instant,
) -> Result<(), String> {
    let mut response = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    let mut file = std::fs::File::create(to).map_err(|e| e.to_string())?;
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if voices.cancelled.lock().unwrap().remove(pack_id) {
            return Err("cancelled".into());
        }
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        *received += chunk.len() as u64;
        if said.elapsed() > Duration::from_millis(150) {
            *said = Instant::now();
            let _ = app.emit("voice-download", Progress { pack: pack_id, received: *received, total });
        }
    }
    file.flush().map_err(|e| e.to_string())
}

/// A file of the Russian stress finder (`.ru-g2p`): where it comes from and about how big it is.
struct G2pFile {
    name: &'static str,
    url: &'static str,
    size: u64,
}

const fn g2p(name: &'static str, url: &'static str, mb10: u64) -> G2pFile {
    G2pFile { name, url, size: mb10 * 104_858 }
}

/// RUAccent (MIT): a dictionary of 1.5 million word forms, the homographs with their readings, and three small models:
/// which reading of a homograph fits the sentence ("за́мок" or "замо́к"), whether an "е" is an "ё", and where the
/// stress goes in a word the dictionary lacks. Plus espeak's Russian dictionary rebuilt to keep marked stresses.
const G2P_FILES: &[G2pFile] = &[
    g2p("ru_dict", "https://huggingface.co/zaakirio/kokoro-ru/resolve/main/espeak-data/ru_dict", 1),
    g2p("yo_words.json.gz", "https://huggingface.co/ruaccent/accentuator/resolve/main/dictionary/yo_words.json.gz", 6),
    g2p("yo_homographs.json.gz", "https://huggingface.co/ruaccent/accentuator/resolve/main/dictionary/yo_homographs.json.gz", 1),
    g2p("omographs.json.gz", "https://huggingface.co/ruaccent/accentuator/resolve/main/dictionary/omographs.json.gz", 2),
    g2p("accents.json.gz", "https://huggingface.co/ruaccent/accentuator/resolve/main/dictionary/accents.json.gz", 210),
    g2p("omograph_model.onnx", "https://huggingface.co/ruaccent/accentuator/resolve/main/nn/nn_omograph/tiny2/model.onnx", 105),
    g2p("omograph_vocab.txt", "https://huggingface.co/ruaccent/accentuator/resolve/main/nn/nn_omograph/tiny2/vocab.txt", 4),
    g2p("yo_model.onnx", "https://huggingface.co/ruaccent/accentuator/resolve/main/nn/nn_yo_homograph_resolver/model.onnx", 143),
    g2p("yo_vocab.txt", "https://huggingface.co/ruaccent/accentuator/resolve/main/nn/nn_yo_homograph_resolver/vocab.txt", 1),
    g2p("accent_model.onnx", "https://huggingface.co/ruaccent/accentuator/resolve/main/nn/nn_accent/model.onnx", 8),
    g2p("accent_vocab.txt", "https://huggingface.co/ruaccent/accentuator/resolve/main/nn/nn_accent/vocab.txt", 1),
];

/// The stress finder's files not yet downloaded. The dictionary is kept as `accents.bin`, made from `accents.json.gz`.
fn ru_g2p_missing(root: &Path) -> Vec<&'static G2pFile> {
    let dir = root.join(RU_G2P_DIR);
    G2P_FILES
        .iter()
        .filter(|f| {
            let have = if f.name == "accents.json.gz" { dir.join("accents.bin") } else { dir.join(f.name) };
            !have.exists()
        })
        .collect()
}

/// Download the stress finder's missing files into `.ru-g2p`, each under a temporary name until it is complete.
#[allow(clippy::too_many_arguments)]
async fn fetch_ru_g2p(
    client: &reqwest::Client,
    app: &AppHandle,
    voices: &Voices,
    pack_id: &'static str,
    root: &Path,
    need: &[&'static G2pFile],
    received: &mut u64,
    total: u64,
    said: &mut Instant,
) -> Result<(), String> {
    if need.is_empty() {
        return Ok(());
    }
    let dir = root.join(RU_G2P_DIR);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for f in need {
        let part = dir.join(format!("{}.part", f.name));
        if let Err(e) = stream_file(client, app, voices, pack_id, f.url, &part, received, total, said).await {
            let _ = std::fs::remove_file(&part);
            return Err(e);
        }
        if f.name == "accents.json.gz" {
            let d = dir.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let made = ru_g2p::build_accents_bin(&d.join("accents.json.gz.part"), &d.join("accents.bin.part"));
                let _ = std::fs::remove_file(d.join("accents.json.gz.part"));
                made?;
                std::fs::rename(d.join("accents.bin.part"), d.join("accents.bin")).map_err(|e| e.to_string())
            })
            .await
            .map_err(|e| e.to_string())??;
        } else {
            std::fs::rename(&part, dir.join(f.name)).map_err(|e| e.to_string())?;
        }
    }
    // Loaded before with fewer files: load again.
    voices.ru_g2p.invalidate();
    Ok(())
}

async fn download_kokoro_ru(
    app: &AppHandle,
    voices: &Voices,
    pack: &'static Pack,
    model_file: &'static str,
    out_name: &'static str,
    voice_files: &'static [(&'static str, &'static str)],
    root: &Path,
) -> Result<(), String> {
    let client = http_client()?;
    let g2p_need = ru_g2p_missing(root);
    let base_mb: u64 = if out_name == "model.onnx" { 312 } else { 133 };
    let total = base_mb * 1_048_576 + g2p_need.iter().map(|f| f.size).sum::<u64>();
    let mut received = 0u64;
    let mut said = Instant::now();

    let work = root.join(format!(".unpacking-{}", pack.id));
    let _ = std::fs::remove_dir_all(&work);
    std::fs::create_dir_all(&work).map_err(|e| e.to_string())?;

    let result: Result<(), String> = async {
        // 1. What finds the stresses in Russian text, shared by all Russian voices.
        fetch_ru_g2p(&client, app, voices, pack.id, root, &g2p_need, &mut received, total, &mut said).await?;

        // 2. Vocab config -> tokens.txt.
        let config_path = work.join("kokoro-config.json");
        stream_file(
            &client, app, voices, pack.id,
            &format!("{KOKORO_RU_BASE}/kokoro-config.json"),
            &config_path,
            &mut received, total, &mut said,
        ).await?;
        let config_bytes = std::fs::read(&config_path).map_err(|e| e.to_string())?;
        ru_g2p::write_tokens_from_config(&config_bytes, &work.join("tokens.txt"))?;
        let _ = std::fs::remove_file(&config_path);

        // 3. Voice style packs -> concatenated voices.bin.
        let mut voices_bin = std::fs::File::create(work.join("voices.bin")).map_err(|e| e.to_string())?;
        let mut speaker_names = Vec::with_capacity(voice_files.len());
        for &(name, rel_url) in voice_files {
            speaker_names.push(name);
            let tmp = work.join(format!("{name}.bin"));
            stream_file(
                &client, app, voices, pack.id,
                &format!("{KOKORO_RU_BASE}/{rel_url}"),
                &tmp,
                &mut received, total, &mut said,
            ).await?;
            let bytes = std::fs::read(&tmp).map_err(|e| e.to_string())?;
            voices_bin.write_all(&bytes).map_err(|e| e.to_string())?;
            let _ = std::fs::remove_file(&tmp);
        }
        voices_bin.flush().map_err(|e| e.to_string())?;
        drop(voices_bin);

        // 4. ONNX model -> append sherpa-onnx Kokoro metadata_props.
        let model_path = work.join(out_name);
        stream_file(
            &client, app, voices, pack.id,
            &format!("{KOKORO_RU_BASE}/{model_file}"),
            &model_path,
            &mut received, total, &mut said,
        ).await?;
        let n_speakers = speaker_names.len().to_string();
        let names_csv = speaker_names.join(",");
        ru_g2p::append_onnx_metadata(
            &model_path,
            &[
                ("model_type", "kokoro"),
                ("sample_rate", "24000"),
                ("version", "1"),
                ("has_espeak", "1"),
                ("voice", "ru"),
                ("style_dim", "510,1,256"),
                ("n_speakers", &n_speakers),
                ("speaker_names", &names_csv),
            ],
        )?;

        let _ = app.emit("voice-download", Progress { pack: pack.id, received: total, total });
        let target = root.join(pack.id);
        let _ = std::fs::remove_dir_all(&target);
        std::fs::rename(&work, &target).map_err(|e| e.to_string())?;
        std::fs::write(target.join(READY), b"").map_err(|e| e.to_string())
    }.await;

    if let Err(e) = result {
        let _ = std::fs::remove_dir_all(&work);
        return Err(e);
    }
    Ok(())
}

async fn fetch_archive(app: &AppHandle, voices: &Voices, pack: &Pack, to: &Path) -> Result<(), String> {
    let client = http_client()?;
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
    let cleaned = clean_for_tts(text);
    if cleaned.is_empty() {
        return Ok(out);
    }
    let supertonic_text;
    let config = if pack.engine == Engine::Supertonic {
        let lang = resolve_supertonic_lang(lang, &cleaned, pack.langs);
        // Supertonic ends utterances more cleanly when lines/headings have terminal punctuation.
        supertonic_text = if cleaned.chars().last().is_some_and(|c| c.is_alphanumeric()) {
            format!("{cleaned}.")
        } else {
            cleaned.clone()
        };
        GenerationConfig {
            sid,
            speed: speed.clamp(0.3, 4.0),
            num_steps: 6,
            extra: Some([("lang".to_string(), serde_json::json!(lang))].into()),
            ..Default::default()
        }
    } else if matches!(pack.source, Source::KokoroRu { .. }) {
        supertonic_text = String::new();
        let sentences = ru_g2p::phonemize_kokoro_ru(&voices.ru_g2p, &root.join(RU_G2P_DIR), &cleaned)?;
        GenerationConfig {
            sid,
            speed: speed.clamp(0.3, 4.0),
            phoneme_codepoints: Some(sentences),
            ..Default::default()
        }
    } else {
        supertonic_text = String::new();
        // If the Russian RUAccent dictionary is installed, use it to fix Russian stress for Piper too.
        let input = if v.espeak == "ru" {
            ru_g2p::preprocess_piper_ru(&voices.ru_g2p, &root.join(RU_G2P_DIR), &cleaned).unwrap_or(cleaned)
        } else {
            cleaned
        };
        phonemized(v, sid, &input, speed)?
    };
    if config.phoneme_codepoints.as_ref().is_some_and(|s| s.is_empty()) {
        return Ok(out);
    }
    let text = if pack.engine == Engine::Supertonic { supertonic_text.as_str() } else { "" };
    let audio = tts
        .generate_with_config(text, &config, None::<fn(&[f32], f32) -> bool>)
        .ok_or("The voice could not say it")?;
    out.reserve(audio.samples().len() * 4);
    for s in audio.samples() {
        out.extend_from_slice(&s.to_le_bytes());
    }
    Ok(out)
}

fn clean_for_tts(text: &str) -> String {
    text.chars()
        .filter(|&c| !matches!(c, '\u{00AD}' | '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{FEFF}'))
        .collect::<String>()
        .trim()
        .to_string()
}

fn normalize_lang_code(tag: &str) -> &str {
    let base = tag.split(['-', '_']).next().unwrap_or("").trim();
    match base.to_ascii_lowercase().as_str() {
        "rus" => "ru",
        "eng" => "en",
        "fra" | "fre" => "fr",
        "ron" | "rum" => "ro",
        "deu" | "ger" => "de",
        "spa" => "es",
        "ita" => "it",
        "por" => "pt",
        "pol" => "pl",
        "ukr" => "uk",
        "bul" => "bg",
        "ces" | "cze" => "cs",
        "tur" => "tr",
        "ara" => "ar",
        "jpn" => "ja",
        "kor" => "ko",
        "hin" => "hi",
        "nld" | "dut" => "nl",
        "swe" => "sv",
        "fin" => "fi",
        "hun" => "hu",
        "ell" | "gre" => "el",
        "vie" => "vi",
        "ind" => "id",
        _ => base,
    }
}

fn resolve_supertonic_lang(lang: &str, text: &str, supported: &[&'static str]) -> &'static str {
    let code = normalize_lang_code(lang).to_ascii_lowercase();
    if let Some(&hit) = supported.iter().find(|l| **l == code) {
        return hit;
    }
    // Fall back to script detection when book metadata omits language (common in FB2/PDF/TXT).
    let (mut cyrillic, mut uk_chars, mut latin, mut greek, mut arabic, mut hangul, mut kana, mut devanagari) =
        (0u32, 0u32, 0u32, 0u32, 0u32, 0u32, 0u32, 0u32);
    for c in text.chars() {
        match c {
            '\u{0400}'..='\u{04FF}' => {
                cyrillic += 1;
                if matches!(c, 'ї' | 'Ї' | 'є' | 'Є' | 'ґ' | 'Ґ' | 'і' | 'І') {
                    uk_chars += 1;
                }
            }
            'A'..='Z' | 'a'..='z' => latin += 1,
            '\u{0370}'..='\u{03FF}' => greek += 1,
            '\u{0600}'..='\u{06FF}' => arabic += 1,
            '\u{AC00}'..='\u{D7AF}' => hangul += 1,
            '\u{3040}'..='\u{30FF}' => kana += 1,
            '\u{0900}'..='\u{097F}' => devanagari += 1,
            _ => {}
        }
    }
    let guessed = if cyrillic > latin && cyrillic > 0 {
        if uk_chars > 0 { "uk" } else { "ru" }
    } else if greek > 0 && greek >= latin {
        "el"
    } else if arabic > 0 && arabic >= latin {
        "ar"
    } else if hangul > 0 {
        "ko"
    } else if kana > 0 {
        "ja"
    } else if devanagari > 0 {
        "hi"
    } else {
        ""
    };
    supported.iter().find(|l| **l == guessed).copied().unwrap_or("na")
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
        // Two threads: measured on a 4-core laptop, four were slower than two for every voice (and hotter).
        num_threads: std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 2)) as i32,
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

#[cfg(test)]
mod tests {
    use super::*;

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
            if let Err(e) = say(&voices, &root, voice, "Да.", 1.0, "ru") {
                eprintln!("{voice}: {e}");
                continue;
            }
            let load = t.elapsed();
            let (mut made, mut said, mut rate, mut all) = (Duration::ZERO, 0f64, 0u32, Vec::<f32>::new());
            for line in &lines {
                let t = Instant::now();
                let out = say(&voices, &root, voice, line, 1.0, "ru").unwrap();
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
            for part in [&b"RIFF"[..], &(36 + data_len).to_le_bytes(), b"WAVEfmt ", &16u32.to_le_bytes(), &1u16.to_le_bytes(),
                &1u16.to_le_bytes(), &rate.to_le_bytes(), &(rate * 2).to_le_bytes(), &2u16.to_le_bytes(), &16u16.to_le_bytes(),
                b"data", &data_len.to_le_bytes()] {
                wav.extend_from_slice(part);
            }
            for s in all {
                wav.extend_from_slice(&((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
            }
            std::fs::write(out_dir.join(format!("{}.wav", voice.replace('/', "-"))), wav).unwrap();
        }
    }
}
