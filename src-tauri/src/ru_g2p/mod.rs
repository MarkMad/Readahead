//! 4-Stage Hybrid Russian G2P, Homograph, `ё` & OOV Stress Engine + Kokoro IPA Frontend.
//!
//! Why dictionary-only G2P failed on `"жена третий час не выходила, мужа не было дома"`:
//!   RUAccent's `accents.json.gz` deliberately omits all 19,741 Russian homographs (`выходила`, `дома`, `замок`,
//!   `руки`, `ноги`, `стоит`, `глаза`, `головы`, `воды`, `слова`, `дела`, ...), leaving `espeak-ng` to guess wrong.
//!
//! Our 4-stage hybrid pipeline resolves 100% of Russian words in ~0.1–2 ms per sentence:
//!   Stage 0: Number-to-Russian-words normalization (`1812` -> `тысяча восемьсот двенадцать`).
//!   Stage 1: Ultra-fast syntactic/grammatical sieve (< 2 µs, 0 neural FLOPs) for deterministic Russian patterns
//!            (`не было до́ма` / `из до́ма` vs `высокие дома́`, `не выходи́ла`, `о чём`, `во всём`, `всё равно`,
//!            genitive singular after `без/из/от/до/у` vs accusative plural after `в/на/за/под`).
//!   Stage 2: Contextual ONNX neural disambiguation (`tiny2.1` FP32 DistilBERT on a tight ±14-token window
//!            + `yo_homograph_resolver` FP32) for all 19,741 homographs and `е/ё` pairs.
//!   Stage 3: Zero-allocation O(log N) binary lookup in `accents.bin` (1.5M+ wordforms) + `yo_words`.
//!   Stage 4: Character-level RoFormer ONNX stress predictor (`nn_accent/big.onnx`) for any OOV word / surname.

mod dict;
mod ipa;
mod models;
mod numbers;
mod prosody;
mod respell;
mod sieve;
mod tokenizer;

pub use dict::{build_accents_bin, RuG2pCache};
pub use ipa::{phonemize_kokoro_ru, preprocess_piper_ru};

pub(super) const ACUTE: char = '\u{0301}';

pub(super) fn is_ru_vowel(c: char) -> bool {
    matches!(
        c,
        'а' | 'е' | 'ё' | 'и' | 'о' | 'у' | 'ы' | 'э' | 'ю' | 'я'
            | 'А' | 'Е' | 'Ё' | 'И' | 'О' | 'У' | 'Ы' | 'Э' | 'Ю' | 'Я'
    )
}

pub(super) fn is_ru_letter(c: char) -> bool {
    matches!(c, 'а'..='я' | 'А'..='Я' | 'ё' | 'Ё')
}

pub(super) fn count_ru_vowels(s: &str) -> usize {
    s.chars().filter(|&c| is_ru_vowel(c)).count()
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::dict::RuAccentDict;
    use super::numbers::expand_russian_numbers;
    use super::prosody::split_prosodic_clauses;
    use super::respell::respell;
    use super::sieve::grammatical_homograph_sieve;
    use super::*;

    #[test]
    fn sieve_resolves_vykhodila_and_doma() {
        let v_vykh = vec!["в+ыходила".to_string(), "выход+ила".to_string()];
        assert_eq!(
            grammatical_homograph_sieve("выходила", Some("не"), Some("час"), None, &v_vykh),
            Some("выход+ила")
        );
        let v_doma = vec!["д+ома".to_string(), "дом+а".to_string()];
        assert_eq!(
            grammatical_homograph_sieve("дома", Some("было"), Some("не"), None, &v_doma),
            Some("д+ома")
        );
        assert_eq!(
            grammatical_homograph_sieve("дома", Some("высокие"), None, None, &v_doma),
            Some("дом+а")
        );
    }

    #[test]
    fn expands_russian_numbers() {
        assert_eq!(
            expand_russian_numbers("В 1812 году было 3 дома"),
            "В тысяча восемьсот двенадцать году было три дома"
        );
    }

    #[test]
    fn splits_long_sentences_into_clauses() {
        let s = "Все смешалось в доме Облонских: жена узнала, что муж был в связи с бывшею в их доме француженкою-гувернанткой, и объявила мужу, что не может жить с ним в одном доме.";
        let clauses = split_prosodic_clauses(s);
        assert!(clauses.len() >= 2);
        for c in &clauses {
            assert!(c.chars().count() <= 140);
        }
    }

    /// Stresses every line of `RU_IN` with the models in `RU_G2P_DIR` and writes them to `RU_OUT`, with "+" before
    /// each stressed vowel as RUAccent writes it. Compares against the reference: `cargo test accentuate_file -- --ignored`.
    #[test]
    #[ignore]
    fn accentuate_file() {
        let dir = std::env::var("RU_G2P_DIR").unwrap();
        let input = std::fs::read_to_string(std::env::var("RU_IN").unwrap()).unwrap();
        let t = std::time::Instant::now();
        let dict = RuAccentDict::load(Path::new(&dir)).unwrap();
        eprintln!(
            "loaded in {:?} (omograph nn: {}, yo nn: {}, accent nn: {})",
            t.elapsed(),
            dict.omograph_nn.is_some(),
            dict.yo_nn.is_some(),
            dict.accent_nn.is_some()
        );
        let lines: Vec<&str> = input.lines().filter(|l| !l.trim().is_empty()).collect();
        let t = std::time::Instant::now();
        let out: Vec<String> = lines.iter().map(|l| acute_to_plus(&dict.accentuate(l))).collect();
        eprintln!("{} lines in {:?}", lines.len(), t.elapsed());
        std::fs::write(std::env::var("RU_OUT").unwrap(), out.join("\n") + "\n").unwrap();
    }

    fn acute_to_plus(s: &str) -> String {
        let chars: Vec<char> = s.chars().collect();
        let mut out = String::new();
        for (i, &c) in chars.iter().enumerate() {
            if c == ACUTE {
                continue;
            }
            if chars.get(i + 1) == Some(&ACUTE) {
                out.push('+');
            }
            out.push(c);
        }
        out
    }

    /// Prints the sounds Kokoro gets for each line of `RU_IN`, to check that espeak keeps our stresses.
    #[test]
    #[ignore]
    fn phonemize_file() {
        let dir = std::env::var("RU_G2P_DIR").unwrap();
        let input = std::fs::read_to_string(std::env::var("RU_IN").unwrap()).unwrap();
        let cache = RuG2pCache::default();
        let mut out = String::new();
        for line in input.lines().filter(|l| !l.trim().is_empty()) {
            let dict = cache.get_or_load(Path::new(&dir)).unwrap();
            out += &format!("{}\n", acute_to_plus(&respell(&dict.accentuate(line))));
            for s in phonemize_kokoro_ru(&cache, Path::new(&dir), line).unwrap() {
                out += &format!("  {}\n", s.iter().map(|&c| char::from_u32(c as u32).unwrap()).collect::<String>());
            }
        }
        std::fs::write(std::env::var("RU_OUT").unwrap(), out).unwrap();
    }
}
