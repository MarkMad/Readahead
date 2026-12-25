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

export const has = (text: string | null | undefined, words: string) => !!text && text.toLowerCase().includes(words.toLowerCase())

/** The part of a text with the first match in it, cut in three around the match. Without a match, its beginning. */
export function around(text: string, words: string, before = 36, after = 110) {
  const flat = tidy(text)
  const lower = flat.toLowerCase()
  // A few letters get longer in lower case, and the places in the two no longer agree.
  const at = words && lower.length === flat.length ? lower.indexOf(words.toLowerCase()) : -1
  const end = at < 0 ? 0 : at + words.length
  let from = at > before + 8 ? at - before : 0
  if (from) from = flat.indexOf(' ', from) + 1 || from // from a whole word on
  if (from > at) from = Math.max(0, at)
  const cut = flat.length > end + after
  return {
    pre: (from ? '…' : '') + flat.slice(from, Math.max(at, 0)),
    match: at < 0 ? '' : flat.slice(at, end),
    post: flat.slice(end, end + after).trimEnd() + (cut ? '…' : ''),
  }
}
