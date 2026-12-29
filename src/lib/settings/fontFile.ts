import { unzlibSync } from 'fflate'

// What a font file says about itself: its family, how bold it is and whether it is slanted, so that a family's files
// (regular, bold, italic) become one font in the list. No page needed here, so npm test can run it.

export interface FontFacts {
  family: string
  /** "700", or a range ("200 900") for a variable font. */
  weight: string
  style: 'normal' | 'italic'
}

const tagAt = (d: DataView, at: number) => String.fromCharCode(d.getUint8(at), d.getUint8(at + 1), d.getUint8(at + 2), d.getUint8(at + 3))
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** One table of a TTF, OTF or WOFF file. A WOFF2 file is packed with Brotli, which cannot be undone here. */
function tableOf(bytes: Uint8Array, name: string): DataView | null {
  const d = viewOf(bytes)
  const woff = tagAt(d, 0) === 'wOFF'
  if (!woff && !['\0\x01\0\0', 'OTTO', 'true'].includes(tagAt(d, 0))) return null
  const count = d.getUint16(woff ? 12 : 4)
  for (let i = 0; i < count; i++) {
    const at = woff ? 44 + i * 20 : 12 + i * 16
    if (tagAt(d, at) !== name) continue
    if (!woff) return viewOf(bytes.subarray(d.getUint32(at + 8), d.getUint32(at + 8) + d.getUint32(at + 12)))
    const [from, packed, whole] = [d.getUint32(at + 4), d.getUint32(at + 8), d.getUint32(at + 12)]
    const data = bytes.subarray(from, from + packed)
    return viewOf(packed < whole ? unzlibSync(data) : data)
  }
  return null
}

/** A name in the font, in English if it has one. 16: the family with all its weights, 1: the family as old programs see it. */
function nameOf(names: DataView, id: number): string {
  const [count, texts] = [names.getUint16(2), names.getUint16(4)]
  let best = { score: 0, text: '' }
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12
    if (names.getUint16(at + 6) !== id) continue
    const platform = names.getUint16(at)
    const score = platform === 3 ? (names.getUint16(at + 4) === 0x409 ? 4 : 2) : platform === 0 ? 3 : 1
    if (score <= best.score) continue
    const from = names.byteOffset + texts + names.getUint16(at + 10)
    const text = new TextDecoder(platform === 1 ? 'latin1' : 'utf-16be').decode(new Uint8Array(names.buffer, from, names.getUint16(at + 8)))
    best = { score, text }
  }
  return best.text
}

/** The name goes into CSS and is shown, so only letters, digits and a few signs stay. */
const clean = (name: string) => name.replace(/[^\p{L}\p{M}\p{N} .&+_-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim()

const WEIGHTS: [RegExp, number][] = [
  [/(extra|ultra)[ -]?light/i, 200], [/(semi|demi)[ -]?bold/i, 600], [/(extra|ultra)[ -]?bold/i, 800],
  [/thin|hairline/i, 100], [/light/i, 300], [/regular|normal|roman/i, 400], [/medium/i, 500], [/bold/i, 700], [/black|heavy/i, 900],
]

/** The same from the file's name: "Merriweather-BoldItalic.woff2", "lora-v35-latin-700italic.woff2". */
export function factsFromName(file: string): FontFacts {
  const name = file.replace(/\.\w+$/, '')
  const [head, ...rest] = name.split(/[-_[]/)
  const tail = rest.join(' ')
  const number = /(?:^|\s)([1-9]00)(?=\D|$)/.exec(tail)?.[1]
  const weight = /wght|variable/i.test(tail) ? '100 900' : (number ?? String(WEIGHTS.find(([word]) => word.test(tail))?.[1] ?? 400))
  // "atkinson-hyperlegible-latin-400-normal": all up to what is not the name.
  const more = /^[a-z\d]+$/.test(head!) ? rest.slice(0, rest.findIndex((w) => /^(v?\d+|latin|cyrillic|greek|vietnamese|wght|variable|italic|normal|regular|bold|light|medium)/i.test(w)) >>> 0) : []
  const words = [head!, ...more].join(' ').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase())
  return { family: clean(words) || 'Font', weight, style: /italic|oblique/i.test(tail) ? 'italic' : 'normal' }
}

export function fontFacts(bytes: Uint8Array, file: string): FontFacts {
  const guess = factsFromName(file)
  try {
    const [names, os2, fvar] = [tableOf(bytes, 'name'), tableOf(bytes, 'OS/2'), tableOf(bytes, 'fvar')]
    if (!names) return guess
    // A condensed cut is a font of its own, not another weight of the usual one.
    const usualWidth = !os2 || os2.getUint16(6) === 5
    const family = clean((usualWidth && nameOf(names, 16)) || nameOf(names, 1)) || guess.family
    let weight = guess.weight.includes(' ') ? '400' : guess.weight
    if (os2) weight = String(Math.min(900, Math.max(100, os2.getUint16(4) || 400)))
    if (fvar) {
      const [from, count, size] = [fvar.getUint16(4), fvar.getUint16(8), fvar.getUint16(10)]
      for (let at = from; at < from + count * size; at += size)
        if (tagAt(fvar, at) === 'wght') weight = `${Math.max(1, Math.round(fvar.getInt32(at + 4) / 65536))} ${Math.min(1000, Math.round(fvar.getInt32(at + 12) / 65536))}`
    }
    const style = os2 ? (os2.getUint16(62) & 0x201 ? 'italic' : 'normal') : guess.style
    return { family, weight, style }
  } catch {
    return guess
  }
}
