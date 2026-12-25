// What is written in the library's search: words to look for, and where, as in chat apps: "in:notes", "for:dune".

export type Place = 'notes' | 'bookmarks' | 'text'
export const PLACES: Place[] = ['notes', 'bookmarks', 'text']

/** The names each may be written with, the app's language first. */
export interface Names {
  in: string[]
  for: string[]
  places: Record<Place, string[]>
}

export interface Written {
  /** What to look for: all that is not part of a filter. */
  words: string
  /** A filter that is being written, and what there is of it so far. */
  asking: { key: 'in' | 'for'; rest: string } | null
  /** A place written to its end. */
  place: Place | null
}

const escaped = (names: string[]) => names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The places whose name starts with this. */
export const placesLike = (rest: string, names: Names) =>
  PLACES.filter((p) => names.places[p].some((n) => n.toLowerCase().startsWith(rest.trim().toLowerCase())))

/** Read what is written. A filter is the last thing in it: "lamp in:no" asks for a place that starts with "no". */
export function read(text: string, names: Names): Written {
  const plain = { words: tidy(text), asking: null, place: null }
  const m = new RegExp(`^(.*?\\s|)(${escaped(names.in)}|${escaped(names.for)}):\\s*([^:]*)$`, 'iu').exec(text)
  if (!m) return plain
  const [, before, key, rest] = m as unknown as [string, string, string, string]
  if (names.for.some((n) => n.toLowerCase() === key.toLowerCase())) return { words: tidy(before), asking: { key: 'for', rest }, place: null }
  // A place is one word: after it come more words to look for.
  const [, first, after] = /^(\S*)(.*)$/su.exec(rest)!
  if (!after) return { words: tidy(before), asking: { key: 'in', rest }, place: null }
  const place = PLACES.find((p) => names.places[p].some((n) => n.toLowerCase() === first!.toLowerCase()))
  return place ? { words: tidy(before + after), asking: null, place } : plain
}

/** Letters that are the same to someone searching. */
const same = new Map([['ς', 'σ'], ['‘', "'"], ['’', "'"], ['“', '"'], ['”', '"'], ['„', '"'], ['«', '"'], ['»', '"']])
function plain(letter: string) {
  let to = same.get(letter)
  if (!to) same.set(letter, (to = letter.normalize('NFD')[0]!))
  return to
}

/** The text without capitals and accents, letter for letter: a place in it is the same place in the text. */
export const fold = (text: string) =>
  // İ is the one letter that gets longer in lower case.
  text.replace(/İ/g, 'I').toLowerCase().replace(/[\u00c0-\u024f\u1e00-\u1eff\u0390-\u03ce\u1f00-\u1fffё‘’“”„«»]/g, plain)

export interface Span {
  at: number
  end: number
}

/** Where the words are in a text. There may be more white space between them, as at the end of a line. */
export function spans(text: string, words: string): Span[] {
  const parts = fold(tidy(words)).split(' ').filter(Boolean)
  if (!parts.length) return []
  const like = new RegExp(parts.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g')
  return Array.from(fold(text).matchAll(like), (m) => ({ at: m.index, end: m.index + m[0].length }))
}

export const has = (text: string | null | undefined, words: string) => !!text && fold(tidy(text)).includes(fold(words))

const even = (text: string) => text.replace(/\s+/g, ' ')

/** A place in a text with a little around it, in three parts. */
export function excerpt(text: string, { at, end }: Span, before = 36, after = 110) {
  const first = Math.max(0, at - before * 3)
  const lead = even(text.slice(first, at)).trimStart()
  let from = lead.length > before + 8 ? lead.length - before : 0
  if (from) {
    const word = lead.indexOf(' ', from) + 1 // from a whole word on
    if (word && word < lead.length) from = word
  }
  const last = end + after * 3
  const rest = even(text.slice(end, last)).trimEnd()
  return {
    pre: (from || (first && lead) ? '…' : '') + lead.slice(from),
    match: even(text.slice(at, end)),
    post: rest.slice(0, after).trimEnd() + (rest.length > after || last < text.length ? '…' : ''),
  }
}

/** The part of a text with the first match in it. Without a match, its beginning. */
export function around(text: string, words: string) {
  const flat = tidy(text)
  const found = spans(flat, words)[0]
  return found ? excerpt(flat, found) : { ...excerpt(flat, { at: 0, end: 0 }), match: '' }
}
