import { relativePath, resolvePath } from './bookFiles'

// WYSIWYG Book View helpers for EPUB chapters (BookEditor): formatting commands, selection state,
// paste sanitization, in-chapter find/replace, chapter splitting, and clean XHTML round-trip
// serialization that keeps the file's original <head>, namespaces, and relative asset links intact.

export type BlockTag = 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'blockquote' | 'pre'
export type AlignKind = 'left' | 'center' | 'right' | 'justify' | ''
export type InlineKind = 'bold' | 'italic' | 'underline' | 'strike' | 'sup' | 'sub' | 'clear'

export interface FormatState {
  block: BlockTag
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  sup: boolean
  sub: boolean
  align: AlignKind
  ul: boolean
  ol: boolean
  inLink: boolean
  linkHref: string
}

export const EMPTY_FORMAT: FormatState = {
  block: 'p',
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  sup: false,
  sub: false,
  align: '',
  ul: false,
  ol: false,
  inLink: false,
  linkHref: '',
}

const XHTML = 'http://www.w3.org/1999/xhtml'
const SVG = 'http://www.w3.org/2000/svg'
const XLINK = 'http://www.w3.org/1999/xlink'
const EPUB = 'http://www.idpf.org/2007/ops'
const XML_NS = 'http://www.w3.org/XML/1998/namespace'
const XMLNS = 'http://www.w3.org/2000/xmlns/'

const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'li', 'div', 'section', 'article', 'aside', 'header', 'footer', 'figure', 'figcaption', 'table', 'ul', 'ol', 'hr', 'dt', 'dd'])
const CONTAINER_BLOCKS = new Set(['blockquote', 'div', 'section', 'article', 'aside', 'header', 'footer', 'figure', 'ul', 'ol', 'dl', 'table', 'thead', 'tbody', 'tfoot', 'tr'])
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
const XML_NAME = /^[A-Za-z_][\w.:-]*$/

/** Ensure the Book View iframe document uses clean semantic tags (<p>, <b>/<i> -> normalized on save). */
export function prepareBookView(doc: Document) {
  if (!doc.body) return
  doc.body.setAttribute('contenteditable', 'true')
  doc.body.setAttribute('spellcheck', 'true')
  try {
    doc.execCommand('defaultParagraphSeparator', false, 'p')
    doc.execCommand('styleWithCSS', false, 'false')
  } catch {
    /* some engines reject execCommand before focus; retried on first command */
  }
}

/** Save a clone of the current selection range inside `doc`, if it lies inside `doc.body`. */
export function saveRange(doc: Document): Range | null {
  const sel = doc.getSelection()
  if (!sel || !sel.rangeCount || !doc.body) return null
  const range = sel.getRangeAt(0)
  return doc.body.contains(range.commonAncestorContainer) ? range.cloneRange() : null
}

/** Restore a previously saved range inside `doc` and focus the body. */
export function restoreRange(doc: Document, range: Range | null): boolean {
  if (!doc.body) return false
  doc.body.focus({ preventScroll: true })
  if (!range || !doc.body.contains(range.startContainer) || !doc.body.contains(range.endContainer)) return false
  const sel = doc.getSelection()
  if (!sel) return false
  sel.removeAllRanges()
  sel.addRange(range)
  return true
}

/**
 * Call before an edit; what it returns, after. When the browser joins blocks it writes how the words looked into their
 * `style`, so that they look the same in their new place: they are to look as the book's styles say there.
 */
export function keepStyles(doc: Document): () => void {
  if (!doc.body) return () => {}
  const before = new Map<Element | string, string>()
  for (const el of Array.from(doc.body.querySelectorAll('[style]'))) {
    const style = el.getAttribute('style') ?? ''
    before.set(el, style)
    // Joining may copy an element: the copy has its place too.
    const place = el.getAttribute('data-p')
    if (place) before.set(place, style)
  }
  return () => {
    const sel = doc.getSelection()
    const was = sel?.rangeCount ? sel.getRangeAt(0) : null
    const at = was && { start: was.startContainer, so: was.startOffset, end: was.endContainer, eo: was.endOffset }
    let moved = false
    for (const el of Array.from(doc.body.querySelectorAll('[style]'))) {
      const style = before.get(el) ?? before.get(el.getAttribute('data-p') ?? '')
      if (style != null) {
        if (el.getAttribute('style') !== style) el.setAttribute('style', style)
      } else if (el.localName === 'span' && !el.hasAttribute('data-p')) {
        unwrapElement(el)
        moved = true
      } else el.removeAttribute('style')
    }
    if (moved && sel && at?.start.isConnected && at.end.isConnected) sel.setBaseAndExtent(at.start, at.so, at.end, at.eo)
  }
}

/** A paragraph parted in two leaves its id with the first half: a link has one place to go. */
export function dropCopiedIds(doc: Document) {
  const seen = new Set<string>()
  for (const el of Array.from(doc.body.querySelectorAll('[id][data-p]'))) {
    const key = `${el.getAttribute('data-p')} ${el.id}`
    if (seen.has(key)) el.removeAttribute('id')
    else seen.add(key)
  }
}

/** A selection as places in the body, which hold when its nodes are replaced by equal ones. */
interface Spot {
  start: number[]
  so: number
  end: number[]
  eo: number
}

/**
 * Undo and redo for the Book View. The browser's own knows only typing and its own commands: after an alignment, a scene
 * break or a replacement it put words back in the wrong place. This one keeps the page as it was at each step.
 */
export class BookHistory {
  private steps: { body: HTMLElement; before: Spot | null; after: Spot | null }[]
  private at = 0
  private group = ''
  private groupStart = 0
  private last = 0
  private before: Spot | null = null
  private after: Spot | null = null

  constructor(private doc: Document) {
    this.steps = [{ body: doc.body.cloneNode(true) as HTMLElement, before: null, after: null }]
  }

