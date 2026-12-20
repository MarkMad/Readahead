//! 4-Stage `RuAccentDict` engine, cached loader, and `accents.bin` binary dictionary compiler.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};

use flate2::read::GzDecoder;

use super::models::{CharAccentModel, NeuralHomographModel, NeuralYoModel};
use super::numbers::expand_russian_numbers;
use super::sieve::{grammatical_homograph_sieve, grammatical_yo_sieve};
use super::{count_ru_vowels, is_ru_letter, is_ru_vowel, ACUTE};

const ACCENTS_MAGIC: &[u8; 4] = b"RUAC";

pub struct RuAccentDict {
    offsets: Vec<u32>,
    data: Vec<u8>,
    yo_words: HashMap<String, String>,
    yo_homographs: HashMap<String, String>,
    omographs: HashMap<String, Vec<String>>,
    pub(super) omograph_nn: Option<NeuralHomographModel>,
    pub(super) yo_nn: Option<NeuralYoModel>,
    pub(super) accent_nn: Option<CharAccentModel>,
}

#[derive(Default)]
pub struct RuG2pCache {
    dict: Mutex<Option<Arc<RuAccentDict>>>,
}

impl RuG2pCache {
    pub fn invalidate(&self) {
        *self.dict.lock().unwrap() = None;
    }

    pub(super) fn get_or_load(&self, g2p_dir: &Path) -> Result<Arc<RuAccentDict>, String> {
        let mut guard = self.dict.lock().unwrap();
        if let Some(d) = guard.as_ref() {
            Ok(d.clone())
        } else {
            let loaded = Arc::new(RuAccentDict::load(g2p_dir)?);
            *guard = Some(loaded.clone());
            Ok(loaded)
        }
    }
}

fn load_gz_json<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    if !path.exists() {
        return None;
    }
    let f = File::open(path).ok()?;
    serde_json::from_reader(BufReader::new(GzDecoder::new(f))).ok()
}

struct SentToken {
    raw: String,
    lower: String,
    start: usize,
    end: usize,
    is_ru_word: bool,
    all_caps: bool,
}

impl RuAccentDict {
    pub fn load(g2p_dir: &Path) -> Result<Self, String> {
        let bin = std::fs::read(g2p_dir.join("accents.bin")).map_err(|e| format!("Could not read accents.bin: {e}"))?;
        if bin.len() < 8 || &bin[..4] != ACCENTS_MAGIC {
            return Err("Invalid Russian stress dictionary".into());
        }
        let count = u32::from_le_bytes([bin[4], bin[5], bin[6], bin[7]]) as usize;
        let table_end = 8usize.checked_add((count + 1) * 4).ok_or("Corrupt accents.bin")?;
        if bin.len() < table_end {
            return Err("Truncated accents.bin".into());
        }
        let mut offsets = Vec::with_capacity(count + 1);
        for chunk in bin[8..table_end].chunks_exact(4) {
            offsets.push(u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
        }
        let data = bin[table_end..].to_vec();

        let yo_words: HashMap<String, String> = load_gz_json(&g2p_dir.join("yo_words.json.gz")).unwrap_or_default();
        let yo_homographs: HashMap<String, String> =
            load_gz_json(&g2p_dir.join("yo_homographs.json.gz")).unwrap_or_default();
        let mut omographs: HashMap<String, Vec<String>> =
            load_gz_json(&g2p_dir.join("omographs.json.gz")).unwrap_or_default();
        if !omographs.is_empty() {
            omographs
                .entry("коса".into())
                .or_insert_with(|| vec!["к+оса".into(), "кос+а".into()]);
        }

        let omograph_nn = if g2p_dir.join("omograph_model.onnx").exists() && g2p_dir.join("omograph_vocab.txt").exists()
        {
            NeuralHomographModel::load(&g2p_dir.join("omograph_model.onnx"), &g2p_dir.join("omograph_vocab.txt")).ok()
        } else {
            None
        };

        let yo_nn = if g2p_dir.join("yo_model.onnx").exists() && g2p_dir.join("yo_vocab.txt").exists() {
            NeuralYoModel::load(&g2p_dir.join("yo_model.onnx"), &g2p_dir.join("yo_vocab.txt")).ok()
        } else {
            None
        };

        let accent_nn = if g2p_dir.join("accent_model.onnx").exists() && g2p_dir.join("accent_vocab.txt").exists() {
            CharAccentModel::load(&g2p_dir.join("accent_model.onnx"), &g2p_dir.join("accent_vocab.txt")).ok()
        } else {
            None
        };

        Ok(Self {
            offsets,
            data,
            yo_words,
            yo_homographs,
            omographs,
            omograph_nn,
            yo_nn,
            accent_nn,
        })
    }

    fn lookup_stress(&self, lower_word: &str) -> Option<usize> {
        let needle = lower_word.as_bytes();
        let count = self.offsets.len().saturating_sub(1);
        let mut lo = 0usize;
        let mut hi = count;
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            let start = self.offsets[mid] as usize;
            let end = self.offsets[mid + 1] as usize;
            let entry_word = &self.data[start + 1..end];
            match entry_word.cmp(needle) {
                std::cmp::Ordering::Equal => return Some(self.data[start] as usize),
                std::cmp::Ordering::Less => lo = mid + 1,
                std::cmp::Ordering::Greater => hi = mid,
            }
        }
        None
    }

