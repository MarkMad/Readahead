//! Stage 0: Russian Number-to-Words Normalizer.

fn russian_cardinal(mut n: u32, feminine: bool) -> String {
    if n == 0 {
        return "ноль".into();
    }
    let mut parts: Vec<&'static str> = Vec::new();
    let thousands = n / 1000;
    n %= 1000;
    if thousands > 0 {
        if thousands != 1 {
            append_under_1000(thousands, true, &mut parts);
        }
        let t10 = thousands % 10;
        let t100 = thousands % 100;
        parts.push(if (11..=14).contains(&t100) {
            "тысяч"
        } else {
            match t10 {
                1 => "тысяча",
                2..=4 => "тысячи",
                _ => "тысяч",
            }
        });
    }
    if n > 0 {
        append_under_1000(n, feminine, &mut parts);
    }
    parts.join(" ")
}

fn append_under_1000(mut n: u32, feminine: bool, out: &mut Vec<&'static str>) {
    const HUNDREDS: [&str; 10] = [
        "", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот",
    ];
    const TEENS: [&str; 10] = [
        "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать",
        "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать",
    ];
    const TENS: [&str; 10] = [
        "", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто",
    ];
    const ONES_M: [&str; 10] = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
    const ONES_F: [&str; 10] = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];

    if n >= 100 {
        out.push(HUNDREDS[(n / 100) as usize]);
        n %= 100;
    }
    if (10..=19).contains(&n) {
        out.push(TEENS[(n - 10) as usize]);
        return;
    }
    if n >= 20 {
        out.push(TENS[(n / 10) as usize]);
        n %= 10;
    }
    if n > 0 {
        out.push(if feminine { ONES_F[n as usize] } else { ONES_M[n as usize] });
    }
}

/// Expand standalone digit tokens (1..6 digits) in Russian text so every number receives proper stress and akanye.
pub fn expand_russian_numbers(text: &str) -> String {
    if !text.bytes().any(|b| b.is_ascii_digit()) {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len() + 16);
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut i = 0usize;
    while i < chars.len() {
        let (start, ch) = chars[i];
        if ch.is_ascii_digit() {
            let mut j = i + 1;
            while j < chars.len() && chars[j].1.is_ascii_digit() {
                j += 1;
            }
            let end = if j < chars.len() { chars[j].0 } else { text.len() };
            let digits = &text[start..end];
            // Only expand standalone numbers (not attached to letters/hyphens like "3-й" or "B2B").
            let prev_letter = i > 0 && (chars[i - 1].1.is_alphabetic() || chars[i - 1].1 == '-');
            let next_letter = j < chars.len() && (chars[j].1.is_alphabetic() || chars[j].1 == '-');
            if !prev_letter && !next_letter && digits.len() <= 6 {
                if let Ok(n) = digits.parse::<u32>() {
                    out.push_str(&russian_cardinal(n, false));
                    i = j;
                    continue;
                }
            }
            out.push_str(digits);
            i = j;
        } else {
            out.push(ch);
            i += 1;
        }
    }
    out
}
