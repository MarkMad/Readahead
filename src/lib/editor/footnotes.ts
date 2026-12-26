// Footnotes of an EPUB's chapters (BookEditor). A note is written as "PDF to EPUB" writes it: a marker in the text and
// an <aside> at the end of the chapter, each a link to the other. The notes a book has are read as they come: beside the
// text or in files of their own, with the number before the words or in a title over them. Only a note's words are
// changed; its number, its links and the elements around it stay.
//
// The same code works on the page being edited (an HTML document) and on another chapter's code (an XML one).

const XHTML = 'http://www.w3.org/1999/xhtml'
const EPUB = 'http://www.idpf.org/2007/ops'
const XML_NS = 'http://www.w3.org/XML/1998/namespace'

const NUMBER = /\d{1,4}/
const LABEL = /^[[(]?(?:\d{1,4}|[*†‡§]+)[\])]?[.):]?$/
const BACK = /^(?:↑|↩\ufe0e?|↵|⏎|←|\^)$/
const LEAF = 'p, li, dd, dt, h1, h2, h3, h4, h5, h6, td, th, figcaption'
const BLOCKS = `${LEAF}, div, section, article, aside, blockquote, ul, ol, dl, table, pre, figure, hr`
/** What a note's words may hold to be changed in the dialog; a note with more (a picture, a table) is changed in its place. */
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'del', 'dfn', 'em', 'i', 'ins', 'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'u', 'var', 'wbr'])

const nameOf = (el: Element) => el.localName.toLowerCase()
const textOf = (n: Node) => (n.textContent ?? '').replace(/\s+/g, ' ').trim()
const says = (el: Element, what: RegExp) => what.test(`${el.getAttribute('epub:type') ?? ''} ${el.getAttribute('role') ?? ''}`)
const isElement = (n: Node | null | undefined): n is Element => n?.nodeType === Node.ELEMENT_NODE
const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

function make(doc: Document, name: string, attrs: Record<string, string> = {}): Element {
  const el = doc.createElementNS(XHTML, name)
  for (const [k, v] of Object.entries(attrs)) setAttr(el, k, v)
  return el
}
function setAttr(el: Element, name: string, value: string) {
  const ns = el.ownerDocument.contentType === 'text/html' ? null : name.startsWith('epub:') ? EPUB : name.startsWith('xml:') ? XML_NS : null
  if (ns) el.setAttributeNS(ns, name, value)
  else el.setAttribute(name, value)
}

// ---- finding ------------------------------------------------------------------------------------------------------

/** The note an id is on: the element itself, or what holds it when the id is on an anchor or a number in the note. */
export function noteAt(doc: Document, id: string): Element | null {
  const el = id ? doc.getElementById(id) : null
  if (!el || el === doc.body) return null
  const whole = el.closest('aside, [role~="doc-footnote"], [role~="doc-endnote"]')
  if (whole) return whole
  if (el.matches(LEAF) || el.querySelector(BLOCKS)) return el
  return el.matches(BLOCKS) ? el : el.closest(LEAF)
}

/** Whether this link leads from the text to a note, by what it is and how it looks; where it goes is not looked at. */
function looksLikeMarker(a: Element): boolean {
  if (!/#./.test(a.getAttribute('href') ?? '') || says(a, /backlink/)) return false
  if (says(a, /noteref/)) return true
  if (!LABEL.test(textOf(a))) return false
  // First in its paragraph it is a note's own number, or a line in a list of pages.
  const block = a.closest(LEAF)
  if (!block) return false
  const before = a.ownerDocument.createRange()
  before.setStart(block, 0)
  before.setEndBefore(a)
  return !!before.toString().trim()
}

/** Whether a click on this link goes where it leads: a marker, or a note's number or arrow, which lead to each other. */
export const isJump = (a: Element): boolean =>
  /#./.test(a.getAttribute('href') ?? '') && (says(a, /noteref|backlink/) || LABEL.test(textOf(a)) || BACK.test(textOf(a)))

/** Where a note's words start, as a place in its text. */
export function wordsStart(note: Element): [Text, number] | null {
  // Looked for in a copy, as looking parts its texts.
  const copy = note.cloneNode(true) as Element
  const first = paragraphsOf(copy)?.[0]
  const words = first && wordsOf(first, true, false)[0]
  let at = 0
  if (words) {
    const before = copy.ownerDocument.createRange()
    before.setStart(copy, 0)
    before.setEndBefore(words)
    at = before.toString().length
  }
  const walker = note.ownerDocument.createTreeWalker(note, NodeFilter.SHOW_TEXT)
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    if (at < t.length) return [t, at]
    at -= t.length
  }
  return null
}