  /** Before a change. Changes of one `group` (typing) in quick succession are one step. */
  begin(group = '') {
    const now = Date.now()
    const goesOn = !!group && group === this.group && now - this.last < 900 && now - this.groupStart < 6000
    this.last = now
    if (goesOn) return
    this.commit()
    this.before = this.spot()
    this.after = null
    this.group = group
    this.groupStart = now
  }

  /** After a change. */
  done() {
    this.after = this.spot()
  }

  private commit() {
    this.group = ''
    const body = this.doc.body
    if (body.isEqualNode(this.steps[this.at]!.body)) return
    this.steps.length = this.at + 1
    this.steps.push({ body: body.cloneNode(true) as HTMLElement, before: this.before, after: this.after })
    // A very long chapter keeps fewer steps, for the memory they take.
    const most = Math.max(20, Math.min(200, Math.round(2e7 / ((body.textContent?.length ?? 0) + 1))))
    if (this.steps.length > most) this.steps.shift()
    this.at = this.steps.length - 1
  }

  undo(): boolean {
    this.commit()
    if (!this.at) return false
    const { before } = this.steps[this.at--]!
    this.show(before)
    return true
  }

  redo(): boolean {
    this.commit()
    if (this.at + 1 >= this.steps.length) return false
    this.at++
    this.show(this.steps[this.at]!.after)
    return true
  }

  /** Make the page what it was at this step, touching only the blocks that differ, so the rest stays put. */
  private show(spot: Spot | null) {
    const body = this.doc.body
    const from = Array.from(body.childNodes)
    const to = Array.from(this.steps[this.at]!.body.childNodes)
    let start = 0
    while (start < from.length && start < to.length && from[start]!.isEqualNode(to[start]!)) start++
    let end = 0
    while (end < from.length - start && end < to.length - start && from[from.length - 1 - end]!.isEqualNode(to[to.length - 1 - end]!)) end++
    for (const n of from.slice(start, from.length - end)) n.remove()
    const next = from[from.length - end] ?? null
    for (const n of to.slice(start, to.length - end)) body.insertBefore(n.cloneNode(true), next)

    const a = spot && resolveNodePath(body, spot.start)
    const b = spot && resolveNodePath(body, spot.end)
    if (!spot || !a || !b) return
    const len = (n: Node) => (n.nodeType === Node.TEXT_NODE ? (n.nodeValue ?? '').length : n.childNodes.length)
    this.doc.getSelection()?.setBaseAndExtent(a, Math.min(spot.so, len(a)), b, Math.min(spot.eo, len(b)))
    ;(a.nodeType === Node.ELEMENT_NODE && a !== body ? (a as Element) : a.parentElement)?.scrollIntoView({ block: 'nearest' })
  }

  private spot(): Spot | null {
    const range = saveRange(this.doc)
    const start = range && nodePath(this.doc.body, range.startContainer)
    const end = range && nodePath(this.doc.body, range.endContainer)
    return start && end ? { start, so: range.startOffset, end, eo: range.endOffset } : null
  }
}

function closestElement(node: Node | null, stop: Node): Element | null {
  let cur: Node | null = node
  while (cur && cur !== stop) {
    if (cur.nodeType === Node.ELEMENT_NODE) return cur as Element
    cur = cur.parentNode
  }
  return null
}

function ancestorMatching(node: Node | null, stop: Node, test: (el: Element) => boolean): Element | null {
  let cur = closestElement(node, stop)
  while (cur && cur !== stop) {
    if (test(cur)) return cur
    cur = cur.parentElement
  }
  return null
}

/** Inspect the selection in `doc` to drive active states on the Book View toolbar. */
export function readFormat(doc: Document): FormatState {
  if (!doc.body) return { ...EMPTY_FORMAT }
  const sel = doc.getSelection()
  const anchor = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null
  if (!anchor || !doc.body.contains(anchor)) return { ...EMPTY_FORMAT }

  const state = (cmd: string) => {
    try {
      return doc.queryCommandState(cmd)
    } catch {
      return false
    }
  }

  let block: BlockTag = 'p'
  const blockEl = ancestorMatching(anchor, doc.body, (el) => /^(p|h[1-4]|blockquote|pre)$/i.test(el.localName))
  if (blockEl) {
    const tag = blockEl.localName.toLowerCase()
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'blockquote' || tag === 'pre' || tag === 'p') block = tag
  }

  const alignEl = ancestorMatching(anchor, doc.body, (el) => BLOCK_TAGS.has(el.localName.toLowerCase())) as HTMLElement | null
  let align: AlignKind = ''
  const rawAlign = (alignEl?.style.textAlign || '').toLowerCase()
  if (rawAlign === 'left' || rawAlign === 'start') align = 'left'
  else if (rawAlign === 'center') align = 'center'
  else if (rawAlign === 'right' || rawAlign === 'end') align = 'right'
  else if (rawAlign === 'justify') align = 'justify'

  const linkEl = ancestorMatching(anchor, doc.body, (el) => el.localName.toLowerCase() === 'a')
  const linkHref = linkEl ? (linkEl.getAttribute('data-ra-href') ?? linkEl.getAttribute('href') ?? '') : ''

  return {
    block,
    bold: state('bold') || !!ancestorMatching(anchor, doc.body, (el) => /^(strong|b)$/i.test(el.localName)),
    italic: state('italic') || !!ancestorMatching(anchor, doc.body, (el) => /^(em|i)$/i.test(el.localName)),
    underline: state('underline') || !!ancestorMatching(anchor, doc.body, (el) => el.localName.toLowerCase() === 'u'),
    strike: state('strikeThrough') || !!ancestorMatching(anchor, doc.body, (el) => /^(s|del|strike)$/i.test(el.localName)),
    sup: state('superscript') || !!ancestorMatching(anchor, doc.body, (el) => el.localName.toLowerCase() === 'sup'),
    sub: state('subscript') || !!ancestorMatching(anchor, doc.body, (el) => el.localName.toLowerCase() === 'sub'),
    align,
    ul: state('insertUnorderedList') || !!ancestorMatching(anchor, doc.body, (el) => el.localName.toLowerCase() === 'ul'),
    ol: state('insertOrderedList') || !!ancestorMatching(anchor, doc.body, (el) => el.localName.toLowerCase() === 'ol'),
    inLink: !!linkEl,
    linkHref,
  }
}

