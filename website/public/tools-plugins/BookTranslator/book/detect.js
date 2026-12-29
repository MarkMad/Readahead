// Lightweight offline language detector for books.
// Combines script analysis, diacritic signatures, and stopword frequency across en, ru, de, fr, ro and other catalog languages.

import { normalizeLang } from '../engine/catalog.js'

const STOPWORDS = {
  en: ['the', 'and', 'of', 'to', 'in', 'is', 'that', 'for', 'it', 'with', 'as', 'was', 'his', 'her', 'not', 'they', 'from', 'have', 'this', 'had', 'but', 'she', 'which', 'were', 'their', 'there'],
  de: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ein', 'eine', 'mit', 'von', 'den', 'dem', 'sich', 'auf', 'für', 'des', 'auch', 'als', 'war', 'sie', 'ich', 'er', 'es', 'zu', 'aber', 'nach'],
  fr: ['le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'est', 'dans', 'pour', 'que', 'qui', 'pas', 'sur', 'au', 'aux', 'ce', 'elle', 'il', 'ne', 'se', 'son', 'sa', 'mais', 'avec', 'plus'],
  ro: ['și', 'si', 'în', 'in', 'cu', 'de', 'la', 'pe', 'pentru', 'este', 'sunt', 'din', 'care', 'mai', 'nu', 'sau', 'dar', 'ca', 'că', 'el', 'ea', 'un', 'una', 'lui', 'lor', 'era', 'fost', 'așa'],
  es: ['el', 'la', 'los', 'las', 'de', 'del', 'que', 'en', 'un', 'una', 'por', 'con', 'para', 'como', 'su', 'sus', 'pero', 'más', 'este', 'esta', 'era', 'había', 'fue'],
  it: ['il', 'lo', 'la', 'gli', 'le', 'di', 'del', 'della', 'che', 'non', 'per', 'con', 'una', 'sono', 'come', 'più', 'nel', 'nella', 'alla', 'era', 'sua', 'suo'],
  pt: ['os', 'as', 'do', 'da', 'dos', 'das', 'que', 'em', 'um', 'uma', 'para', 'com', 'não', 'por', 'como', 'mais', 'mas', 'foi', 'seu', 'sua', 'era', 'pelo'],
  nl: ['de', 'het', 'een', 'van', 'en', 'in', 'is', 'op', 'te', 'dat', 'voor', 'met', 'niet', 'zijn', 'aan', 'ook', 'maar', 'om', 'bij', 'als', 'hij', 'zij'],
  pl: ['nie', 'się', 'na', 'do', 'że', 'to', 'jest', 'jak', 'ale', 'po', 'od', 'za', 'przez', 'był', 'była', 'tylko', 'już', 'jego', 'jej', 'oraz', 'czy'],
  cs: ['se', 'na', 'je', 'že', 'to', 'do', 'pro', 'jako', 'ale', 'jsou', 'byl', 'byla', 'jsem', 'není', 'tak', 'jen', 'jeho', 'její', 'když', 'při'],
  tr: ['bir', 've', 'bu', 'da', 'de', 'için', 'ile', 'gibi', 'daha', 'çok', 'ama', 'olan', 'olarak', 'kadar', 'sonra', 'ben', 'sen', 'biz'],
  hu: ['az', 'egy', 'nem', 'hogy', 'meg', 'van', 'volt', 'mint', 'csak', 'már', 'vagy', 'még', 'fel', 'ezt', 'aki', 'sem', 'mert', 'után'],
  sv: ['och', 'att', 'det', 'som', 'för', 'med', 'till', 'den', 'har', 'inte', 'var', 'ett', 'han', 'hon', 'men', 'från', 'eller', 'vid'],
  fi: ['ja', 'on', 'ei', 'että', 'oli', 'hän', 'kun', 'niin', 'mutta', 'ovat', 'tai', 'jos', 'sen', 'kuin', 'vain', 'myös', 'sitten'],
  da: ['og', 'at', 'det', 'som', 'til', 'med', 'for', 'den', 'ikke', 'var', 'han', 'hun', 'men', 'fra', 'eller', 'har', 'efter'],
  sk: ['sa', 'na', 'je', 'že', 'do', 'pre', 'ako', 'ale', 'bol', 'bola', 'som', 'nie', 'tak', 'len', 'jeho', 'jej', 'keď', 'pri'],
  sl: ['je', 'in', 'na', 'da', 'se', 'za', 'so', 'ki', 'ne', 'pa', 'kot', 'bil', 'bila', 'tudi', 'ali', 'ker', 'pri', 'vendar'],
  hr: ['je', 'da', 'na', 'se', 'za', 'su', 'od', 'kao', 'ali', 'nije', 'bio', 'bila', 'sam', 'ako', 'ili', 'sve', 'koji', 'koja'],
}

const STOP_SETS = Object.fromEntries(Object.entries(STOPWORDS).map(([k, list]) => [k, new Set(list)]))

/**
 * Detect the language of `sampleText`, falling back to `metaLang` when the sample is too short or ambiguous.
 * Returns a catalog two-letter code (e.g. `'ru'`, `'en'`, `'de'`, `'fr'`, `'ro'`) or `'en'`.
 */
export function detectLanguage(sampleText, metaLang = '') {
  const meta = normalizeLang(metaLang)
  const text = String(sampleText ?? '').slice(0, 8000)
  const letters = text.match(/\p{L}/gu)
  if (!letters || letters.length < 30) return meta ?? 'en'

  let cyrillic = 0
  let greek = 0
  let latin = 0
  for (const ch of letters) {
    const code = ch.charCodeAt(0)
    if (code >= 0x0400 && code <= 0x04ff) cyrillic++
    else if (code >= 0x0370 && code <= 0x03ff) greek++
    else if (code < 0x0250 || (code >= 0x1e00 && code <= 0x1eff)) latin++
  }

  if (greek / letters.length > 0.35) return 'el'

  if (cyrillic / letters.length > 0.35) {
    const low = text.toLowerCase()
    const ukHits = (low.match(/[іїєґ]/g) ?? []).length
    const bgHints = (low.match(/\b(също|който|която|което|всички|това|като|само|обаче)\b/g) ?? []).length
    const ruHints = (low.match(/[ыэё]/g) ?? []).length + (low.match(/\b(что|это|как|его|она|они|был|была|было|все|для|или|уже)\b/g) ?? []).length
    if (ukHits >= 3 && ukHits * 4 > ruHints) return 'uk'
    if (bgHints >= 3 && bgHints * 2 > ruHints) return 'bg'
    return 'ru'
  }

  if (latin / letters.length > 0.35) {
    const words = text.toLowerCase().match(/\p{L}+/gu) ?? []
    const scores = {}
    for (const lang of Object.keys(STOP_SETS)) scores[lang] = 0
    for (const w of words) {
      for (const [lang, set] of Object.entries(STOP_SETS)) {
        if (set.has(w)) scores[lang] += 1
      }
    }
    // Strong diacritic signals
    const low = text.toLowerCase()
    scores.ro += (low.match(/[ăâîșțşţ]/g) ?? []).length * 1.4
    scores.de += (low.match(/[äöüß]/g) ?? []).length * 1.2
    scores.fr += (low.match(/[éèêçàùœ]/g) ?? []).length * 0.7
    scores.pl += (low.match(/[ąćęłńóśźż]/g) ?? []).length * 1.5
    scores.cs += (low.match(/[čďěňřšťůž]/g) ?? []).length * 1.2
    scores.tr += (low.match(/[ğışçöü]/g) ?? []).length * 0.9
    scores.hu += (low.match(/[őűáéíóú]/g) ?? []).length * 0.8
    // Gentle prior if metadata matches a Latin language
    if (meta && meta in scores) scores[meta] += Math.max(2, words.length * 0.02)

    let best = meta ?? 'en'
    let bestScore = -1
    for (const [lang, sc] of Object.entries(scores)) {
      if (sc > bestScore) {
        bestScore = sc
        best = lang
      }
    }
    return bestScore >= 2 ? best : (meta ?? 'en')
  }

  return meta ?? 'en'
}