/** The note in this same chapter that a link leads to. A note is after its marker: a link up the page leads back. */
function noteHere(a: Element): Element | null {
  const href = a.getAttribute('href') ?? ''
  if (!href.startsWith('#') || !looksLikeMarker(a)) return null
  const note = noteAt(a.ownerDocument, decode(href.slice(1)))
  return note && !note.contains(a) && follows(a, note) ? note : null
}
function decode(id: string): string {
  try {
    return decodeURIComponent(id)
  } catch {
    return id
  }
}

/** The marker the cursor is in, or right after. */
export function markerAt(range: Range | null, body: HTMLElement): Element | null {
  if (!range) return null
  const node = range.startContainer
  const el = isElement(node) ? node : node.parentElement
  let a = el?.closest('a[href]') ?? null
  if (!a && range.collapsed) {
    const before = isElement(node) ? node.childNodes[range.startOffset - 1] : range.startOffset === 0 ? node.previousSibling : null
    if (isElement(before)) a = before.matches('a[href]') ? before : (before.lastElementChild?.matches('a[href]') && textOf(before) === textOf(before.lastElementChild) ? before.lastElementChild : null)
  }
  return a && body.contains(a) && looksLikeMarker(a) ? a : null
}

/** Whether the cursor is in a note of this chapter, where another cannot go. */
export function inNote(range: Range, body: HTMLElement): boolean {
  const node = range.startContainer
  const el = isElement(node) ? node : node.parentElement
  return !!el?.closest('aside, [role~="doc-footnote"], [role~="doc-endnote"]') || notesOf(body).some((n) => n.note.contains(node))
}

interface Numbered {
  a: Element
  note: Element
  n: number
}
/** The chapter's numbered markers whose notes are in it, in order. */
function notesOf(body: HTMLElement): Numbered[] {
  return Array.from(body.querySelectorAll('a[href^="#"]')).flatMap((a) => {
    const n = Number(NUMBER.exec(textOf(a))?.[0] ?? NaN)
    const note = Number.isNaN(n) ? null : noteHere(a)
    return note ? [{ a, note, n }] : []
  })
}
/** Whether they are numbered one after another (from any number), a note marked twice having one number. */
function inTurn(list: Numbered[]): boolean {
  const seen = new Map<Element, number>()
  for (const { note, n } of list) {
    if (seen.has(note) ? seen.get(note) !== n : seen.size && n !== list[0]!.n + seen.size) return false
    seen.set(note, n)
  }
  return true
}

// ---- a note's words -----------------------------------------------------------------------------------------------

/** The paragraphs of a note, without a title that is only its number; null if it holds more than words. */
function paragraphsOf(note: Element): Element[] | null {
  const inner = Array.from(note.querySelectorAll(BLOCKS))
  let blocks = inner.length ? inner.filter((el) => !el.querySelector(BLOCKS)) : [note]
  // Words straight in an element that has paragraphs too would be missed.
  for (const el of [note, ...inner]) {
    if (!blocks.includes(el) && Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim())) return null
  }
  if (blocks.length > 1 && LABEL.test(textOf(blocks[0]!))) blocks = blocks.slice(1)
  if (blocks.length > 40) return null
  const plain = (el: Element) => !el.matches('hr, pre, td, th') && Array.from(el.querySelectorAll('*')).every((x) => x.namespaceURI === XHTML && INLINE.has(nameOf(x)))
  return blocks.every(plain) ? blocks : null
}