/** Apply an inline formatting command inside the Book View iframe. */
export function applyInline(doc: Document, kind: InlineKind) {
  if (!doc.body) return
  doc.body.focus({ preventScroll: true })
  try {
    doc.execCommand('styleWithCSS', false, 'false')
  } catch {
    /* ignored */
  }
  const map: Record<InlineKind, string> = {
    bold: 'bold',
    italic: 'italic',
    underline: 'underline',
    strike: 'strikeThrough',
    sup: 'superscript',
    sub: 'subscript',
    clear: 'removeFormat',
  }
  doc.execCommand(map[kind], false)
  if (kind === 'clear') {
    // Also remove alignment inline style on the current block so "Clear formatting" feels complete.
    const sel = doc.getSelection()
    const el = sel?.rangeCount ? (ancestorMatching(sel.getRangeAt(0).startContainer, doc.body, (e) => BLOCK_TAGS.has(e.localName.toLowerCase())) as HTMLElement | null) : null
    if (el) {
      el.style.removeProperty('text-align')
      if (!el.getAttribute('style')?.trim()) el.removeAttribute('style')
    }
  }
}

/** Change the block element around the cursor/selection (Paragraph, H1–H4, Blockquote, Preformatted). */
export function applyBlock(doc: Document, tag: BlockTag) {
  if (!doc.body) return
  doc.body.focus({ preventScroll: true })
  const sel = doc.getSelection()
  const anchor = sel?.rangeCount ? sel.getRangeAt(0).startContainer : null
  const currentQuote = anchor ? ancestorMatching(anchor, doc.body, (el) => el.localName.toLowerCase() === 'blockquote') : null

  if (currentQuote && (tag === 'blockquote' || tag === 'p')) return unquote(doc, currentQuote)
  doc.execCommand('formatBlock', false, `<${tag}>`)
}

/** Take the quote away from around its paragraphs; words straight inside it become a paragraph. */
function unquote(doc: Document, quote: Element) {
  const sel = doc.getSelection()
  const was = sel?.rangeCount ? sel.getRangeAt(0) : null
  const at = was && { start: was.startContainer, so: was.startOffset, end: was.endContainer, eo: was.endOffset }
  if (hasBlockChild(quote)) quote.replaceWith(...Array.from(quote.childNodes))
  else {
    const p = doc.createElement('p')
    p.append(...Array.from(quote.childNodes))
    quote.replaceWith(p)
  }
  if (sel && at?.start.isConnected && at.end.isConnected) sel.setBaseAndExtent(at.start, at.so, at.end, at.eo)
}

/** Set or toggle XHTML-safe CSS `text-align` on every selected block element. */
export function applyAlign(doc: Document, align: Exclude<AlignKind, ''>) {
  if (!doc.body) return
  doc.body.focus({ preventScroll: true })
  const sel = doc.getSelection()
  if (!sel || !sel.rangeCount) return
  const range = sel.getRangeAt(0)
  const blocks = selectedBlocks(doc, range)
  if (!blocks.length) return
  const allSame = blocks.every((b) => b.style.textAlign.toLowerCase() === align)
  for (const b of blocks) {
    if (allSame) {
      b.style.removeProperty('text-align')
      if (!b.getAttribute('style')?.trim()) b.removeAttribute('style')
    } else {
      b.style.textAlign = align
    }
  }
}

/** Toggle a bulleted or numbered list. */
export function applyList(doc: Document, kind: 'ul' | 'ol') {
  if (!doc.body) return
  doc.body.focus({ preventScroll: true })
  doc.execCommand(kind === 'ul' ? 'insertUnorderedList' : 'insertOrderedList', false)
}

