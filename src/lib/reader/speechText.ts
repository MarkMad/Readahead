// Language normalization, script fallback and text cleaning for natural reading aloud across all engines.

const ISO3_TO_2: Record<string, string> = {
  rus: 'ru', eng: 'en', fra: 'fr', fre: 'fr', ron: 'ro', rum: 'ro',
  deu: 'de', ger: 'de', spa: 'es', ita: 'it', por: 'pt', pol: 'pl',
  ukr: 'uk', bul: 'bg', ces: 'cs', cze: 'cs', tur: 'tr', ara: 'ar',
  jpn: 'ja', kor: 'ko', hin: 'hi', nld: 'nl', dut: 'nl', swe: 'sv',
  fin: 'fi', hun: 'hu', ell: 'el', gre: 'el', vie: 'vi', ind: 'id',
  zho: 'zh', chi: 'zh', bel: 'be', slk: 'sk', slo: 'sk', slv: 'sl',
  hrv: 'hr', srp: 'sr', dan: 'da', nor: 'no', est: 'et', lav: 'lv', lit: 'lt',
}

/** The normalized 2-letter base language of a tag ("ru" for "ru-RU" or "rus"). */
export function normalizeLang(tag: string | null | undefined): string {
  const base = (tag ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return ISO3_TO_2[base] ?? base
}

/** Guess the language from the text's script when book metadata leaves it blank. */
export function detectLangFromText(text: string): string {
  let cyrillic = 0
  let ukChars = 0
  let latin = 0
  let greek = 0
  let arabic = 0
  let hangul = 0
  let kana = 0
  let devanagari = 0
  for (const ch of text) {
    const code = ch.codePointAt(0)!
    if (code >= 0x0400 && code <= 0x04ff) {
      cyrillic++
      if (ch === 'ї' || ch === 'Ї' || ch === 'є' || ch === 'Є' || ch === 'ґ' || ch === 'Ґ' || ch === 'і' || ch === 'І') ukChars++
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      latin++
    } else if (code >= 0x0370 && code <= 0x03ff) {
      greek++
    } else if (code >= 0x0600 && code <= 0x06ff) {
      arabic++
    } else if (code >= 0xac00 && code <= 0xd7af) {
      hangul++
    } else if (code >= 0x3040 && code <= 0x30ff) {
      kana++
    } else if (code >= 0x0900 && code <= 0x097f) {
      devanagari++
    }
  }
  if (cyrillic > latin && cyrillic > 0) return ukChars > 0 ? 'uk' : 'ru'
  if (greek > 0 && greek >= latin) return 'el'
  if (arabic > 0 && arabic >= latin) return 'ar'
  if (hangul > 0) return 'ko'
  if (kana > 0) return 'ja'
  if (devanagari > 0) return 'hi'
  return ''
}

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }

function romanToArabic(s: string): number | null {
  if (!/^[IVXLCDM]+$/.test(s)) return null
  let total = 0
  let prev = 0
  for (let i = s.length - 1; i >= 0; i--) {
    const val = ROMAN[s[i]!]!
    total += val < prev ? -val : val
    prev = val
  }
  return total > 0 && total <= 3999 ? total : null
}

/** Where a line of the page ends, in text to be cleaned: the lines of a PDF, or of a poem, have no space between them. */
export const LINE_END = '\u2028'
const SPLIT_WORD = /(\S*\p{L})[-‐]\u2028\s*(?=\p{Ll})/gu
/** Chinese and Japanese go on in the next line without a space. */
const UNSPACED_LINES = /(?<=[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}])\u2028\s*(?=[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}])/gu

/** Clean book text so TTS engines do not trip over soft hyphens, decorative dividers, or Russian abbreviations. */
export function cleanSpeechText(raw: string, lang: string): string {
  let s = raw
    // A word split at the end of a line is one word again; "state-of-the-" keeps its last hyphen too.
    .replace(SPLIT_WORD, (_, start: string) => (/[-‐]/.test(start) ? `${start}-` : start))
    .replace(UNSPACED_LINES, '')
    // Soft hyphens and zero-width characters split words in half in espeak-ng and neural models.
    .replace(/[\u00AD\u200B\u200C\u200D\uFEFF]/g, '')
    // Normalize non-breaking and thin spaces to ordinary spaces.
    .replace(/[\u00A0\u202F\u2009\u2007]/g, ' ')
    // Remove decorative section-break runs like "* * *" or "———".
    .replace(/(?:^|\s)[*_~•·—–-]{3,}(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const base = normalizeLang(lang)
  if (base === 'ru') {
    // Roman numerals after Russian structural words ("Глава IV" -> "Глава 4").
    s = s.replace(
      /\b(Глава|Часть|Том|Книга|Раздел|Действие|Акт|Сцена|Параграф)\s+([IVXLCDM]{1,7})\b/gi,
      (match, word: string, num: string) => {
        const n = romanToArabic(num.toUpperCase())
        return n ? `${word} ${n}` : match
      },
    )
    // Common Russian abbreviations that confuse TTS prosody and pronunciation.
    s = s
      .replace(/(^|\s)и\s+т\.\s*д\.(?=\s|$|[,;:!?])/gi, '$1и так далее')
      .replace(/(^|\s)и\s+т\.\s*п\.(?=\s|$|[,;:!?])/gi, '$1и тому подобное')
      .replace(/(^|\s)и\s+др\.(?=\s|$|[,;:!?])/gi, '$1и другие')
      .replace(/(^|\s)т\.\s*е\.(?=\s|$|[,;:!?])/gi, '$1то есть')
      .replace(/(^|\s)т\.\s*к\.(?=\s|$|[,;:!?])/gi, '$1так как')
      .replace(/(^|\s)т\.\s*н\.(?=\s|$|[,;:!?])/gi, '$1так называемый')
      .replace(/(\d)\s*гг\.(?=\s|$|[,;:!?])/gi, '$1 годы')
      .replace(/(^|\s)стр\.\s*(\d)/gi, '$1страница $2')
  }

  return s.replace(/\s+/g, ' ').trim()
}

// Common abbreviations where Intl.Segmenter tends to break a sentence prematurely.
const RU_ABBR = /(?:^|[\s(«„"])(?:г|гг|ул|д|кв|стр|рис|см|ср|им|св|проф|акад|тов|гр|госп|млн|млрд|тыс|руб|коп|экз|изд|т|п|др|пр|в|вв|н|э)\.$/i
const EN_ABBR = /(?:^|[\s("])(?:Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|vs|etc|e\.g|i\.e|No|Fig|Vol|Ch)\.$/i
/** Single uppercase initial like "А." or "J." at the end of a chunk (e.g. "А. С. Пушкин"). */
const INITIAL_END = /(?:^|[\s(«„"])\p{Lu}\.$/u

/** Whether `Intl.Segmenter` split prematurely after an initial or abbreviation, so this chunk should join the next one. */
export function shouldMergeWithNext(text: string, lang: string): boolean {
  const t = text.trim()
  if (!t || !t.endsWith('.')) return false
  if (INITIAL_END.test(t)) return true
  const base = normalizeLang(lang)
  if (base === 'ru' || base === 'uk') return RU_ABBR.test(t)
  if (base === 'en') return EN_ABBR.test(t)
  return false
}