/** The words of a paragraph: its nodes without the number they start with and the arrow back they end with. */
function wordsOf(p: Element, first: boolean, last: boolean): ChildNode[] {
  let nodes = Array.from(p.childNodes)
  const blank = (n: Node) => n.nodeType === Node.COMMENT_NODE || (n.nodeType === Node.TEXT_NODE && !n.nodeValue?.trim())
  if (first) {
    let i = 0
    while (i < nodes.length && blank(nodes[i]!)) i++
    const n = nodes[i]
    if (isElement(n) && (says(n, /backlink/) || (LABEL.test(textOf(n)) && (n.matches('a, sup') || !!n.querySelector('a'))))) {
      i++
      // What parts the number from the words: ". ", ") ", a space.
      const after = nodes[i]
      const gap = after?.nodeType === Node.TEXT_NODE ? /^[.):\]]?\s*/.exec(after.nodeValue ?? '')![0].length : 0
      nodes = nodes.slice(i)
      if (gap) nodes.splice(0, 1, ...cut(after as Text, gap))
    } else if (n?.nodeType === Node.TEXT_NODE) {
      const gap = /^\s*(?:[[(]\d{1,4}[\])]|\d{1,4}[.)]|[*†‡§]+)\s*/.exec(n.nodeValue ?? '')?.[0].length ?? 0
      nodes = nodes.slice(i)
      if (gap) nodes.splice(0, 1, ...cut(n as Text, gap))
    }
  }
  if (last) {
    let i = nodes.length
    while (i > 0 && blank(nodes[i - 1]!)) i--
    const n = nodes[i - 1]
    if (isElement(n) && n.matches('a, sup, span') && BACK.test(textOf(n))) {
      nodes = nodes.slice(0, i - 1)
      while (nodes.length && blank(nodes[nodes.length - 1]!)) nodes.pop()
      // The space before the arrow is the arrow's.
      const end = nodes[nodes.length - 1]
      const text = end?.nodeType === Node.TEXT_NODE ? (end.nodeValue ?? '') : ''
      if (text !== text.trimEnd()) (end as Text).splitText(text.trimEnd().length)
    }
  }
  return nodes
}
/** Part a text in two, and give the second part when there is something in it. */
function cut(text: Text, at: number): ChildNode[] {
  const rest = text.splitText(at)
  return rest.length ? [rest] : []
}

/** The number a note goes by, for the dialog's title. */
export const labelOf = (a: Element) => textOf(a).replace(/^[[(]|[\])]$/g, '')

/**
 * A note's paragraphs as HTML of the app's own to edit; null if it has more in it than words. Attributes go along as
 * data: nothing a book writes in them works here.
 */
export function readNote(note: Element, into: Document): HTMLElement[] | null {
  const copy = note.cloneNode(true) as Element
  const blocks = paragraphsOf(copy)
  if (!blocks) return null
  const show = (n: Node): Node[] => {
    if (n.nodeType === Node.TEXT_NODE) return [into.createTextNode((n.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' '))]
    if (!isElement(n)) return []
    const el = into.createElement(nameOf(n))
    el.dataset.was = JSON.stringify(Array.from(n.attributes).filter((a) => a.name !== 'xmlns' && !a.name.startsWith('xmlns:')).map((a) => [a.name, a.value]))
    el.append(...Array.from(n.childNodes).flatMap(show))
    return [el]
  }
  return blocks.map((b, i) => {
    const p = into.createElement('p')
    p.append(...wordsOf(b, i === 0, i === blocks.length - 1).flatMap(show))
    if (!p.firstChild) p.append(into.createElement('br'))
    return p
  })
}