/** Insert or update an <a> link at the current selection (empty href unlinks). */
export function applyLink(doc: Document, href: string, label?: string) {
  if (!doc.body) return
  doc.body.focus({ preventScroll: true })
  const clean = href.trim()
  const sel = doc.getSelection()
  if (!sel || !sel.rangeCount) return
  const range = sel.getRangeAt(0)
  const existing = ancestorMatching(range.startContainer, doc.body, (el) => el.localName.toLowerCase() === 'a')

  if (!clean) {
    if (existing) unwrapElement(existing)
    else doc.execCommand('unlink', false)
    return
  }
  if (/^\s*javascript:/i.test(clean)) return

  if (existing) {
    existing.setAttribute('href', clean)
    existing.removeAttribute('data-ra-href')
    if (label && label.trim() && existing.textContent !== label.trim()) existing.textContent = label.trim()
    return
  }

  if (range.collapsed) {
    const a = doc.createElement('a')
    a.setAttribute('href', clean)
    a.textContent = label?.trim() || clean
    if (!doc.execCommand('insertHTML', false, a.outerHTML)) {
      range.insertNode(a)
      range.setStartAfter(a)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  } else {
    if (!doc.execCommand('createLink', false, clean)) {
      const a = doc.createElement('a')
      a.setAttribute('href', clean)
      try {
        range.surroundContents(a)
      } catch {
        const frag = range.extractContents()
        a.appendChild(frag)
        range.insertNode(a)
      }
      sel.removeAllRanges()
      const after = doc.createRange()
      after.selectNodeContents(a)
      sel.addRange(after)
    }
  }
}

/** Remove the link surrounding the cursor/selection, keeping its text. */
export function removeLink(doc: Document) {
  applyLink(doc, '')
}

/** Insert an image at the current cursor position with both its blob preview URL and original relative EPUB path. */
export function insertImage(doc: Document, relativeSrc: string, previewUrl: string, alt: string) {
  if (!doc.body) return
  doc.body.focus({ preventScroll: true })
  const sel = doc.getSelection()
  const img = doc.createElement('img')
  img.setAttribute('src', previewUrl)
  img.setAttribute('data-ra-src', relativeSrc)
  img.setAttribute('alt', alt.trim())

  if (sel && sel.rangeCount && doc.body.contains(sel.getRangeAt(0).startContainer)) {
    if (!doc.execCommand('insertHTML', false, img.outerHTML)) {
      const range = sel.getRangeAt(0)
      range.deleteContents()
      range.insertNode(img)
      range.setStartAfter(img)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  } else {
    const p = doc.createElement('p')
    p.appendChild(img)
    doc.body.appendChild(p)
    placeCaretEnd(doc, p)
  }
}

/** Insert a clean block-level <hr/> scene break without nesting it inside a <p>. */
export function insertRule(doc: Document) {
  if (!doc.body) return
  doc.body.focus({ preventScroll: true })
  const sel = doc.getSelection()
  const hr = doc.createElement('hr')
  const nextP = doc.createElement('p')
  nextP.appendChild(doc.createElement('br'))

  if (!sel || !sel.rangeCount || !doc.body.contains(sel.getRangeAt(0).startContainer)) {
    doc.body.append(hr, nextP)
    placeCaretStart(doc, nextP)
    return
  }

  const range = sel.getRangeAt(0).cloneRange()
  range.collapse(false)
  const block = splitHostBlock(range.startContainer, doc.body)
  if (!block) {
    doc.body.append(hr, nextP)
    placeCaretStart(doc, nextP)
    return
  }

  // Split the block at the cursor if there is content after it.
  // If the caret sits at the very end of an inline link, step past it so we don't clone an empty <a> into the next paragraph.
  const after = doc.createRange()
  const endLink = ancestorMatching(range.startContainer, block, (el) => el.localName.toLowerCase() === 'a')
  if (endLink && isAtEndOf(endLink, range.startContainer, range.startOffset)) after.setStartAfter(endLink)
  else after.setStart(range.startContainer, range.startOffset)
  after.setEnd(block, block.childNodes.length)
  const trailingText = after.toString().trim()
  if (trailingText || after.cloneContents().querySelector('img, svg')) {
    const tail = after.extractContents()
    const p = doc.createElement('p')
    p.appendChild(tail)
    block.after(hr, p)
    placeCaretStart(doc, p)
  } else {
    block.after(hr, nextP)
    placeCaretStart(doc, nextP)
  }
}

// ---- Paste sanitization -------------------------------------------------------------------------------------------

const ALLOWED_PASTE_TAGS = new Set([
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'strike', 'sub', 'sup', 'ul', 'ol', 'li', 'a', 'div', 'span',
])
const DROP_PASTE_TREE = new Set(['script', 'style', 'meta', 'link', 'title', 'head', 'iframe', 'object', 'embed', 'svg', 'form', 'input', 'button', 'textarea', 'select'])

/** Convert clipboard HTML or plain text into clean semantic EPUB nodes without Word/web inline junk. */
export function sanitizePaste(doc: Document, html: string, plain: string): DocumentFragment {
  const out = doc.createDocumentFragment()
  if (!html.trim()) {
    const lines = plain.replace(/\r\n?/g, '\n').split('\n')
    const put = (to: Node, from: string[]) =>
      from.forEach((line, i) => {
        if (i > 0) to.appendChild(doc.createElement('br'))
        to.appendChild(doc.createTextNode(line))
      })
    // Blank lines part paragraphs; a line break inside one stays a line break.
    const parts = plain.replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n\s*/)
    if (parts.length < 2) put(out, lines)
    else {
      for (const part of parts) {
        const p = doc.createElement('p')
        put(p, part.split('\n'))
        out.append(p)
      }
    }
    return out
  }

  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const walk = (node: Node): Node[] => {
    if (node.nodeType === Node.TEXT_NODE) return [doc.createTextNode(node.textContent ?? '')]
    if (node.nodeType !== Node.ELEMENT_NODE) return []
    const el = node as Element
    const raw = el.localName.toLowerCase()
    if (DROP_PASTE_TREE.has(raw)) return []
    const children = Array.from(el.childNodes).flatMap(walk)
    if (!ALLOWED_PASTE_TAGS.has(raw)) return children

    const tag = raw === 'b' ? 'strong' : raw === 'i' ? 'em' : raw === 'strike' ? 's' : raw === 'div' ? 'p' : raw
    if (tag === 'span') return children
    if (tag === 'br' || tag === 'hr') return [doc.createElement(tag)]
    const made = doc.createElement(tag)
    if (tag === 'a') {
      const href = el.getAttribute('href') ?? ''
      if (href && !/^\s*javascript:/i.test(href)) made.setAttribute('href', href)
      else return children
    }
    made.append(...children)
    return [made]
  }

  out.append(...Array.from(parsed.body.childNodes).flatMap(walk))
  return out
}

// ---- Clean XHTML round-trip serialization -------------------------------------------------------------------------

/**
 * Put the edited Book View `<body>` back into the chapter's original XHTML source, keeping its XML prolog,
 * DOCTYPE, `<html ...>`, `<head>`, stylesheets, and `<body ...>` attributes untouched, while normalizing
 * contenteditable output into strictly valid, clean XHTML.
 */
export function putBodyBack(originalXhtml: string, editedBody: Element): string | null {
  const doc = new DOMParser().parseFromString(originalXhtml, 'application/xml')
  if (doc.getElementsByTagName('parsererror')[0]) return null
  const body = doc.getElementsByTagName('body')[0]
  if (!body) return null
  const ns = body.namespaceURI || XHTML

  replaceBody(doc, body, cleanNodes(doc, ns, editedBody, true))
  return serializeWithProlog(doc, originalXhtml)
}

/**
 * Split an EPUB chapter at `range` inside the Book View `editedBody`.
 * Returns the updated first chapter XHTML, the new second chapter XHTML (cloning <head> and <body> attrs),
 * and a suggested title for the new chapter.
 */
export function splitBodyAtRange(
  originalXhtml: string,
  editedBody: HTMLElement,
  range: Range,
): { first: string; second: string; title: string } | null {
  if (!editedBody.contains(range.startContainer)) return null
  const baseDoc = new DOMParser().parseFromString(originalXhtml, 'application/xml')
  if (baseDoc.getElementsByTagName('parsererror')[0]) return null
  if (!baseDoc.getElementsByTagName('body')[0]) return null

  // Work on a deep clone of the live DOM so node paths match 1:1 and the visible iframe is untouched on failure.
  const scratch = editedBody.cloneNode(true) as HTMLElement
  const path = nodePath(editedBody, range.startContainer)
  const targetNode = path ? resolveNodePath(scratch, path) : null
  if (!targetNode) return null

  const splitRange = editedBody.ownerDocument.createRange()
  const safeOffset =
    targetNode.nodeType === Node.TEXT_NODE
      ? Math.min(range.startOffset, (targetNode.textContent ?? '').length)
      : Math.min(range.startOffset, targetNode.childNodes.length)

  // If the caret sits at offset 0 of a top-level block (e.g. start of <h2>Chapter 2</h2>),
  // split BEFORE that block so the whole heading moves cleanly into chapter 2 without an empty stub.
  const top = topLevelChild(targetNode, scratch)
  if (top && isAtStartOf(top, targetNode, safeOffset)) {
    splitRange.setStartBefore(top)
  } else {
    splitRange.setStart(targetNode, safeOffset)
  }
  splitRange.setEnd(scratch, scratch.childNodes.length)

  const secondBody = editedBody.ownerDocument.createElement('body')
  secondBody.appendChild(splitRange.extractContents())

  // Clean empty trailing/leading placeholder blocks created by a boundary split.
  trimEmptyEdges(scratch)
  trimEmptyEdges(secondBody)

  if (!hasMeaningfulContent(scratch) || !hasMeaningfulContent(secondBody)) return null

  const first = putBodyBack(originalXhtml, scratch)
  const secondRaw = putBodyBack(originalXhtml, secondBody)
  if (!first || !secondRaw) return null

  // Update <title> in the second chapter if it begins with a heading.
  const heading = secondBody.querySelector('h1, h2, h3, h4')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  const title = heading.slice(0, 80)
  let second = secondRaw
  if (title) {
    const sDoc = new DOMParser().parseFromString(secondRaw, 'application/xml')
    const titleEl = sDoc.getElementsByTagName('title')[0]
    if (titleEl) {
      titleEl.textContent = title
      second = serializeWithProlog(sDoc, secondRaw)
    }
  }
  return { first, second, title }
}

/** Merge `secondXhtml`'s body children onto the end of `firstXhtml`'s body. */
export function mergeChapters(firstXhtml: string, secondXhtml: string): string | null {
  const firstDoc = new DOMParser().parseFromString(firstXhtml, 'application/xml')
  const secondDoc = new DOMParser().parseFromString(secondXhtml, 'application/xml')
  if (firstDoc.getElementsByTagName('parsererror')[0] || secondDoc.getElementsByTagName('parsererror')[0]) return null
  const firstBody = firstDoc.getElementsByTagName('body')[0]
  const secondBody = secondDoc.getElementsByTagName('body')[0]
  if (!firstBody || !secondBody) return null
  for (const child of Array.from(secondBody.childNodes)) {
    firstBody.appendChild(firstDoc.importNode(child, true))
  }
  return serializeWithProlog(firstDoc, firstXhtml)
}

/** Compute the relative href from `fromPath` to `toPath` inside an EPUB (used by the Link and Image dialogs). */
export function epubHref(fromPath: string, toPath: string): string {
  return relativePath(fromPath, toPath)
    .split('/')
    .map((part) => (part === '..' || part === '.' ? part : encodeURIComponent(part)))
    .join('/')
}

/** Resolve an internal chapter href from `fromPath` back to a book file path. */
export function resolveChapterHref(fromPath: string, href: string): string | null {
  if (!href || /^[a-z][\w+.-]*:/i.test(href) || href.startsWith('#')) return null
  return resolvePath(fromPath, href)
}

// ---- In-chapter Find & Replace (Book View) ------------------------------------------------------------------------

export interface FindMatch {
  node: Text
  start: number
  end: number
}

/** Find all matches of `query` inside text nodes of `doc.body`. */
export function findInBody(doc: Document, query: string, caseSensitive = false): FindMatch[] {
  if (!doc.body || !query) return []
  const needle = caseSensitive ? query : query.toLowerCase()
  const out: FindMatch[] = []
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  let current: Node | null
  while ((current = walker.nextNode())) {
    const textNode = current as Text
    const raw = textNode.nodeValue ?? ''
    if (!raw) continue
    const hay = caseSensitive ? raw : raw.toLowerCase()
    let from = 0
    while (from <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, from)
      if (idx < 0) break
      out.push({ node: textNode, start: idx, end: idx + needle.length })
      from = idx + Math.max(1, needle.length)
    }
  }
  return out
}

