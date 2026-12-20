//! IPA normalization for Kokoro-RU (positional akanye) and espeak-ng Russian G2P frontends.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use super::dict::RuG2pCache;
use super::prosody::split_prosodic_clauses;
use super::respell::respell;

static ACUTE_ESPEAK_READY: AtomicBool = AtomicBool::new(false);

fn is_ipa_vowel(c: char) -> bool {
    matches!(c, 'a' | 'ɑ' | 'o' | 'e' | 'i' | 'u' | 'y' | 'ʌ' | 'ə' | 'ɪ' | 'ɐ' | 'ɛ' | 'ɨ')
}

fn is_ipa_reducible(c: char) -> bool {
    matches!(c, 'a' | 'ɑ' | 'o' | 'ʌ' | 'ə')
}

fn reduce_token(tok: &str) -> String {
    let mut chars: Vec<char> = tok.chars().collect();
    let vowels: Vec<usize> = chars.iter().enumerate().filter_map(|(i, &c)| is_ipa_vowel(c).then_some(i)).collect();
    if vowels.is_empty() {
        return tok.to_string();
    }

    let primary = chars.iter().position(|&c| c == 'ˈ');
    let mut stressed_indices: Vec<usize> = Vec::new();
    for (i, &c) in chars.iter().enumerate() {
        if c != 'ˈ' && c != 'ˌ' {
            continue;
        }
        if c == 'ˌ' && primary.is_some_and(|p| i > p) {
            continue;
        }
        if let Some(&nxt) = vowels.iter().find(|&&j| j > i) {
            if !stressed_indices.contains(&nxt) {
                stressed_indices.push(nxt);
            }
        }
    }
    let mut stressed_ordinals: Vec<usize> = stressed_indices
        .iter()
        .filter_map(|idx| vowels.iter().position(|v| v == idx))
        .collect();
    stressed_ordinals.sort_unstable();

    for (ordinal, &i) in vowels.iter().enumerate() {
        if stressed_indices.contains(&i) || !is_ipa_reducible(chars[i]) {
            continue;
        }
        if i > 0 && matches!(chars[i - 1], 'ʲ' | 'j') {
            chars[i] = 'ɪ';
            continue;
        }
        let next_stress = stressed_ordinals.iter().copied().find(|&s| s > ordinal);
        let absolute_initial = i == 0;
        chars[i] = if next_stress == Some(ordinal + 1) || absolute_initial { 'ɐ' } else { 'ə' };
    }

    if let Some(p) = primary {
        let mut filtered = Vec::with_capacity(chars.len());
        for (k, c) in chars.into_iter().enumerate() {
            if !(c == 'ˌ' && k > p) {
                filtered.push(c);
            }
        }
        chars = filtered;
    }

    chars.into_iter().collect()
}

pub fn postprocess_kokoro_ru_ipa(raw_ipa: &str) -> String {
    let normalized = raw_ipa
        .replace("u\"", "u")
        .replace('ɭ', "l")
        .replace('ɵ', "o")
        .replace('ʑ', "ʒ")
        .replace('ʐ', "ʒ")
        .replace("ʧʲ", "ʧ");

    let reduced: String = normalized.split(' ').map(reduce_token).collect::<Vec<_>>().join(" ");

    let chars: Vec<char> = reduced.chars().collect();
    let mut out = String::with_capacity(reduced.len() + 8);
    for (i, &c) in chars.iter().enumerate() {
        out.push(c);
        if c == 'ɕ' && chars.get(i + 1) != Some(&'ː') {
            out.push('ː');
        }
    }
    out
}

/// Ensure piper-phonemize's espeak-ng uses the acute-aware `ru_dict` from `zaakirio/kokoro-ru`.
pub fn ensure_acute_espeak(g2p_dir: &Path) -> Result<(), String> {
    if ACUTE_ESPEAK_READY.load(Ordering::Relaxed) {
        return Ok(());
    }
    let ru_dict = g2p_dir.join("ru_dict");
    if !ru_dict.exists() {
        return Err("Russian espeak dictionary (ru_dict) is missing".into());
    }
    let _ = piper_phonemize::phonemize("a", "en-us");
    let data_dir = std::env::temp_dir().join("piper-phonemize-espeak-ng-data").join("espeak-ng-data");
    if data_dir.is_dir() {
        std::fs::copy(&ru_dict, data_dir.join("ru_dict"))
            .map_err(|e| format!("Could not install acute-aware ru_dict: {e}"))?;
        let _ = piper_phonemize::initialize(&data_dir.to_string_lossy());
        let _ = piper_phonemize::phonemize("a", "en-us");
    }
    ACUTE_ESPEAK_READY.store(true, Ordering::Relaxed);
    Ok(())
}

/// Accentuate + respell Russian text and convert to Kokoro-RU IPA codepoint sequences (split into prosodic clauses).
pub fn phonemize_kokoro_ru(cache: &RuG2pCache, g2p_dir: &Path, text: &str) -> Result<Vec<Vec<i32>>, String> {
    let dict = cache.get_or_load(g2p_dir)?;
    ensure_acute_espeak(g2p_dir)?;
    let mut out = Vec::new();
    for clause in split_prosodic_clauses(text) {
        let marked = respell(&dict.accentuate(&clause));
        let sentences = piper_phonemize::phonemize_to_string(&marked, "ru")
            .ok_or("Could not phonemize Russian text")?;
        for ipa in sentences {
            let cps: Vec<i32> = postprocess_kokoro_ru_ipa(&ipa).chars().map(|c| c as i32).collect();
            if !cps.is_empty() {
                out.push(cps);
            }
        }
    }
    Ok(out)
}

/// Accentuate + respell Russian text for Piper voices too when the RUAccent dictionary is installed.
pub fn preprocess_piper_ru(cache: &RuG2pCache, g2p_dir: &Path, text: &str) -> Option<String> {
    if !g2p_dir.join("accents.bin").exists() {
        return None;
    }
    let dict = cache.get_or_load(g2p_dir).ok()?;
    ensure_acute_espeak(g2p_dir).ok()?;
    Some(respell(&dict.accentuate(text)))
}