    fn accentuate_non_homograph(&self, lower_word: &str) -> String {
        // Prepositions and particles lean on the next or last word: stressing them makes speech choppy.
        if lower_word.contains(ACUTE) || is_unstressed_clitic(lower_word) {
            return lower_word.to_string();
        }
        let word = self.yo_words.get(lower_word).map(String::as_str).unwrap_or(lower_word);
        if let Some(marked) = mark_yo(word) {
            return marked;
        }
        if let Some(byte_pos) = self.lookup_stress(word) {
            if let Some(marked) = insert_acute_at(word, byte_pos) {
                return marked;
            }
        }
        if word.contains('-') {
            let parts: Vec<String> = word.split('-').map(|p| self.accentuate_simple(p)).collect();
            return parts.join("-");
        }
        self.accentuate_simple(word)
    }

    fn accentuate_simple(&self, word: &str) -> String {
        let word = self.yo_words.get(word).map(String::as_str).unwrap_or(word);
        if let Some(marked) = mark_yo(word) {
            return marked;
        }
        if let Some(byte_pos) = self.lookup_stress(word) {
            if let Some(marked) = insert_acute_at(word, byte_pos) {
                return marked;
            }
        }
        let v_count = count_ru_vowels(word);
        if v_count > 1 {
            // Stage 4: Neural character-level stress predictor for OOV Russian words & surnames.
            if let Some(nn) = &self.accent_nn {
                if let Some(byte_pos) = nn.predict_stress_byte(word) {
                    if let Some(marked) = insert_acute_at(word, byte_pos) {
                        return marked;
                    }
                }
            }
        } else if v_count == 1 && !is_unstressed_clitic(word) {
            if let Some((idx, ch)) = word.char_indices().find(|&(_, c)| is_ru_vowel(c)) {
                let after = idx + ch.len_utf8();
                return format!("{}{ACUTE}{}", &word[..after], &word[after..]);
            }
        }
        word.to_string()
    }