/** Select and scroll a FindMatch into view inside the Book View iframe. */
export function selectMatch(doc: Document, match: FindMatch) {
  const sel = doc.getSelection()
  if (!sel) return
  const range = doc.createRange()
  range.setStart(match.node, match.start)
  range.setEnd(match.node, match.end)
  sel.removeAllRanges()
  sel.addRange(range)
  const el = match.node.parentElement
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

/** Replace a single match in place and keep selection right after the replacement. */
export function replaceMatch(doc: Document, match: FindMatch, replacement: string): boolean {
  if (!match.node.isConnected) return false
  const text = match.node.nodeValue ?? ''
  match.node.nodeValue = text.slice(0, match.start) + replacement + text.slice(match.end)
  const sel = doc.getSelection()
  if (sel) {
    const range = doc.createRange()
    range.setStart(match.node, match.start)
    range.setEnd(match.node, match.start + replacement.length)
    sel.removeAllRanges()
    sel.addRange(range)
  }
  return true
}

/** Replace all matches of `query` in `doc.body`, returning how many were replaced. */
export function replaceAllInBody(doc: Document, query: string, replacement: string, caseSensitive = false): number {
  const matches = findInBody(doc, query, caseSensitive)
  if (!matches.length) return 0
  // Process from last to first so earlier offsets in the same Text node stay valid.
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i]!
    const text = m.node.nodeValue ?? ''
    m.node.nodeValue = text.slice(0, m.start) + replacement + text.slice(m.end)
  }
  return matches.length
}

