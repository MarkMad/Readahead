//! Pure-Rust HuggingFace-compatible WordPiece tokenizer for Russian G2P ONNX models.

use std::collections::HashMap;
use std::path::Path;

fn is_bert_punct(c: char) -> bool {
    let cp = c as u32;
    if matches!(cp, 33..=47 | 58..=64 | 91..=96 | 123..=126) {
        return true;
    }
    matches!(
        c,
        '«' | '»' | '„' | '“' | '”' | '‘' | '’' | '—' | '–' | '…' | '№' | '•' | '·'
    )
}

pub(super) struct WordPieceTokenizer {
    vocab: HashMap<String, i64>,
    unk_id: i64,
    pub(super) cls_id: i64,
    pub(super) sep_id: i64,
    w_open_id: Option<i64>,
    w_close_id: Option<i64>,
}

pub(super) struct SubToken {
    pub(super) id: i64,
    pub(super) char_start: usize,
    pub(super) char_end: usize,
    pub(super) is_subword: bool,
}

impl WordPieceTokenizer {
    pub(super) fn load(vocab_path: &Path, with_w_tags: bool) -> Result<Self, String> {
        let text = std::fs::read_to_string(vocab_path).map_err(|e| format!("Could not read vocab: {e}"))?;
        let mut vocab = HashMap::new();
        for (idx, line) in text.lines().enumerate() {
            vocab.insert(line.trim_end_matches('\r').to_string(), idx as i64);
        }
        let unk_id = vocab.get("[UNK]").copied().unwrap_or(1);
        let cls_id = vocab.get("[CLS]").copied().unwrap_or(2);
        let sep_id = vocab.get("[SEP]").copied().unwrap_or(3);
        let next_id = vocab.len() as i64;
        let (w_open_id, w_close_id) = if with_w_tags {
            // In RUAccent's tiny2 / tiny2.1 added_tokens.json: "<w>": 30522, "</w>": 30523.
            (
                Some(vocab.get("<w>").copied().unwrap_or(next_id)),
                Some(vocab.get("</w>").copied().unwrap_or(next_id + 1)),
            )
        } else {
            (None, None)
        };
        Ok(Self { vocab, unk_id, cls_id, sep_id, w_open_id, w_close_id })
    }

    fn encode_segment(&self, text: &str) -> Vec<i64> {
        let mut ids = Vec::with_capacity(text.len() / 3 + 4);
        let mut rest = text;
        while !rest.is_empty() {
            if let Some(open_id) = self.w_open_id {
                if let Some(after) = rest.strip_prefix("<w>") {
                    ids.push(open_id);
                    rest = after;
                    continue;
                }
            }
            if let Some(close_id) = self.w_close_id {
                if let Some(after) = rest.strip_prefix("</w>") {
                    ids.push(close_id);
                    rest = after;
                    continue;
                }
            }
            let ch = rest.chars().next().unwrap();
            let clen = ch.len_utf8();
            if ch.is_whitespace() {
                rest = &rest[clen..];
                continue;
            }
            if is_bert_punct(ch) {
                let s = &rest[..clen];
                ids.push(self.vocab.get(s).copied().unwrap_or(self.unk_id));
                rest = &rest[clen..];
                continue;
            }
            // Collect contiguous non-whitespace, non-punct run (stopping before <w> / </w>).
            let mut end = clen;
            while end < rest.len() {
                if self.w_open_id.is_some() && (rest[end..].starts_with("<w>") || rest[end..].starts_with("</w>")) {
                    break;
                }
                let c = rest[end..].chars().next().unwrap();
                if c.is_whitespace() || is_bert_punct(c) {
                    break;
                }
                end += c.len_utf8();
            }
            self.wordpiece(&rest[..end], &mut ids);
            rest = &rest[end..];
        }
        ids
    }

