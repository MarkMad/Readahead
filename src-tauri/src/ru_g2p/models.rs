//! ONNX neural models for Russian stress prediction, homograph disambiguation, and `е/ё` restoration.

use std::collections::HashMap;
use std::path::Path;

use crate::ort_lite::{OrtSession, TensorInput, TensorOutput};

use super::is_ru_vowel;
use super::tokenizer::WordPieceTokenizer;

fn run_bert_f32(
    session: &OrtSession,
    ids: &[i64],
    mask: &[i64],
    types: &[i64],
    shape: &[i64; 2],
) -> Result<TensorOutput<f32>, String> {
    let mut inputs = vec![
        ("input_ids", TensorInput::I64 { data: ids, shape }),
        ("attention_mask", TensorInput::I64 { data: mask, shape }),
    ];
    if session.has_input("token_type_ids") {
        inputs.push(("token_type_ids", TensorInput::I64 { data: types, shape }));
    }
    session.run_f32(&inputs)
}

pub(super) struct CharAccentModel {
    session: OrtSession,
    vocab: HashMap<char, i64>,
    unk_id: i64,
    bos_id: i64,
    eos_id: i64,
}

impl CharAccentModel {
    pub(super) fn load(model_path: &Path, vocab_path: &Path) -> Result<Self, String> {
        let session = OrtSession::load(model_path, 1)?;
        let text = std::fs::read_to_string(vocab_path).map_err(|e| e.to_string())?;
        let mut vocab = HashMap::new();
        let (mut unk_id, mut bos_id, mut eos_id) = (1i64, 2i64, 3i64);
        for (idx, raw) in text.lines().enumerate() {
            let tok = raw.trim_end_matches('\r');
            match tok {
                "[unk]" => unk_id = idx as i64,
                "[bos]" => bos_id = idx as i64,
                "[eos]" => eos_id = idx as i64,
                "[pad]" => {}
                _ => {
                    if let Some(ch) = tok.chars().next() {
                        if tok.chars().count() == 1 {
                            vocab.insert(ch, idx as i64);
                        }
                    }
                }
            }
        }
        Ok(Self { session, vocab, unk_id, bos_id, eos_id })
    }

    /// Predict the stressed character byte offset in a lowercase Russian OOV word.
    pub(super) fn predict_stress_byte(&self, lower_word: &str) -> Option<usize> {
        let chars: Vec<(usize, char)> = lower_word.char_indices().collect();
        if chars.len() < 2 || chars.len() > 56 {
            return None;
        }
        let seq_len = chars.len() + 2;
        let mut ids = Vec::with_capacity(seq_len);
        ids.push(self.bos_id);
        for &(_, c) in &chars {
            ids.push(self.vocab.get(&c).copied().unwrap_or(self.unk_id));
        }
        ids.push(self.eos_id);
        let mask = vec![1i64; seq_len];
        let types = vec![0i64; seq_len];
        let shape = [1i64, seq_len as i64];

        let out = run_bert_f32(&self.session, &ids, &mask, &types, &shape).ok()?;
        // Output shape: [1, seq_len, 3] -> labels: 0=NO, 1=STRESS_PRIMARY, 2=STRESS_SECONDARY.
        if out.data.len() < seq_len * 3 {
            return None;
        }
        let mut best: Option<(f32, usize)> = None;
        for (char_idx, &(byte_pos, ch)) in chars.iter().enumerate() {
            if !is_ru_vowel(ch) {
                continue;
            }
            let base = (char_idx + 1) * 3; // +1 skips [bos]
            let (l0, l1, l2) = (out.data[base], out.data[base + 1], out.data[base + 2]);
            let m = l0.max(l1).max(l2);
            let p1 = (l1 - m).exp() / ((l0 - m).exp() + (l1 - m).exp() + (l2 - m).exp());
            if best.is_none_or(|(bp, _)| p1 > bp) {
                best = Some((p1, byte_pos));
            }
        }
        best.filter(|&(p, _)| p >= 0.25).map(|(_, byte_pos)| byte_pos)
    }
}

pub(super) struct NeuralHomographModel {
    session: OrtSession,
    tokenizer: WordPieceTokenizer,
}

impl NeuralHomographModel {
    pub(super) fn load(model_path: &Path, vocab_path: &Path) -> Result<Self, String> {
        let session = OrtSession::load(model_path, 2)?;
        let tokenizer = WordPieceTokenizer::load(vocab_path, true)?;
        Ok(Self { session, tokenizer })
    }

