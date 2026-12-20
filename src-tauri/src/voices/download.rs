//! Voice pack and Russian G2P asset downloads, unpacking, and Kokoro-RU ONNX packaging.

use super::catalog::{Pack, Source, BASE, KOKORO_RU_BASE, READY, RU_G2P_DIR};
use super::Voices;
use crate::library::err;
use crate::ru_g2p;
use serde::Serialize;
use std::io::Write;
use std::path::Path;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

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
        .map_err(err)
}

/// Shared state for streaming one or more files belonging to a pack download.
struct DownloadTracker<'a> {
    client: reqwest::Client,
    app: &'a AppHandle,
    voices: &'a Voices,
    pack_id: &'static str,
    received: u64,
    total: u64,
    said: Instant,
}

impl<'a> DownloadTracker<'a> {
    fn new(app: &'a AppHandle, voices: &'a Voices, pack_id: &'static str, total: u64) -> Result<Self, String> {
        Ok(Self {
            client: http_client()?,
            app,
            voices,
            pack_id,
            received: 0,
            total,
            said: Instant::now(),
        })
    }

    async fn stream_file(&mut self, url: &str, to: &Path, use_content_length: bool) -> Result<(), String> {
        let mut response = self
            .client
            .get(url)
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(err)?;
        if use_content_length {
            if let Some(len) = response.content_length() {
                self.total = len;
            }
        }
        let mut file = std::fs::File::create(to).map_err(err)?;
        while let Some(chunk) = response.chunk().await.map_err(err)? {
            if self.voices.cancelled.lock().unwrap().remove(self.pack_id) {
                return Err("cancelled".into());
            }
            file.write_all(&chunk).map_err(err)?;
            self.received += chunk.len() as u64;
            if self.said.elapsed() > Duration::from_millis(150) {
                self.said = Instant::now();
                let _ = self.app.emit(
                    "voice-download",
                    Progress {
                        pack: self.pack_id,
                        received: self.received,
                        total: self.total,
                    },
                );
            }
        }
        file.flush().map_err(err)
    }

    fn emit_done(&self) {
        let _ = self.app.emit(
            "voice-download",
            Progress {
                pack: self.pack_id,
                received: self.total,
                total: self.total,
            },
        );
    }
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

fn ru_g2p_missing(root: &Path) -> Vec<&'static G2pFile> {
    let dir = root.join(RU_G2P_DIR);
    G2P_FILES
        .iter()
        .filter(|f| {
            let have = if f.name == "accents.json.gz" {
                dir.join("accents.bin")
            } else {
                dir.join(f.name)
            };
            !have.exists()
        })
        .collect()
}

async fn fetch_ru_g2p(tracker: &mut DownloadTracker<'_>, root: &Path, need: &[&'static G2pFile]) -> Result<(), String> {
    if need.is_empty() {
        return Ok(());
    }
    let dir = root.join(RU_G2P_DIR);
    std::fs::create_dir_all(&dir).map_err(err)?;
    for f in need {
        let part = dir.join(format!("{}.part", f.name));
        if let Err(e) = tracker.stream_file(f.url, &part, false).await {
            let _ = std::fs::remove_file(&part);
            return Err(e);
        }
        if f.name == "accents.json.gz" {
            let d = dir.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let made = ru_g2p::build_accents_bin(&d.join("accents.json.gz.part"), &d.join("accents.bin.part"));
                let _ = std::fs::remove_file(d.join("accents.json.gz.part"));
                made?;
                std::fs::rename(d.join("accents.bin.part"), d.join("accents.bin")).map_err(err)
            })
            .await
            .map_err(err)??;
        } else {
            std::fs::rename(&part, dir.join(f.name)).map_err(err)?;
        }
    }
    tracker.voices.ru_g2p.invalidate();
    Ok(())
}