    /// Full 4-Stage contextual Russian accentuation over `raw_text`.
    pub fn accentuate(&self, raw_text: &str) -> String {
        let expanded = expand_russian_numbers(raw_text);
        let text: String = expanded
            .chars()
            .map(|c| match c {
                '[' | '{' => '(',
                ']' | '}' => ')',
                _ => c,
            })
            .collect();

        // Tokenize sentence into words and punctuation while preserving exact byte offsets.
        let mut tokens: Vec<SentToken> = Vec::new();
        let chars: Vec<(usize, char)> = text.char_indices().collect();
        let mut i = 0usize;
        while i < chars.len() {
            let (start, ch) = chars[i];
            if ch.is_whitespace() {
                i += 1;
                continue;
            }
            if is_ru_letter(ch) {
                let mut j = i + 1;
                while j < chars.len() {
                    let c = chars[j].1;
                    if is_ru_letter(c) || c == ACUTE {
                        j += 1;
                    } else if c == '-' && j + 1 < chars.len() && is_ru_letter(chars[j + 1].1) {
                        j += 1;
                    } else {
                        break;
                    }
                }
                let end = if j < chars.len() { chars[j].0 } else { text.len() };
                let raw = text[start..end].to_string();
                let all_caps = raw.chars().filter(|c| c.is_alphabetic()).count() >= 2
                    && raw.chars().all(|c| !c.is_alphabetic() || c.is_uppercase());
                let lower = raw.to_lowercase();
                tokens.push(SentToken { raw, lower, start, end, is_ru_word: true, all_caps });
                i = j;
            } else if ch.is_alphanumeric() {
                let mut j = i + 1;
                while j < chars.len() && chars[j].1.is_alphanumeric() {
                    j += 1;
                }
                let end = if j < chars.len() { chars[j].0 } else { text.len() };
                let raw = text[start..end].to_string();
                let lower = raw.to_lowercase();
                tokens.push(SentToken { raw, lower, start, end, is_ru_word: false, all_caps: false });
                i = j;
            } else {
                let end = start + ch.len_utf8();
                let raw = text[start..end].to_string();
                tokens.push(SentToken {
                    raw: raw.clone(),
                    lower: raw,
                    start,
                    end,
                    is_ru_word: false,
                    all_caps: false,
                });
                i += 1;
            }
        }

        if tokens.is_empty() {
            return text;
        }

        // Working lowercase/case-normalized words per token index.
        let mut current: Vec<String> = tokens.iter().map(|t| t.lower.clone()).collect();
        let ru_word_indices: Vec<usize> = tokens
            .iter()
            .enumerate()
            .filter_map(|(idx, t)| t.is_ru_word.then_some(idx))
            .collect();

        // Helper to find neighboring Russian words (stopping across clause punctuation).
        let neighbor_word = |tok_idx: usize, dir: isize| -> Option<&str> {
            let mut k = tok_idx as isize + dir;
            while k >= 0 && (k as usize) < tokens.len() {
                let t = &tokens[k as usize];
                if t.is_ru_word {
                    return Some(t.lower.as_str());
                }
                if matches!(t.raw.as_str(), "." | "!" | "?" | ";" | ":" | "," | "—" | "–") {
                    return None;
                }
                k += dir;
            }
            None
        };

        // --- Step A: Unambiguous `ё` + Stage 1/2 `е/ё` homograph resolution ---
        let mut unresolved_yo: Vec<usize> = Vec::new();
        for &idx in &ru_word_indices {
            if current[idx].contains(ACUTE) {
                continue;
            }
            if let Some(yo) = self.yo_words.get(&current[idx]) {
                current[idx] = yo.clone();
                continue;
            }
            if self.yo_homographs.contains_key(&current[idx]) {
                let prev = neighbor_word(idx, -1);
                let next = neighbor_word(idx, 1);
                if let Some(sieved) = grammatical_yo_sieve(&current[idx], prev, next) {
                    current[idx] = sieved.to_string();
                } else {
                    unresolved_yo.push(idx);
                }
            }
        }

        if !unresolved_yo.is_empty() {
            if let Some(yo_nn) = &self.yo_nn {
                let lower_sent = text.to_lowercase();
                let spans = yo_nn.predict_yo_spans(&lower_sent);
                for idx in unresolved_yo {
                    let (s, e) = (tokens[idx].start, tokens[idx].end);
                    if spans.iter().any(|&(ys, ye)| ys <= s && e <= ye) {
                        if let Some(yo) = self.yo_homographs.get(&current[idx]) {
                            current[idx] = yo.clone();
                        }
                    }
                }
            }
        }

        // --- Step B: Stage 1 Syntactic Sieve + Stage 2 Neural Contextual Homographs (19,741 words) ---
        for &idx in &ru_word_indices {
            if current[idx].contains(ACUTE) || current[idx].contains('ё') {
                continue;
            }
            let Some(variants) = self.omographs.get(&current[idx]) else { continue };
            let prev = neighbor_word(idx, -1);
            let prev2 = neighbor_word(idx, -2);
            let next = neighbor_word(idx, 1);

            if let Some(chosen) = grammatical_homograph_sieve(&current[idx], prev, prev2, next, variants) {
                current[idx] = plus_to_acute(chosen);
                continue;
            }

            if let Some(nn) = &self.omograph_nn {
                let ctx = build_local_omograph_context(&tokens, &current, idx);
                if let Some(chosen) = nn.choose(&ctx, variants) {
                    current[idx] = plus_to_acute(chosen);
                    continue;
                }
            }

            // Fallback if neural model unavailable: use the last variant (most common verbal/inflected form in RUAccent).
            if let Some(fallback) = variants.last() {
                current[idx] = plus_to_acute(fallback);
            }
        }

        // --- Step C: Stage 3 Binary Dictionary (`accents.bin`) + Stage 4 OOV Character Neural Predictor ---
        for &idx in &ru_word_indices {
            if !current[idx].contains(ACUTE) {
                current[idx] = self.accentuate_non_homograph(&current[idx]);
            }
        }

        // Reconstruct sentence with original whitespace and punctuation.
        let mut out = String::with_capacity(text.len() + ru_word_indices.len() * 2);
        let mut pos = 0usize;
        for (idx, tok) in tokens.iter().enumerate() {
            out.push_str(&text[pos..tok.start]);
            if tok.is_ru_word {
                out.push_str(&with_case_of(&tok.raw, &current[idx]));
            } else {
                out.push_str(&tok.raw);
            }
            pos = tok.end;
        }
        out.push_str(&text[pos..]);
        out
    }
}

