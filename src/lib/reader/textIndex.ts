/** Counting the letters of a chapter, to tell how much of it is left. Runs of white space count as one letter. */

interface TextIndex {
  /** Letters in the whole chapter. */
  total: number
  /** Letters before each element and piece of text. */
  before: Map<Node, number>
}

const indexes = new WeakMap<Document, TextIndex>()

export const letters = (text: string) => (text.trim() ? text.replace(/\s+/g, ' ').length : 0)

/** Writing without spaces between its words. */
const UNSPACED = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u
let segmenter: Intl.Segmenter | undefined

/** How many words there are in `text`. */
export function wordCount(text: string): number {
  if (!UNSPACED.test(text) || typeof Intl.Segmenter !== 'function') return text.match(/\S*[\p{L}\p{N}]\S*/gu)?.length ?? 0
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' })
  let n = 0
  for (const part of segmenter.segment(text)) if (part.isWordLike) n++
  return n
}

const root = (doc: Document) => doc.body ?? doc.documentElement

function build(doc: Document): TextIndex {
  const before = new Map<Node, number>([[root(doc), 0]])
  let total = 0
  const walker = doc.createTreeWalker(root(doc), NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
    /^(script|style)$/i.test(node.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  )
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    before.set(node, total)
    if (node.nodeType === Node.TEXT_NODE) total += letters((node as Text).data)
  }
  const index = { total, before }
  // A PDF page's text comes a moment after the page: until it has, count again.
  if (total) indexes.set(doc, index)
  return index
}

const indexOf = (doc: Document) => indexes.get(doc) ?? build(doc)

/** Letters in the whole chapter. */
export const lettersIn = (doc: Document) => indexOf(doc).total

/** Letters before a place in the chapter, given as in a Range. */
export function lettersBefore(doc: Document, node: Node, offset = 0): number {
  if (node.nodeType !== Node.TEXT_NODE && offset > 0) {
    // Between two children, or after the last: before whatever comes next.
    let next: Node | null = node.childNodes[offset] ?? null
    for (let n: Node | null = node; !next && n && n !== root(doc); n = n.parentNode) next = n.nextSibling
    return next ? lettersBefore(doc, next) : lettersIn(doc)
  }
  // The page's footnotes split and join pieces of text (footnoteSpace.ts): a piece not seen before means counting again.
  let { before } = indexOf(doc)
  if (!before.has(node) && root(doc).contains(node)) before = build(doc).before
  const at = before.get(node) ?? 0
  return node.nodeType === Node.TEXT_NODE ? at + letters((node as Text).data.slice(0, offset)) : at
}
