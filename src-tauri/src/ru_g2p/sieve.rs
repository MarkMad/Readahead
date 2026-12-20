//! Stage 1: Fast Syntactic/Grammatical Homograph & `е/ё` Sieve (< 2 µs).

const STRICT_GENITIVE_PREPS: &[&str] = &[
    "без", "безо", "у", "от", "ото", "до", "из", "изо", "из-за", "из-под", "для", "около",
    "возле", "вокруг", "мимо", "после", "кроме", "вместо", "среди", "вдоль", "внутри", "вне",
];

const PREP_CASE_PREPS: &[&str] = &["о", "об", "обо", "в", "во", "на", "при"];

const PAUCAL_NUMS: &[&str] = &["два", "две", "три", "четыре", "оба", "обе", "полтора", "полторы"];

const VSYO_FOLLOWERS: &[&str] = &[
    "равно", "еще", "ещё", "же", "ж", "время", "это", "то", "так", "было", "стало", "прошло",
    "хорошо", "плохо", "ясно", "понятно", "просто", "верно", "точно", "кончено", "забыто",
    "больше", "меньше", "дальше", "ближе", "выше", "ниже", "чаще", "реже", "громче", "тише",
    "быстрее", "сильнее", "труднее", "легче", "лучше", "хуже",
];

const VSE_FOLLOWERS: &[&str] = &[
    "они", "мы", "вы", "эти", "те", "люди", "были", "стали", "знали", "молчали", "смотрели", "стояли", "говорили",
];

/// Fast grammatical rules for `е/ё` homographs where Russian syntax makes the reading 100% deterministic.
pub(super) fn grammatical_yo_sieve(word: &str, prev: Option<&str>, next: Option<&str>) -> Option<&'static str> {
    match word {
        "чем" => {
            if prev.is_some_and(|p| PREP_CASE_PREPS.contains(&p) || p == "ни") {
                return Some("чём");
            }
        }
        "всем" => {
            // "обо всём", "во всём", "на всём", "при всём" (unless followed by plural noun).
            if prev.is_some_and(|p| matches!(p, "о" | "об" | "обо" | "во")) {
                return Some("всём");
            }
        }
        "все" => {
            if next.is_some_and(|n| VSYO_FOLLOWERS.contains(&n)) {
                return Some("всё");
            }
            if next.is_some_and(|n| VSE_FOLLOWERS.contains(&n)) {
                return Some("все");
            }
            // A verb in the past tense agrees: "все хотели" (plural), "всё прошло" (neuter).
            if let Some(n) = next.filter(|n| n.chars().count() > 3) {
                if n.ends_with("ли") {
                    return Some("все");
                }
                if n.ends_with("ло") {
                    return Some("всё");
                }
            }
        }
        // "нёбо" (the roof of the mouth) is rare; the model takes "небо" for it.
        "небо" => {
            if !prev.is_some_and(|p| matches!(p, "твёрдое" | "твердое" | "мягкое")) {
                return Some("небо");
            }
        }
        _ => {}
    }
    None
}

/// Fast syntactic rules for high-frequency Russian homographs, returning one of `variants` (e.g. `"д+ома"`)
/// when grammar is unambiguous, or `None` to delegate to the neural cross-encoder.
pub(super) fn grammatical_homograph_sieve<'a>(
    word: &str,
    prev: Option<&str>,
    prev2: Option<&str>,
    next: Option<&str>,
    variants: &'a [String],
) -> Option<&'a str> {
    let pick = |want: &str| variants.iter().find(|v| v.as_str() == want).map(String::as_str);

    match word {
        // "дома": д+ома (at home / genitive singular "of the house") vs дом+а (plural "houses").
        "дома" => {
            if prev.is_some_and(|p| {
                STRICT_GENITIVE_PREPS.contains(&p)
                    || PAUCAL_NUMS.contains(&p)
                    || matches!(
                        p,
                        "было" | "был" | "была" | "были" | "будет" | "нет" | "не" | "сидеть" | "сидел"
                            | "сидела" | "остался" | "осталась" | "остаться" | "жить" | "жил" | "жила"
                            | "себя" | "как" | "своего" | "этого" | "того" | "нашего" | "старого" | "нового"
                    )
            }) {
                return pick("д+ома");
            }
            if prev2 == Some("не") && prev.is_some_and(|p| p.starts_with("был")) {
                return pick("д+ома");
            }
            if prev.is_some_and(|p| {
                matches!(
                    p,
                    "эти" | "те" | "все" | "многие" | "новые" | "старые" | "большие" | "высокие"
                        | "каменные" | "деревянные" | "соседние" | "жилые" | "целые"
                )
            }) {
                return pick("дом+а");
            }
        }

        // "выходила/выходил/выходило/выходили": motion verb (выход+ил*, 99.5%) vs nursing a patient (в+ыходил*).
        "выходила" | "выходил" | "выходило" | "выходили" => {
            let motion_context = prev == Some("не")
                || next.is_some_and(|n| {
                    matches!(n, "из" | "изо" | "на" | "в" | "во" | "за" | "к" | "ко" | "под" | "через" | "наружу" | "оттуда" | "замуж")
                })
                || next.is_none(); // clause-final intransitive ("не выходила, ...") -> motion verb!
            if motion_context {
                let target = match word {
                    "выходила" => "выход+ила",
                    "выходил" => "выход+ил",
                    "выходило" => "выход+ило",
                    _ => "выход+или",
                };
                return pick(target);
            }
        }

        // Classic 2-way stem-plural vs ending-genitive-singular nouns immediately after strict genitive prepositions
        // or paucal numerals ("из воды", "у окна", "до земли", "от стены", "два часа", "три шага").
        "воды" | "земли" | "стены" | "окна" | "руки" | "ноги" | "головы" | "стороны" | "спины"
        | "реки" | "горы" | "души" | "сестры" | "жены" | "страны" | "войны" | "зимы" | "весны"
        | "часа" | "шага" | "ряда" => {
            if prev.is_some_and(|p| STRICT_GENITIVE_PREPS.contains(&p) || PAUCAL_NUMS.contains(&p)) {
                // Genitive singular stresses the ending vowel (last '+' position among variants).
                return variants.iter().max_by_key(|v| v.find('+').unwrap_or(0)).map(String::as_str);
            }
            if prev.is_some_and(|p| matches!(p, "в" | "во" | "на" | "за" | "под"))
                && matches!(word, "руки" | "ноги" | "глаза" | "плечи" | "губы")
            {
                // Accusative plural ("в руки", "на ноги", "под ноги").
                let acc_pl = match word {
                    "руки" => "р+уки",
                    "ноги" => "н+оги",
                    "глаза" => "глаз+а",
                    "плечи" => "пл+ечи",
                    "губы" => "г+убы",
                    _ => "",
                };
                if let Some(hit) = pick(acc_pl) {
                    return Some(hit);
                }
            }
        }
        // "плачу́ по счетам" (to pay) vs "пла́чу" (to cry).
        "плачу" => {
            if next.is_some_and(|n| matches!(n, "по" | "за" | "налоги" | "деньги" | "штраф" | "вам" | "тебе" | "ему" | "ей" | "им"))
            {
                return pick("плач+у");
            }
        }
        _ => {}
    }
    None
}