/// `word` (lowercase, maybe with ё and stress marks) with the capitals of `raw`, the word as written.
fn with_case_of(raw: &str, word: &str) -> String {
    let mut caps = raw.chars().filter(|&c| c != ACUTE).map(char::is_uppercase);
    word.chars()
        .map(|c| if c == ACUTE { c } else if caps.next().unwrap_or(false) { c.to_uppercase().next().unwrap_or(c) } else { c })
        .collect()
}

/// Build a compact ±14-token window around `target_idx` formatted exactly as RUAccent's `OmographModel` expects.
fn build_local_omograph_context(tokens: &[SentToken], current: &[String], target_idx: usize) -> String {
    let lo = target_idx.saturating_sub(14);
    let hi = (target_idx + 15).min(tokens.len());
    let mut out = String::with_capacity(160);
    for k in lo..hi {
        let tok = &tokens[k];
        let is_attaching_punct = matches!(tok.raw.as_str(), "," | "." | "!" | "?" | ":" | ";" | ")" | "»" | "”");
        if !out.is_empty() && !is_attaching_punct && !out.ends_with('(') && !out.ends_with('«') && !out.ends_with('„')
        {
            out.push(' ');
        }
        if k == target_idx {
            let clean: String = current[k].chars().filter(|&c| c != ACUTE).collect();
            out.push_str("<w>");
            out.push_str(&clean);
            out.push_str("</w>");
        } else if tok.is_ru_word {
            let clean: String = if tok.all_caps {
                current[k].chars().filter(|&c| c != ACUTE).collect()
            } else {
                // Preserve original capitalization of sentence start / proper names for the case-sensitive model,
                // while carrying any restored `ё`.
                apply_yo_to_case(&tok.raw, &current[k])
            };
            out.push_str(&clean);
        } else {
            out.push_str(&tok.raw);
        }
    }
    out
}

fn apply_yo_to_case(orig: &str, lower_with_yo: &str) -> String {
    let orig_chars: Vec<char> = orig.chars().filter(|&c| c != ACUTE).collect();
    let low_chars: Vec<char> = lower_with_yo.chars().filter(|&c| c != ACUTE).collect();
    if orig_chars.len() != low_chars.len() {
        return orig.to_string();
    }
    orig_chars
        .into_iter()
        .zip(low_chars)
        .map(|(o, l)| {
            if l == 'ё' {
                if o.is_uppercase() { 'Ё' } else { 'ё' }
            } else {
                o
            }
        })
        .collect()
}