    /// Score `(context_with_<w>word</w>, variants)` and return the winning variant string (e.g. `"выход+ила"`).
    pub(super) fn choose<'a>(&self, context: &str, variants: &'a [String]) -> Option<&'a str> {
        if variants.is_empty() {
            return None;
        }
        if variants.len() == 1 {
            return Some(variants[0].as_str());
        }
        let encoded: Vec<(Vec<i64>, Vec<i64>)> = variants
            .iter()
            .map(|v| self.tokenizer.encode_pair(context, v))
            .collect();
        let batch = encoded.len();
        let max_len = encoded.iter().map(|(ids, _)| ids.len()).max().unwrap_or(1);

        let mut flat_ids = vec![0i64; batch * max_len];
        let mut flat_mask = vec![0i64; batch * max_len];
        let mut flat_types = vec![0i64; batch * max_len];
        for (b, (ids, types)) in encoded.iter().enumerate() {
            let row = b * max_len;
            flat_ids[row..row + ids.len()].copy_from_slice(ids);
            flat_types[row..row + types.len()].copy_from_slice(types);
            for m in &mut flat_mask[row..row + ids.len()] {
                *m = 1;
            }
        }
        let shape = [batch as i64, max_len as i64];
        let out = run_bert_f32(&self.session, &flat_ids, &flat_mask, &flat_types, &shape).ok()?;
        if out.data.len() < batch * 2 {
            return None;
        }
        let mut best_idx = 0usize;
        let mut best_prob = f32::NEG_INFINITY;
        for b in 0..batch {
            let l0 = out.data[b * 2];
            let l1 = out.data[b * 2 + 1];
            let m = l0.max(l1);
            let p1 = (l1 - m).exp() / ((l0 - m).exp() + (l1 - m).exp());
            if p1 > best_prob {
                best_prob = p1;
                best_idx = b;
            }
        }
        Some(variants[best_idx].as_str())
    }
}

pub(super) struct NeuralYoModel {
    session: OrtSession,
    tokenizer: WordPieceTokenizer,
}

impl NeuralYoModel {
    pub(super) fn load(model_path: &Path, vocab_path: &Path) -> Result<Self, String> {
        let session = OrtSession::load(model_path, 1)?;
        let tokenizer = WordPieceTokenizer::load(vocab_path, false)?;
        Ok(Self { session, tokenizer })
    }

    /// Return byte spans `(start, end)` in `lower_sentence` that the model predicts should use `ё` (label 2 = YO).
    pub(super) fn predict_yo_spans(&self, lower_sentence: &str) -> Vec<(usize, usize)> {
        let subs = self.tokenizer.encode_with_offsets(lower_sentence);
        if subs.is_empty() {
            return Vec::new();
        }
        let seq_len = subs.len() + 2;
        let mut ids = Vec::with_capacity(seq_len);
        ids.push(self.tokenizer.cls_id);
        for s in &subs {
            ids.push(s.id);
        }
        ids.push(self.tokenizer.sep_id);
        let mask = vec![1i64; seq_len];
        let types = vec![0i64; seq_len];
        let shape = [1i64, seq_len as i64];

        let Ok(out) = run_bert_f32(&self.session, &ids, &mask, &types, &shape) else { return Vec::new() };
        if out.data.len() < seq_len * 3 {
            return Vec::new();
        }

        // Group subwords back into whole words and average their 3-class probabilities (0=NO_YO, 1=PUNCT, 2=YO).
        let mut yo_spans = Vec::new();
        let mut i = 0usize;
        while i < subs.len() {
            let mut j = i + 1;
            while j < subs.len() && subs[j].is_subword {
                j += 1;
            }
            let (mut s0, mut s1, mut s2) = (0.0f32, 0.0f32, 0.0f32);
            for k in i..j {
                let base = (k + 1) * 3;
                let (l0, l1, l2) = (out.data[base], out.data[base + 1], out.data[base + 2]);
                let m = l0.max(l1).max(l2);
                let d = (l0 - m).exp() + (l1 - m).exp() + (l2 - m).exp();
                s0 += (l0 - m).exp() / d;
                s1 += (l1 - m).exp() / d;
                s2 += (l2 - m).exp() / d;
            }
            if s2 > s0 && s2 > s1 {
                yo_spans.push((subs[i].char_start, subs[j - 1].char_end));
            }
            i = j;
        }
        yo_spans
    }
}