/** What was typed, as paragraphs for `doc`; empty ones left out. */
export function typedParagraphs(box: HTMLElement, doc: Document): Node[][] {
  const out: Node[][] = []
  let line: Node[] | null = null
  const keep = (n: Node): Node[] => {
    if (n.nodeType === Node.TEXT_NODE) return n.nodeValue ? [doc.createTextNode(n.nodeValue)] : []
    if (!isElement(n)) return []
    const was = (n as HTMLElement).dataset.was
    const inner = () => Array.from(n.childNodes).flatMap(keep)
    let name = nameOf(n)
    if (was == null) name = { b: 'strong', i: 'em', strike: 's' }[name] ?? name
    const href = was == null && name === 'a' ? (n.getAttribute('href') ?? '') : ''
    if (!INLINE.has(name) || (was == null && (name === 'span' || (name === 'a' && !/^(https?|mailto):/i.test(href))))) return inner()
    const el = make(doc, name, was == null ? (href ? { href } : {}) : Object.fromEntries(JSON.parse(was) as [string, string][]))
    el.append(...inner())
    return [el]
  }
  const walk = (parent: Node) => {
    for (const n of Array.from(parent.childNodes)) {
      if (isElement(n) && n.matches(BLOCKS)) {
        line = null
        walk(n)
        line = null
      } else {
        if (!line) out.push((line = []))
        line.push(...keep(n))
      }
    }
  }
  walk(box)
  for (const p of out) while (p.length && isElement(p[p.length - 1]) && nameOf(p[p.length - 1] as Element) === 'br') p.pop()
  return out.filter((p) => p.some((n) => textOf(n)))
}

/** Put the words in the note. Its paragraphs keep what they are; more are made like the last one, or fewer left. */
export function writeNote(note: Element, words: Node[][]): boolean {
  const blocks = paragraphsOf(note)
  if (!blocks?.length || !words.length) return false
  const doc = note.ownerDocument
  // A note that is one paragraph stays one: the next words go on a new line of it.
  if (blocks[0] === note) words = [words.flatMap((p, i) => (i ? [make(doc, 'br'), ...p] : p))]
  const old = blocks.map((b, i) => wordsOf(b, i === 0, i === blocks.length - 1))
  // Where the arrow back at the end is: it stays at the end.
  const lastOld = old[old.length - 1]!
  const lastBlock = blocks[blocks.length - 1]!
  const tail = lastOld.length ? Array.from(lastBlock.childNodes).slice(Array.from(lastBlock.childNodes).indexOf(lastOld[lastOld.length - 1]!) + 1) : []
  const put = blocks.slice(0, words.length)
  put.forEach((b, i) => {
    const nodes = old[i]!
    const next = nodes.length ? nodes[nodes.length - 1]!.nextSibling : null
    for (const n of nodes) n.remove()
    for (const n of words[i]!) b.insertBefore(n, next)
  })
  let end = put[put.length - 1]!
  for (const extra of words.slice(put.length)) {
    const p = end.cloneNode(false) as Element
    p.removeAttribute('id')
    p.append(...extra)
    end.after(p)
    end = p
  }
  for (const b of blocks.slice(words.length)) b.remove()
  if (tail.length && end !== lastBlock) end.append(...tail)
  return true
}

// ---- adding, taking away, numbering -------------------------------------------------------------------------------

/** Write `n` for the first number in `el`, as far as `end` (a node after it, or in it). */
function setNumber(el: Node, n: number, end: Node | null = null) {
  const walker = el.ownerDocument!.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let t = walker.nextNode(); t && t !== end && !end?.contains(t); t = walker.nextNode()) {
    if (!NUMBER.test(t.nodeValue ?? '')) continue
    const next = t.nodeValue!.replace(NUMBER, String(n))
    if (next !== t.nodeValue) t.nodeValue = next
    return
  }
}

/** Number the notes one after another, in the text and in the notes themselves. */
function renumber(body: HTMLElement, start: number) {
  const numbers = new Map<Element, number>()
  for (const { a, note } of notesOf(body)) {
    let n = numbers.get(note)
    if (n == null) {
      numbers.set(note, (n = start + numbers.size))
      // The note's own number is what is before its words; without words that can be told apart, it is left alone.
      const first = paragraphsOf(note)?.[0]
      const words = first && wordsOf(first, true, false)[0]
      if (words) setNumber(note, n, words)
      note.normalize()
    }
    setNumber(a, n)
  }
}