fn is_unstressed_clitic(word: &str) -> bool {
    matches!(
        word,
        "и" | "а" | "о" | "у" | "я" | "на" | "по" | "не" | "за" | "до" | "от" | "из" | "об" | "во"
            | "со" | "ко" | "но" | "да" | "ни" | "же" | "бы" | "ли" | "то" | "ну" | "под" | "над" | "при"
            | "про" | "без" | "изо" | "ото" | "надо" | "подо" | "обо" | "из-за" | "из-под"
    )
}

fn plus_to_acute(variant: &str) -> String {
    let mut out = String::with_capacity(variant.len() + 2);
    let mut put_after_next = false;
    for c in variant.chars() {
        if c == '+' {
            put_after_next = true;
            continue;
        }
        out.push(c);
        if put_after_next {
            out.push(ACUTE);
            put_after_next = false;
        }
    }
    out
}

fn mark_yo(word: &str) -> Option<String> {
    let idx = word.rfind('ё')?;
    let after = idx + 'ё'.len_utf8();
    let mut out = String::with_capacity(word.len() + ACUTE.len_utf8());
    out.push_str(&word[..after]);
    out.push(ACUTE);
    out.push_str(&word[after..]);
    Some(out)
}

fn insert_acute_at(word: &str, vowel_byte_pos: usize) -> Option<String> {
    let ch = word.get(vowel_byte_pos..)?.chars().next()?;
    if !is_ru_vowel(ch) {
        return None;
    }
    let after = vowel_byte_pos + ch.len_utf8();
    let mut out = String::with_capacity(word.len() + ACUTE.len_utf8());
    out.push_str(&word[..after]);
    out.push(ACUTE);
    out.push_str(&word[after..]);
    Some(out)
}

/// Stream-compile RUAccent's `accents.json.gz` into compact sorted `accents.bin` without holding a huge JSON map in RAM.
pub fn build_accents_bin(gz_path: &Path, out_path: &Path) -> Result<(), String> {
    let file = File::open(gz_path).map_err(|e| format!("Could not open accents.json.gz: {e}"))?;
    let reader = BufReader::with_capacity(256 * 1024, GzDecoder::new(file));
    let mut entries: Vec<(Box<[u8]>, u8)> = Vec::with_capacity(1_500_000);

    for line in reader.lines() {
        let line = line.map_err(|e| e.to_string())?;
        let trimmed = line.trim();
        if !trimmed.starts_with('"') {
            continue;
        }
        let Some((k, v)) = parse_json_kv_line(trimmed) else { continue };
        let Some(plus_pos) = v.find('+') else { continue };
        if plus_pos > u8::MAX as usize {
            continue;
        }
        if v.len() == k.len() + 1 && v[..plus_pos] == k[..plus_pos] && v[plus_pos + 1..] == k[plus_pos..] {
            entries.push((k.as_bytes().to_vec().into_boxed_slice(), plus_pos as u8));
        }
    }

    entries.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    entries.dedup_by(|a, b| a.0 == b.0);

    let total_data: usize = entries.iter().map(|(w, _)| 1 + w.len()).sum();
    let mut offsets = Vec::with_capacity(entries.len() + 1);
    let mut data = Vec::with_capacity(total_data);
    for (word, stress) in entries {
        offsets.push(data.len() as u32);
        data.push(stress);
        data.extend_from_slice(&word);
    }
    offsets.push(data.len() as u32);

    let mut out = std::io::BufWriter::new(File::create(out_path).map_err(|e| e.to_string())?);
    out.write_all(ACCENTS_MAGIC).map_err(|e| e.to_string())?;
    let count = (offsets.len() - 1) as u32;
    out.write_all(&count.to_le_bytes()).map_err(|e| e.to_string())?;
    for off in &offsets {
        out.write_all(&off.to_le_bytes()).map_err(|e| e.to_string())?;
    }
    out.write_all(&data).map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}

fn parse_json_kv_line(line: &str) -> Option<(&str, &str)> {
    let rest = line.strip_prefix('"')?;
    let k_end = rest.find('"')?;
    let key = &rest[..k_end];
    let after_k = &rest[k_end + 1..];
    let v_start = after_k.find('"')? + 1;
    let v_rest = &after_k[v_start..];
    let v_end = v_rest.find('"')?;
    let val = &v_rest[..v_end];
    Some((key, val))
}