pub(super) async fn download_pack(app: &AppHandle, voices: &Voices, pack: &'static Pack, root: &Path) -> Result<(), String> {
    std::fs::create_dir_all(root).map_err(err)?;
    voices.cancelled.lock().unwrap().remove(pack.id);

    match pack.source {
        Source::SherpaArchive => {
            if pack.voices.iter().any(|v| v.espeak == "ru") {
                let need = ru_g2p_missing(root);
                let total = need.iter().map(|f| f.size).sum::<u64>();
                let mut tracker = DownloadTracker::new(app, voices, pack.id, total)?;
                fetch_ru_g2p(&mut tracker, root, &need).await?;
            }
            let archive = root.join(format!("{}.tar.bz2.part", pack.id));
            let mut tracker = DownloadTracker::new(app, voices, pack.id, pack.size as u64 * 1_048_576)?;
            let url = format!("{BASE}/{}.tar.bz2", pack.id);
            if let Err(e) = tracker.stream_file(&url, &archive, true).await {
                let _ = std::fs::remove_file(&archive);
                return Err(e);
            }
            tracker.emit_done();
            let unpack_to = root.to_path_buf();
            let id = pack.id;
            tauri::async_runtime::spawn_blocking(move || unpack(&archive, &unpack_to, id))
                .await
                .map_err(err)?
        }
        Source::KokoroRu { model_file, out_name, voices: voice_files } => {
            download_kokoro_ru(app, voices, pack, model_file, out_name, voice_files, root).await
        }
    }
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
    let g2p_need = ru_g2p_missing(root);
    let base_mb: u64 = if out_name == "model.onnx" { 312 } else { 133 };
    let total = base_mb * 1_048_576 + g2p_need.iter().map(|f| f.size).sum::<u64>();
    let mut tracker = DownloadTracker::new(app, voices, pack.id, total)?;

    let work = root.join(format!(".unpacking-{}", pack.id));
    let _ = std::fs::remove_dir_all(&work);
    std::fs::create_dir_all(&work).map_err(err)?;

    let result: Result<(), String> = async {
        fetch_ru_g2p(&mut tracker, root, &g2p_need).await?;

        let config_path = work.join("kokoro-config.json");
        tracker
            .stream_file(&format!("{KOKORO_RU_BASE}/kokoro-config.json"), &config_path, false)
            .await?;
        let config_bytes = std::fs::read(&config_path).map_err(err)?;
        write_tokens_from_config(&config_bytes, &work.join("tokens.txt"))?;
        let _ = std::fs::remove_file(&config_path);

        let mut voices_bin = std::fs::File::create(work.join("voices.bin")).map_err(err)?;
        let mut speaker_names = Vec::with_capacity(voice_files.len());
        for &(name, rel_url) in voice_files {
            speaker_names.push(name);
            let tmp = work.join(format!("{name}.bin"));
            tracker.stream_file(&format!("{KOKORO_RU_BASE}/{rel_url}"), &tmp, false).await?;
            let bytes = std::fs::read(&tmp).map_err(err)?;
            voices_bin.write_all(&bytes).map_err(err)?;
            let _ = std::fs::remove_file(&tmp);
        }
        voices_bin.flush().map_err(err)?;
        drop(voices_bin);

        let model_path = work.join(out_name);
        tracker
            .stream_file(&format!("{KOKORO_RU_BASE}/{model_file}"), &model_path, false)
            .await?;
        let n_speakers = speaker_names.len().to_string();
        let names_csv = speaker_names.join(",");
        append_onnx_metadata(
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

        tracker.emit_done();
        let target = root.join(pack.id);
        let _ = std::fs::remove_dir_all(&target);
        std::fs::rename(&work, &target).map_err(err)?;
        std::fs::write(target.join(READY), b"").map_err(err)
    }
    .await;

    if let Err(e) = result {
        let _ = std::fs::remove_dir_all(&work);
        return Err(e);
    }
    Ok(())
}

/// Unpack next to the finished folder, then put it in place, so a pack is there whole or not at all.
fn unpack(archive: &Path, root: &Path, id: &str) -> Result<(), String> {
    let work = root.join(format!(".unpacking-{id}"));
    let _ = std::fs::remove_dir_all(&work);
    let file = std::fs::File::open(archive).map_err(err)?;
    let result = tar::Archive::new(bzip2::read::BzDecoder::new(std::io::BufReader::new(file)))
        .unpack(&work)
        .map_err(|e| format!("Could not unpack the voice: {e}"));
    let _ = std::fs::remove_file(archive);
    result?;
    let target = root.join(id);
    let _ = std::fs::remove_dir_all(&target);
    std::fs::rename(work.join(id), &target).map_err(err)?;
    let _ = std::fs::remove_dir_all(&work);
    // Not needed: the phonemes come from piper-phonemize's own copy.
    let _ = std::fs::remove_dir_all(target.join("espeak-ng-data"));
    std::fs::write(target.join(READY), b"").map_err(err)
}

// --- Minimal protobuf writer for ONNX ModelProto.metadata_props (field 14) ---

fn push_varint(buf: &mut Vec<u8>, mut val: u64) {
    loop {
        let byte = (val & 0x7F) as u8;
        val >>= 7;
        if val == 0 {
            buf.push(byte);
            break;
        }
        buf.push(byte | 0x80);
    }
}

fn push_string_field(buf: &mut Vec<u8>, field_num: u32, value: &str) {
    push_varint(buf, ((field_num << 3) | 2) as u64);
    push_varint(buf, value.len() as u64);
    buf.extend_from_slice(value.as_bytes());
}

fn append_onnx_metadata(path: &Path, props: &[(&str, &str)]) -> Result<(), String> {
    let mut encoded = Vec::new();
    for &(k, v) in props {
        let mut entry = Vec::new();
        push_string_field(&mut entry, 1, k);
        push_string_field(&mut entry, 2, v);
        push_varint(&mut encoded, (14 << 3) | 2);
        push_varint(&mut encoded, entry.len() as u64);
        encoded.extend_from_slice(&entry);
    }
    let mut file = std::fs::OpenOptions::new().append(true).open(path).map_err(err)?;
    file.write_all(&encoded).map_err(err)?;
    file.flush().map_err(err)
}

fn write_tokens_from_config(config_json: &[u8], out_path: &Path) -> Result<(), String> {
    let root: serde_json::Value = serde_json::from_slice(config_json).map_err(err)?;
    let vocab = root
        .get("vocab")
        .or(Some(&root))
        .and_then(|v| v.as_object())
        .ok_or("vocab JSON is missing object")?;
    let mut pairs: Vec<(&str, i64)> = vocab
        .iter()
        .filter_map(|(sym, id)| id.as_i64().map(|n| (sym.as_str(), n)))
        .collect();
    pairs.sort_by_key(|&(_, id)| id);
    let mut out = String::new();
    for (sym, id) in pairs {
        out.push_str(sym);
        out.push(' ');
        out.push_str(&id.to_string());
        out.push('\n');
    }
    std::fs::write(out_path, out).map_err(err)
}
