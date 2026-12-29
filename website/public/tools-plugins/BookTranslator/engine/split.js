// Literary sentence splitter and reassembler for book translation.
// Marian NMT models are trained on single sentences (up to ~100-150 tokens); splitting paragraphs carefully
// preserves dialogue punctuation, abbreviations, ellipses, numbers, and surrounding whitespace.

// Common abbreviations across English, Russian, German, French, Romanian, Spanish, Italian.
const ABBREV = new Set([
  // English
  'mr', 'mrs', 'ms', 'dr', 'prof', 'st', 'jr', 'sr', 'vs', 'etc', 'eg', 'ie', 'vol', 'ch', 'no', 'fig', 'inc', 'ltd', 'co',
  // Russian
  'г', 'гг', 'т', 'д', 'п', 'др', 'пр', 'см', 'ср', 'стр', 'рис', 'табл', 'ул', 'пер', 'им', 'руб', 'коп', 'тыс', 'млн', 'млрд',
  // German
  'z', 'b', 'u', 'a', 'd', 'h', 'ca', 'bzw', 'usw', 'usf', 'vgl', 'nr', 'str', 'hr', 'fr', 'sog', 'evtl', 'ggf', 'abs', 'kap',
  // French
  'm', 'mme', 'mmes', 'mlle', 'mlles', 'mm', 'av', 'bd', 'env', 'ex', 'p', 'pp', 'cf', 'éd', 'tél',
  // Romanian
  'dl', 'dna', 'dnei', 'dvs', 'nr', 'str', 'bd', 'art', 'cap', 'pag', 'obs', 'sec', 'mil',
])

const MAX_CHUNK_CHARS = 380

/** Check whether a period at `pos` is likely an abbreviation, initial, decimal, or ellipsis rather than a sentence end. */
function isNonTerminalDot(text, pos) {
  // Ellipsis (`...`)
  if (text[pos + 1] === '.' || text[pos - 1] === '.') return true
  // Decimal or version number (`3.14`)
  if (pos > 0 && /\d/.test(text[pos - 1]) && pos + 1 < text.length && /\d/.test(text[pos + 1])) return true
  // Grab the word directly before the dot
  let start = pos
  while (start > 0 && /[\p{L}\p{N}]/u.test(text[start - 1])) start--
  const word = text.slice(start, pos)
  if (!word) return false
  // Single-letter initials (e.g. "J. K. Rowling", "А. С. Пушкин")
  if (word.length === 1 && /\p{Lu}/u.test(word)) return true
  // Ordinal digits in German/Russian/etc. ("12. Mai", "3. Kapitel") when followed by lowercase or month
  if (/^\d{1,3}$/.test(word)) {
    const after = text.slice(pos + 1).trimStart()
    if (after && !/^[—–\-«„"']/.test(after)) return true
  }
  return ABBREV.has(word.toLowerCase())
}

/**
 * Split a long sentence cleanly at clause punctuation (semicolon, em-dash, comma) or spaces
 * so no segment exceeds `MAX_CHUNK_CHARS` (preventing Marian positional truncation).
 */
function splitLongSegment(segment) {
  if (segment.length <= MAX_CHUNK_CHARS) return [segment]
  const out = []
  let rest = segment
  while (rest.length > MAX_CHUNK_CHARS) {
    const window = rest.slice(0, MAX_CHUNK_CHARS)
    // Prefer splitting at `; `, `: `, ` — `, `, ` in the second half of the window.
    const minCut = Math.floor(MAX_CHUNK_CHARS * 0.45)
    let cut = -1
    for (const sep of ['; ', ': ', ' — ', ' – ', ', ', ' ']) {
      const idx = window.lastIndexOf(sep)
      if (idx >= minCut) {
        cut = idx + sep.length
        break
      }
    }
    if (cut < 0) cut = MAX_CHUNK_CHARS
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  if (rest) out.push(rest)
  return out
}

/**
 * Split a paragraph into `{ lead, core, trail }[]` chunks where `lead` and `trail` preserve exact whitespace
 * and `core` is the clean sentence passed to the NMT model.
 */
export function splitParagraph(text) {
  if (!text) return []
  const raw = []
  let start = 0
  const n = text.length

  for (let i = 0; i < n; i++) {
    const ch = text[i]
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '…') continue
    if (ch === '.' && isNonTerminalDot(text, i)) continue

    // Consume consecutive closing punctuation / quotes (`."`, `?!`, `»)`, `.”`, `...`)
    let end = i + 1
    while (end < n && /[.!?…"”’»')\]\u201d\u2019]/.test(text[end])) end++

    // Sentence break requires either end of paragraph or whitespace followed by a plausible sentence start.
    if (end < n && !/\s/.test(text[end])) {
      i = end - 1
      continue
    }
    let nextNonSpace = end
    while (nextNonSpace < n && /\s/.test(text[nextNonSpace])) nextNonSpace++
    // Keep trailing whitespace attached to the boundary so reassembly preserves exact spacing.
    if (nextNonSpace < n) {
      const nextChar = text[nextNonSpace]
      // If the next character is a lowercase letter after a period, it may be a continuation; allow !/? always.
      if (ch === '.' && /\p{Ll}/u.test(nextChar)) {
        i = end - 1
        continue
      }
    }
    raw.push(text.slice(start, nextNonSpace))
    start = nextNonSpace
    i = nextNonSpace - 1
  }

  if (start < n) raw.push(text.slice(start))

  const pieces = []
  for (const seg of raw) {
    for (const part of splitLongSegment(seg)) {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(part)
      const lead = m[1]
      const core = m[2]
      const trail = m[3]
      pieces.push({ lead, core, trail })
    }
  }
  return pieces
}

/** Whether a string contains at least one letter worth translating (skip pure numbers/punctuation). */
export const hasLetters = (text) => /\p{L}/u.test(text)
