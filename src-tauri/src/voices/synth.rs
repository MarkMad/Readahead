//! Speech synthesis with sherpa-onnx (Supertonic, Kokoro, Piper).

use super::catalog::{pack, Engine, Pack, Source, READY, RU_G2P_DIR, V};
use super::Voices;
use crate::library::err;
use crate::ru_g2p;
use sherpa_onnx::{
    GenerationConfig, OfflineTts, OfflineTtsConfig, OfflineTtsKokoroModelConfig, OfflineTtsModelConfig,
    OfflineTtsSupertonicModelConfig, OfflineTtsVitsModelConfig,
};
use std::path::Path;
use std::sync::Arc;

pub(super) fn say(voices: &Voices, root: &Path, voice: &str, text: &str, speed: f32, lang: &str) -> Result<Vec<u8>, String> {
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
                .map_err(err)?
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
