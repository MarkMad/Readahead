//! Russian orthoepic respelling (silent consonants, `-ого/-его` -> `-ово/-ево`, `чн` -> `шн`).

use super::{is_ru_letter, is_ru_vowel, ACUTE};

const OGO_BLACKLIST: &[&str] = &[
    "много", "немного", "намного", "ненамного", "строго", "нестрого", "настрого", "дорого", "недорого",
    "полого", "убого", "лего", "диего", "ого", "огого",
];

const RESPELL_SUBSTR: &[(&str, &str)] = &[
    ("солнц", "сонц"),
    ("чувств", "чуств"),
    ("здравств", "здраств"),
    ("счастлив", "счаслив"),
    ("завистлив", "завислив"),
    ("участлив", "учаслив"),
    ("совестлив", "совеслив"),
];

const RESPELL_WORD: &[(&str, &str)] = &[
    ("дорого", "дорога"),
    ("недорого", "недорога"),
    ("настрого", "настрога"),
    ("конечно", "конешно"),
    ("скучно", "скушно"),
    ("скучный", "скушный"),
    ("нарочно", "нарошно"),
    ("яичница", "яишница"),
    ("скворечник", "скворешник"),
    ("девичник", "девишник"),
    ("двоечник", "двоешник"),
    ("троечник", "троешник"),
    ("прачечная", "прашечная"),
    ("горчичник", "горчишник"),
    ("пустячный", "пустяшный"),
];

fn reapply_acute_by_vowel_ordinal(target: &str, vowel_ordinal: usize) -> String {
    if vowel_ordinal == 0 {
        return target.to_string();
    }
    let mut n = 0usize;
    let mut out = String::with_capacity(target.len() + ACUTE.len_utf8());
    for c in target.chars() {
        out.push(c);
        if is_ru_vowel(c) {
            n += 1;
            if n == vowel_ordinal {
                out.push(ACUTE);
            }
        }
    }
    out
}

fn acute_vowel_ordinal(word: &str) -> usize {
    let Some(idx) = word.find(ACUTE) else { return 0 };
    word[..idx].chars().filter(|&c| is_ru_vowel(c)).count()
}

fn respell_word(word: &str) -> String {
    let bare: String = word.chars().filter(|&c| c != ACUTE).collect();

    if let Some(&(_, target)) = RESPELL_WORD.iter().find(|&&(k, _)| k == bare) {
        return reapply_acute_by_vowel_ordinal(target, acute_vowel_ordinal(word));
    }

    let mut current = word.to_string();
    let mut current_bare = bare;
    if !OGO_BLACKLIST.contains(&current_bare.as_str()) {
        if let Some(replaced) = replace_ogo_ending(&current) {
            current = replaced;
            current_bare = current.chars().filter(|&c| c != ACUTE).collect();
        }
    }

    if RESPELL_SUBSTR.iter().any(|&(old, _)| current_bare.contains(old)) {
        let ord = acute_vowel_ordinal(&current);
        let mut edited = current_bare;
        for &(old, new) in RESPELL_SUBSTR {
            edited = edited.replace(old, new);
        }
        return reapply_acute_by_vowel_ordinal(&edited, ord);
    }

    current
}

fn replace_ogo_ending(word: &str) -> Option<String> {
    let (without_end_acute, has_end_acute) = match word.strip_suffix(ACUTE) {
        Some(w) => (w, true),
        None => (word, false),
    };
    let stem = without_end_acute.strip_suffix("го")?;
    let prev = stem.strip_suffix(ACUTE).unwrap_or(stem);
    let last_ch = prev.chars().last()?;
    if !matches!(last_ch, 'о' | 'е') {
        return None;
    }
    let mut out = String::with_capacity(word.len());
    out.push_str(stem);
    out.push_str("во");
    if has_end_acute {
        out.push(ACUTE);
    }
    Some(out)
}

pub fn respell(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut i = 0;
    while i < chars.len() {
        let (start, ch) = chars[i];
        if is_ru_letter(ch) || ch == ACUTE {
            let mut j = i + 1;
            while j < chars.len() && (is_ru_letter(chars[j].1) || chars[j].1 == ACUTE) {
                j += 1;
            }
            let end = if j < chars.len() { chars[j].0 } else { text.len() };
            out.push_str(&respell_word(&text[start..end]));
            i = j;
        } else {
            out.push(ch);
            i += 1;
        }
    }
    out
}
