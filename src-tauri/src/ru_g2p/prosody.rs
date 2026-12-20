//! Prosodic clause splitter (prevents multi-second L3-cache-thrashing spikes on long sentences).

const PROSODIC_CONJ: &[&str] = &[
    ", а ", ", но ", ", однако ", ", хотя ", ", что ", ", чтобы ", ", когда ", ", где ", ", куда ",
    ", откуда ", ", который ", ", которая ", ", которое ", ", которые ", ", если ", ", потому что ",
    ", так как ", ", словно ", ", точно ", ", будто ", ", пока ", ", едва ", ", и ",
    ", and ", ", but ", ", while ", ", although ", ", which ", ", where ", ", when ", ", because ",
];

/// Split long sentences (> 110 chars) at natural prosodic pause points into L3-cache-friendly 65..135 char clauses.
pub fn split_prosodic_clauses(text: &str) -> Vec<String> {
    let total_chars = text.chars().count();
    if total_chars <= 115 {
        return vec![text.to_string()];
    }

    let mut clauses = Vec::new();
    let mut rest = text.trim();
    while !rest.is_empty() {
        if rest.chars().count() <= 125 {
            clauses.push(rest.to_string());
            break;
        }
        // Look for the best prosodic break between char 50 and char 135.
        let char_offsets: Vec<usize> = rest.char_indices().map(|(i, _)| i).collect();
        let min_b = char_offsets.get(50).copied().unwrap_or(0);
        let max_b = char_offsets.get(135).copied().unwrap_or(rest.len());
        let window = &rest[min_b..max_b];

        // Priority 1: strong punctuation pauses (`; `, `: `, ` — `, `… `).
        let strong = ["; ", ": ", " — ", " – ", "… "]
            .iter()
            .filter_map(|pat| window.find(pat).map(|i| min_b + i + pat.len()))
            .min();

        // Priority 2: comma before a clause conjunction (`, а `, `, но `, `, что `, ...).
        let conj = strong.or_else(|| {
            PROSODIC_CONJ
                .iter()
                .filter_map(|pat| window.find(pat).map(|i| min_b + i + 1)) // keep conjunction in next clause
                .min()
        });

        // Priority 3: any comma + space in window, or last space before max_b.
        let split_at = conj
            .or_else(|| window.rfind(", ").map(|i| min_b + i + 2))
            .or_else(|| rest[..max_b].rfind(' ').filter(|&i| i > min_b).map(|i| i + 1))
            .unwrap_or(max_b);

        let head = rest[..split_at].trim();
        if !head.is_empty() {
            clauses.push(head.to_string());
        }
        rest = rest[split_at..].trim_start();
    }
    clauses
}