    fn wordpiece(&self, word: &str, out: &mut Vec<i64>) {
        if let Some(&id) = self.vocab.get(word) {
            out.push(id);
            return;
        }
        let chars: Vec<(usize, char)> = word.char_indices().collect();
        if chars.len() > 100 {
            out.push(self.unk_id);
            return;
        }
        let start_out = out.len();
        let mut start = 0usize;
        while start < chars.len() {
            let mut end = chars.len();
            let mut matched = None;
            let byte_start = chars[start].0;
            while start < end {
                let byte_end = if end < chars.len() { chars[end].0 } else { word.len() };
                let slice = &word[byte_start..byte_end];
                let probe = if start == 0 {
                    self.vocab.get(slice).copied()
                } else {
                    let mut sub = String::with_capacity(2 + slice.len());
                    sub.push_str("##");
                    sub.push_str(slice);
                    self.vocab.get(&sub).copied()
                };
                if let Some(id) = probe {
                    matched = Some(id);
                    break;
                }
                end -= 1;
            }
            if let Some(id) = matched {
                out.push(id);
                start = end;
            } else {
                out.truncate(start_out);
                out.push(self.unk_id);
                return;
            }
        }
    }

    /// Encode `(context, hypothesis)` into `([CLS] ctx [SEP] hyp [SEP], token_type_ids)`.
    pub(super) fn encode_pair(&self, context: &str, hypothesis: &str) -> (Vec<i64>, Vec<i64>) {
        let mut a = self.encode_segment(context);
        let b = self.encode_segment(hypothesis);
        let max_a = 509usize.saturating_sub(b.len());
        if a.len() > max_a {
            a.truncate(max_a);
        }
        let total = 1 + a.len() + 1 + b.len() + 1;
        let mut ids = Vec::with_capacity(total);
        let mut types = Vec::with_capacity(total);
        ids.push(self.cls_id);
        types.push(0);
        for id in a {
            ids.push(id);
            types.push(0);
        }
        ids.push(self.sep_id);
        types.push(0);
        for id in b {
            ids.push(id);
            types.push(1);
        }
        ids.push(self.sep_id);
        types.push(1);
        (ids, types)
    }

    /// Encode single text with byte-offset tracking for token-classification (`yo_homograph_resolver`).
    pub(super) fn encode_with_offsets(&self, text: &str) -> Vec<SubToken> {
        let mut subs = Vec::new();
        let mut pos = 0usize;
        while pos < text.len() {
            let ch = text[pos..].chars().next().unwrap();
            let clen = ch.len_utf8();
            if ch.is_whitespace() {
                pos += clen;
                continue;
            }
            if is_bert_punct(ch) {
                let s = &text[pos..pos + clen];
                let id = self.vocab.get(s).copied().unwrap_or(self.unk_id);
                subs.push(SubToken { id, char_start: pos, char_end: pos + clen, is_subword: false });
                pos += clen;
                continue;
            }
            let mut end = pos + clen;
            while end < text.len() {
                let c = text[end..].chars().next().unwrap();
                if c.is_whitespace() || is_bert_punct(c) {
                    break;
                }
                end += c.len_utf8();
            }
            let word = &text[pos..end];
            if let Some(&id) = self.vocab.get(word) {
                subs.push(SubToken { id, char_start: pos, char_end: end, is_subword: false });
            } else {
                let chars: Vec<(usize, char)> = word.char_indices().collect();
                let mut s_idx = 0usize;
                let base_len = subs.len();
                while s_idx < chars.len() {
                    let mut e_idx = chars.len();
                    let mut hit = None;
                    let b_start = chars[s_idx].0;
                    while s_idx < e_idx {
                        let b_end = if e_idx < chars.len() { chars[e_idx].0 } else { word.len() };
                        let slice = &word[b_start..b_end];
                        let id_opt = if s_idx == 0 {
                            self.vocab.get(slice).copied()
                        } else {
                            self.vocab.get(&format!("##{slice}")).copied()
                        };
                        if let Some(id) = id_opt {
                            hit = Some((id, b_end));
                            break;
                        }
                        e_idx -= 1;
                    }
                    if let Some((id, b_end)) = hit {
                        subs.push(SubToken {
                            id,
                            char_start: pos + b_start,
                            char_end: pos + b_end,
                            is_subword: s_idx > 0,
                        });
                        s_idx = e_idx;
                    } else {
                        subs.truncate(base_len);
                        subs.push(SubToken { id: self.unk_id, char_start: pos, char_end: end, is_subword: false });
                        break;
                    }
                }
            }
            pos = end;
        }
        subs.truncate(510);
        subs
    }
}