/** Count visible text matches inside an XHTML chapter's `<body>` (ignoring tags, attributes, and `<head>`). */
export function countInXhtmlText(xhtml: string, query: string, caseSensitive = false): number {
  if (!query) return 0
  const doc = new DOMParser().parseFromString(xhtml, 'application/xml')
  if (doc.getElementsByTagName('parsererror')[0]) return 0
  const body = doc.getElementsByTagName('body')[0]
  if (!body) return 0
  const needle = caseSensitive ? query : query.toLowerCase()
  let count = 0
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const raw = node.nodeValue ?? ''
    if (!raw) continue
    const hay = caseSensitive ? raw : raw.toLowerCase()
    let from = 0
    while (from <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, from)
      if (idx < 0) break
      count++
      from = idx + Math.max(1, needle.length)
    }
  }
  return count
}

/** Replace all visible text matches inside an XHTML chapter's `<body>` without touching markup, attributes, or `<head>`. */
export function replaceInXhtmlText(
  xhtml: string,
  query: string,
  replacement: string,
  caseSensitive = false,
): { text: string; count: number } {
  if (!query) return { text: xhtml, count: 0 }
  const doc = new DOMParser().parseFromString(xhtml, 'application/xml')
  if (doc.getElementsByTagName('parsererror')[0]) return { text: xhtml, count: 0 }
  const body = doc.getElementsByTagName('body')[0]
  if (!body) return { text: xhtml, count: 0 }
  const needle = caseSensitive ? query : query.toLowerCase()
  let count = 0
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const raw = node.nodeValue ?? ''
    if (!raw) continue
    const hay = caseSensitive ? raw : raw.toLowerCase()
    let out = ''
    let from = 0
    let hit = false
    while (from <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, from)
      if (idx < 0) break
      out += raw.slice(from, idx) + replacement
      from = idx + needle.length
      count++
      hit = true
    }
    if (hit) node.nodeValue = out + raw.slice(from)
  }
  if (!count) return { text: xhtml, count: 0 }
  return { text: serializeWithProlog(doc, xhtml), count }
}