/** Add a note with its marker at the end of `range`. Says the marker, or null if it cannot go there. */
export function addNote(body: HTMLElement, range: Range, words: Node[][], epub3: boolean): Element | null {
  if (!words.length || inNote(range, body)) return null
  const doc = body.ownerDocument
  const old = notesOf(body)
  const turn = inTurn(old)
  const start = old[0]?.n ?? 1
  const n = turn ? start : Math.max(...old.map((o) => o.n)) + 1

  const at = range.cloneRange()
  at.collapse(false)
  const link = (isElement(at.startContainer) ? at.startContainer : at.startContainer.parentElement)?.closest('a')
  if (link && body.contains(link)) {
    at.setStartAfter(link)
    at.collapse(true)
  }
  let k = 1
  while (doc.getElementById(`n${k}`) || doc.getElementById(`r${k}`)) k++

  // A marker like the chapter's others ("[3]", with a class), or a raised number.
  const like = old.filter((o) => follows(o.a, at.startContainer)).pop() ?? old[0]
  let a: Element
  if (like) {
    a = like.a.cloneNode(true) as Element
    for (const el of [a, ...Array.from(a.querySelectorAll('*'))]) el.removeAttribute('id')
  } else {
    a = make(doc, 'a', epub3 ? { 'epub:type': 'noteref', role: 'doc-noteref' } : {})
    const sup = make(doc, 'sup')
    sup.textContent = '1'
    a.append(sup)
  }
  a.setAttribute('id', `r${k}`)
  a.setAttribute('href', `#n${k}`)
  setNumber(a, n)
  // An id by itself is not a sign that it came from the book.
  for (const el of [a, ...Array.from(a.querySelectorAll('*'))]) for (const d of ['data-p', 'data-p-empty', 'data-ra-href']) el.removeAttribute(d)
  at.insertNode(a)
  if (a.parentElement === body) {
    const p = make(doc, 'p')
    a.replaceWith(p)
    p.append(a)
  }
  // Parting a text at its end leaves an empty one.
  for (const side of [a.previousSibling, a.nextSibling]) if (side?.nodeType === Node.TEXT_NODE && !side.nodeValue) side.remove()

  // The note goes where its marker is among the others.
  const next = old.find((o) => follows(a, o.a))
  const beside = next?.note ?? old[old.length - 1]?.note
  const back = make(doc, 'a', epub3 ? { role: 'doc-backlink', href: `#r${k}` } : { href: `#r${k}` })
  let note: Element
  if (beside?.matches('li')) {
    // Notes in a list have the list's numbers.
    note = make(doc, 'li', { id: `n${k}` })
    back.textContent = '↩'
    words.forEach((w, i) => {
      const p = make(doc, 'p')
      p.append(...w, ...(i === words.length - 1 ? [doc.createTextNode(' '), back] : []))
      note.append(p)
    })
  } else {
    note = epub3 ? make(doc, 'aside', { 'epub:type': 'footnote', role: 'doc-footnote', id: `n${k}` }) : make(doc, 'div', { class: 'footnote', id: `n${k}` })
    back.textContent = String(n)
    words.forEach((w, i) => {
      const p = make(doc, 'p')
      p.append(...(i ? [] : [back, doc.createTextNode(' ')]), ...w)
      note.append(p)
    })
  }
  if (next) next.note.before(note)
  else if (beside) beside.after(note)
  else body.append(note)
  if (turn) renumber(body, start)
  return a
}

/** Take a note of this chapter away, with every marker of it. */
export function removeNote(body: HTMLElement, a: Element): boolean {
  const note = noteHere(a)
  if (!note) return false
  const old = notesOf(body)
  const turn = inTurn(old)
  for (const m of Array.from(body.querySelectorAll('a[href^="#"]'))) {
    if (m !== a && noteHere(m) !== note) continue
    // A <sup> or the like with nothing but the marker goes with it.
    const parent = m.parentElement
    m.remove()
    if (parent?.matches('sup, span, small') && !parent.childNodes.length) parent.remove()
  }
  const holder = note.parentElement
  note.remove()
  // So does what held only the notes.
  if (holder && holder !== body && holder.matches('ol, ul, aside, div, section') && !textOf(holder) && !holder.querySelector('img, svg')) holder.remove()
  if (turn && old.length) renumber(body, old[0]!.n)
  return true
}

/** The note in this chapter that a marker is for. */
export const noteOf = noteHere
