// The text of a book, chapter by chapter (in a PDF, page by page), read without showing it: for searching many books at
// once (searchText.svelte.ts).
import * as CFI from '../../../vendor/foliate-js/epubcfi.js'
import { isMobile } from '../platform/platform'
import { parseBook, type Book } from './library'
import type { Span } from './searchWords'

export interface Part {
  /** Its number in the book, counted as foliate does. */
  index: number
  text: string
  /** How far into the book it begins and ends, 0..1. */
  from: number
  to: number
}
export interface BookText {
  /** In pages (a PDF): a part is a page. */
  paged: boolean
  parts: Part[]
}

/** The books read last, so the next words are found at once. Letters, not books, are what fills the memory. */
const kept = new Map<string, BookText>()
const MOST_LETTERS = isMobile ? 8e6 : 40e6
const letters = (t: BookText) => t.parts.reduce((n, p) => n + p.text.length, 0)

function keep(id: string, text: BookText) {
  kept.delete(id)
  kept.set(id, text) // the last one in is the last one out
  let all = 0
  for (const t of kept.values()) all += letters(t)
  for (const [old, t] of kept) {
    if (all <= MOST_LETTERS || old === id) break
    kept.delete(old)
    all -= letters(t)
  }
}

/** Already read, so searching it takes no time. */
export const textAtHand = (id: string) => kept.has(id)
/** Its file has changed. */
export const forgetText = (id: string) => kept.delete(id)

const BLOCK = /^(p|div|h[1-6]|li|dt|dd|td|th|tr|br|hr|blockquote|pre|section|article|aside|header|footer|figure|figcaption|title|subtitle|image|img)$/i

/** The pieces of text of a chapter, in order. A paragraph or a line that begins puts a space before its text. */
function pieces(doc: Document): { node: Node; gap: boolean }[] {
  const list: { node: Node; gap: boolean }[] = []
  const walker = doc.createTreeWalker(
    doc.body ?? doc.documentElement,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION,
    (n) => (/^(script|style)$/i.test(n.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  )
  let gap = false
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) gap ||= BLOCK.test(node.nodeName)
    else if (node.nodeValue) {
      list.push({ node, gap })
      gap = false
    }
  }
  return list
}

const pause = () => new Promise<void>((done) => setTimeout(done))

/** The book's text, or null if it was no longer wanted before the end. */
export async function textOf(book: Book, wanted: () => boolean): Promise<BookText | null> {
  const had = kept.get(book.id)
  if (had) {
    keep(book.id, had)
    return had
  }
  const parsed = await parseBook(book)
  try {
    const { sections } = parsed
    // How far a chapter is counts as in the reader (foliate's progress.js).
    const sizes = sections.map((s) => (s.linear !== 'no' && s.size && s.size > 0 ? s.size : 0))
    const whole = sizes.reduce((a, b) => a + b, 0) || 1
    const text: BookText = { paged: parsed.rendition?.layout === 'pre-paginated', parts: [] }
    let before = 0
    let since = performance.now()
    for (const [index, section] of sections.entries()) {
      if (!wanted()) return null
      const from = before / whole
      before += sizes[index]!
      if (!section.createDocument) continue
      const all = pieces(await section.createDocument()).reduce((t, { node, gap }) => t + (gap ? ' ' : '') + node.nodeValue, '')
      if (all.trim()) text.parts.push({ index, text: all, from, to: before / whole })
      // The page stays usable meanwhile.
      if (performance.now() - since > 12) {
        await pause()
        since = performance.now()
      }
    }
    keep(book.id, text)
    return text
  } finally {
    parsed.destroy?.()
  }
}

/** The address of a place found in the text, to open the book at. */
export async function cfiOf(book: Book, index: number, { at, end }: Span): Promise<string> {
  const parsed = await parseBook(book)
  try {
    const section = parsed.sections[index]!
    const doc = await section.createDocument!()
    const range = doc.createRange()
    let begun = false
    let sum = 0
    // A match begins and ends with a letter, never with the space of a gap.
    for (const { node, gap } of pieces(doc)) {
      if (gap) sum++
      const next = sum + node.nodeValue!.length
      if (!begun && at < next) {
        range.setStart(node, at - sum)
        begun = true
      }
      if (begun && end <= next) {
        range.setEnd(node, end - sum)
        return CFI.joinIndir(section.cfi ?? CFI.fake.fromIndex(index), CFI.fromRange(range, undefined)) as string
      }
      sum = next
    }
    throw new Error('The place is not in the book any more')
  } finally {
    parsed.destroy?.()
  }
}