/** Count words in a piece of plain text or an element's text content. */
export function countWords(text: string): number {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

// ---- Internal DOM & XHTML normalization helpers -------------------------------------------------------------------

function serializeWithProlog(doc: Document, original: string): string {
  // Line breaks as the parser gives them for the rest of the file, so a file does not end up with both kinds.
  const prolog = (/^\s*(<\?xml[^>]*\?>\s*)?(<!DOCTYPE(?:[^>[]|\[[\s\S]*?\]\s*(?=>))*>\s*)?/i.exec(original)?.[0] ?? '').replace(/\r\n?/g, '\n')
  const raw = new XMLSerializer()
    .serializeToString(doc)
    .replace(/^\s*<\?xml[^>]*\?>\s*/i, '')
    .replace(/^\s*<!DOCTYPE(?:[^>[]|\[[\s\S]*?\]\s*(?=>))*>\s*/i, '')
  return prolog + raw
}

/** Put `nodes` in the body. The chapter's own spacing is among them; only blocks an edit made get a line of their own,
 *  indented as the chapter's are, when it is written that way. */
function replaceBody(doc: Document, body: Element, nodes: Node[]) {
  const lead = body.firstChild?.nodeType === Node.TEXT_NODE ? /\n[ \t]*$/.exec(body.firstChild.nodeValue ?? '')?.[0] : undefined
  const tail = body.lastChild?.nodeType === Node.TEXT_NODE ? /\n[ \t]*$/.exec(body.lastChild.nodeValue ?? '')?.[0] : undefined
  body.replaceChildren()
  if (!nodes.some((n) => n.nodeType !== Node.TEXT_NODE || n.nodeValue?.trim())) nodes = [doc.createElementNS(body.namespaceURI || XHTML, 'p')]
  const isBlock = (n: Node | null | undefined) => n?.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((n as Element).localName.toLowerCase())
  for (const n of nodes) {
    if (lead && isBlock(n) && (!body.lastChild || isBlock(body.lastChild))) body.append(doc.createTextNode(lead))
    body.append(n)
  }
  if (tail && isBlock(body.lastChild)) body.append(doc.createTextNode(tail))
}

/** The preview's nodes as the chapter's code. What came from the chapter (it has a `data-p`) stays as the chapter has
 *  it; what an edit made is tidied into clean XHTML. */
function cleanNodes(targetDoc: Document, ns: string, parent: Element, topLevel: boolean): Node[] {
  const out: Node[] = []
  const rawChildren = Array.from(parent.childNodes)

  for (let i = 0; i < rawChildren.length; i++) {
    const child = rawChildren[i]!
    if (child.nodeType === Node.TEXT_NODE) {
      const value = child.nodeValue ?? ''
      if (!value) continue
      // Where a block was taken out, the spacing before and after it would add up.
      const prev = out[out.length - 1]
      if (topLevel && !value.trim() && prev?.nodeType === Node.TEXT_NODE && !prev.nodeValue?.trim()) continue
      out.push(targetDoc.createTextNode(parent.localName.toLowerCase() === 'style' ? originalCss(value) : value))
      continue
    }
    if (child.nodeType === Node.COMMENT_NODE) {
      out.push(targetDoc.createComment(child.nodeValue ?? ''))
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue

    const el = child as Element
    const rawTag = el.localName.toLowerCase()
    if (rawTag === 'script') continue
    const held = rawTag === 'template' ? el.getAttribute('data-ra-code') : null
    if (held) {
      const code = new DOMParser().parseFromString(held, 'application/xml')
      if (code.getElementsByTagName('parsererror')[0]) continue
      // (The namespace is the chapter's, written at its top.)
      if (code.documentElement.namespaceURI === ns) code.documentElement.removeAttribute('xmlns')
      out.push(targetDoc.importNode(code.documentElement, true))
      continue
    }

    // SVG and MathML keep their own namespace, and the case of their names.
    const foreign = !!el.namespaceURI && el.namespaceURI !== XHTML
    const own = el.hasAttribute('data-p')

    // Browser contenteditable inserts a trailing sentinel <br> inside an otherwise non-empty block; drop it unless followed by content.
    if (!foreign && !own && rawTag === 'br') {
      const hasSiblingText = rawChildren.some((n) => n !== el && ((n.nodeType === Node.TEXT_NODE && (n.nodeValue ?? '').length > 0) || n.nodeType === Node.ELEMENT_NODE))
      const isLast = i === rawChildren.length - 1
      if (isLast && hasSiblingText && parent.localName.toLowerCase() !== 'pre') continue
    }

    // Normalize obsolete/noisy tags made by an edit into clean EPUB XHTML.
    let tag = foreign ? el.localName : rawTag
    if (!foreign && !own) {
      if (tag === 'b') tag = 'strong'
      else if (tag === 'i') tag = 'em'
      else if (tag === 'strike') tag = 's'
      // (A <tbody> the chapter does not have is the HTML parser's.)
      else if (tag === 'font' || tag === 'tbody') {
        out.push(...cleanNodes(targetDoc, ns, el, topLevel))
        continue
      } else if (tag === 'div' && topLevel && el.attributes.length === 0 && !hasBlockChild(el)) {
        // Bare <div> created by contenteditable on Enter -> clean <p>.
        tag = 'p'
      }
    }

    const attrs = cleanedAttributes(el, foreign)

    // Unwrap empty-attribute <span> wrappers injected by browser editors (unless they carry class/id/style/lang/etc.).
    if (!foreign && !own && tag === 'span' && attrs.length === 0) {
      out.push(...cleanNodes(targetDoc, ns, el, topLevel))
      continue
    }

    const made = targetDoc.createElementNS(foreign ? el.namespaceURI : ns, tag)
    for (const [name, value, attrNs] of attrs) {
      try {
        if (attrNs) made.setAttributeNS(attrNs, name, value)
        else made.setAttribute(name, value)
      } catch {
        /* ignore malformed attribute names */
      }
    }

    if (!VOID_TAGS.has(rawTag) || foreign) {
      const inner = cleanNodes(targetDoc, ns, el, false)
      if (!foreign && inner.length === 0 && !el.hasAttribute('data-p-empty')) {
        // Drop empty <a> wrappers left over by contenteditable splits unless they serve as an anchor target (id/name).
        if (tag === 'a' && !attrs.some(([n]) => n === 'id' || n === 'name')) continue
        // Drop empty attribute-less inline formatting stubs created when splitting a styled word.
        if (attrs.length === 0 && /^(strong|em|b|i|u|s|sub|sup)$/.test(tag)) continue
      }
      made.append(...inner)
    }

    out.push(made)
  }
  return out
}

/** A style with the addresses the book has in it, not the preview's (see Resources.rewriteCss). */
const originalCss = (css: string) =>
  css.replace(/url\(\s*(["']?)blob:[^"')]*#ra=([^"')]*)\1\s*\)/g, (_whole, _quote, written: string) => `url(${decodeURIComponent(written)})`)

function cleanedAttributes(el: Element, foreign: boolean): [name: string, value: string, ns: string | null][] {
  const out: [string, string, string | null][] = []
  const restored = new Map<string, string>()

  // First read `data-ra-*` attributes that preserve original relative EPUB paths over blob URLs.
  for (const a of Array.from(el.attributes)) {
    if (a.name.startsWith('data-ra-')) {
      const orig = a.name.slice('data-ra-'.length)
      restored.set(orig === 'xlink-href' ? 'xlink:href' : orig, a.value)
    }
  }

  const seen = new Set<string>()
  for (const a of Array.from(el.attributes)) {
    const lower = a.name.toLowerCase()
    if (
      lower === 'data-p' ||
      lower === 'data-p-empty' ||
      lower.startsWith('data-ra-') ||
      lower === 'contenteditable' ||
      lower === 'spellcheck' ||
      /^on/i.test(lower)
    ) {
      continue
    }
    if (lower === 'class') {
      const kept = a.value
        .split(/\s+/)
        .filter((c) => c && c !== 'ra-editing')
        .join(' ')
      if (kept) out.push(['class', kept, null])
      seen.add('class')
      continue
    }
    if (lower === 'style') {
      const value = originalCss(a.value.trim())
      if (value) out.push(['style', value, null])
      seen.add('style')
      continue
    }
    const name = foreign ? a.name : lower
    if (!XML_NAME.test(name)) continue
    // The element's own namespace is written with it already.
    if (name === 'xmlns') continue
    const attrNs = namespaceForAttr(name, a.namespaceURI)
    if (restored.has(name)) {
      const value = restored.get(name)!
      out.push([name, value, attrNs])
      seen.add(name)
      continue
    }
    // Never leak a preview blob: URL into the saved EPUB.
    if ((lower === 'src' || lower === 'href' || lower === 'xlink:href') && /^blob:/i.test(a.value)) continue
    out.push([name, a.value, attrNs])
    seen.add(name)
  }

  for (const [name, value] of restored) {
    if (!seen.has(name)) out.push([name, value, namespaceForAttr(name, null)])
  }
  return out
}

function namespaceForAttr(name: string, current: string | null): string | null {
  if (name.startsWith('xlink:')) return XLINK
  if (name.startsWith('epub:')) return EPUB
  if (name.startsWith('xml:')) return XML_NS
  if (name.startsWith('xmlns:')) return XMLNS
  return current || null
}

function splitHostBlock(node: Node, body: HTMLElement): Element | null {
  const list = ancestorMatching(node, body, (el) => /^(ul|ol|table|figure)$/i.test(el.localName))
  if (list) return list
  const leaf = ancestorMatching(node, body, (el) => /^(p|h[1-6]|blockquote|pre)$/i.test(el.localName))
  if (leaf) return leaf
  return topLevelChild(node, body)
}

function hasBlockChild(el: Element): boolean {
  for (const child of Array.from(el.children)) {
    if (BLOCK_TAGS.has(child.localName.toLowerCase())) return true
  }
  return false
}

function selectedBlocks(doc: Document, range: Range): HTMLElement[] {
  const root = doc.body
  if (!root) return []
  const single = ancestorMatching(range.commonAncestorContainer, root, (el) => BLOCK_TAGS.has(el.localName.toLowerCase()) && !CONTAINER_BLOCKS.has(el.localName.toLowerCase())) as HTMLElement | null
  if (single) return [single]
  const out: HTMLElement[] = []
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const el = node as HTMLElement
    const tag = el.localName.toLowerCase()
    if (!BLOCK_TAGS.has(tag) || CONTAINER_BLOCKS.has(tag)) continue
    if (range.intersectsNode(el)) out.push(el)
  }
  if (!out.length) {
    const fallback = ancestorMatching(range.startContainer, root, (el) => BLOCK_TAGS.has(el.localName.toLowerCase())) as HTMLElement | null
    if (fallback) out.push(fallback)
  }
  return out
}

function unwrapElement(el: Element) {
  const parent = el.parentNode
  if (!parent) return
  while (el.firstChild) parent.insertBefore(el.firstChild, el)
  el.remove()
}

function topLevelChild(node: Node, body: HTMLElement): Element | null {
  let cur: Node | null = node
  while (cur && cur.parentNode !== body) cur = cur.parentNode
  return cur && cur.nodeType === Node.ELEMENT_NODE ? (cur as Element) : null
}

function isAtStartOf(container: Element, node: Node, offset: number): boolean {
  if (offset > 0) {
    if (node.nodeType === Node.TEXT_NODE) {
      if ((node.textContent ?? '').slice(0, offset).trim().length > 0) return false
    } else {
      for (let i = 0; i < offset; i++) {
        if (hasMeaningfulNode(node.childNodes[i]!)) return false
      }
    }
  }
  let cur: Node | null = node
  while (cur && cur !== container) {
    let prev = cur.previousSibling
    while (prev) {
      if (hasMeaningfulNode(prev)) return false
      prev = prev.previousSibling
    }
    cur = cur.parentNode
  }
  return true
}

function isAtEndOf(container: Element, node: Node, offset: number): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    if ((node.textContent ?? '').slice(offset).trim().length > 0) return false
  } else {
    for (let i = offset; i < node.childNodes.length; i++) {
      if (hasMeaningfulNode(node.childNodes[i]!)) return false
    }
  }
  let cur: Node | null = node
  while (cur && cur !== container) {
    let next = cur.nextSibling
    while (next) {
      if (hasMeaningfulNode(next)) return false
      next = next.nextSibling
    }
    cur = cur.parentNode
  }
  return true
}

function hasMeaningfulNode(node: Node): boolean {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').trim().length > 0
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element
    if (el.localName.toLowerCase() === 'img' || el.localName.toLowerCase() === 'svg' || el.localName.toLowerCase() === 'hr') return true
    return (el.textContent ?? '').trim().length > 0 || !!el.querySelector('img, svg, hr')
  }
  return false
}

function hasMeaningfulContent(body: Element): boolean {
  return Array.from(body.childNodes).some(hasMeaningfulNode)
}

function trimEmptyEdges(body: Element) {
  while (body.firstChild && !hasMeaningfulNode(body.firstChild)) body.firstChild.remove()
  while (body.lastChild && !hasMeaningfulNode(body.lastChild)) body.lastChild.remove()
}

function nodePath(root: Node, target: Node): number[] | null {
  const path: number[] = []
  let cur: Node | null = target
  while (cur && cur !== root) {
    const parent: Node | null = cur.parentNode
    if (!parent) return null
    const idx = Array.from(parent.childNodes).indexOf(cur as ChildNode)
    if (idx < 0) return null
    path.push(idx)
    cur = parent
  }
  return cur === root ? path.reverse() : null
}

function resolveNodePath(root: Node, path: number[]): Node | null {
  let cur: Node | null = root
  for (const idx of path) {
    cur = cur?.childNodes[idx] ?? null
    if (!cur) return null
  }
  return cur
}

function placeCaretStart(doc: Document, el: Node) {
  const sel = doc.getSelection()
  if (!sel) return
  const r = doc.createRange()
  r.setStart(el, 0)
  r.collapse(true)
  sel.removeAllRanges()
  sel.addRange(r)
}

function placeCaretEnd(doc: Document, el: Node) {
  const sel = doc.getSelection()
  if (!sel) return
  const r = doc.createRange()
  r.selectNodeContents(el)
  r.collapse(false)
  sel.removeAllRanges()
  sel.addRange(r)
}
