// Automatic page-footer footnotes: finds footnote links currently visible on screen (including [16], (16), *,
// superscripts, and epub:type="noteref") and pulls their text straight from the book's notes section (cached per book)
// so they appear cleanly at the bottom of the page like a printed book.
import type { FoliateView } from '../formats/foliate'

export interface PageFootnote {
  /** Stable key for deduplication and Svelte keyed rendering. */
  key: string
  /** Display marker shown before the note (e.g. "16", "*"). */
  marker: string
  /** Clean extracted note text (paragraphs separated by \n). */
  text: string
  /** Book-resolved href, for opening the full note panel or jumping to it. */
  href: string
  /** Where its reference is on screen (app coordinates): its middle, and its foot. */
  y: number
  bottom: number
}

export type FootnoteDocCache = Map<number, Promise<Document | null>>

const EPUB_NS = 'http://www.idpf.org/2007/ops'
const REF_TYPES = ['biblioref', 'glossref', 'noteref']
const REF_ROLES = ['doc-biblioref', 'doc-glossref', 'doc-noteref']

const MARKER_RE = /^(?:\[[\d*†‡§a-zа-яёivxlcdm.,\s-]{1,8}\]|\([\d*†‡§]{1,4}\)|[*†‡§]+)$/iu
const NUMBER_RE = /^\d{1,4}$/
const NOTE_HINT_RE = /(?:^|[\s#/_.-])(?:note|notes|noteref|fn|ftn|endnote|footnote|snoska|comment|prim|n_\d+|c_\d+)/i
const BACKLINK_TEXT_RE = /^(?:↑|↩|←|\^|back|return|назад|вернуться)$/i
const LABEL_ONLY_RE = /^(?:\[?[\d*†‡§a-zа-яёivxlcdm]{1,6}\]?\.?\)?|(?:note|footnote|прим\.?|примечание|сноска)\s*[\d*]{1,4}\.?)$/iu
const NEW_NOTE_PREFIX_RE = /^(?:\[\d{1,4}\]|\d{1,4}[.)]\s)/

const INLINE_SELECTOR = 'a, span, sup, sub, em, strong, i, b, small, big'
const BLOCK_CHILD_SELECTOR = 'p, div, blockquote, ul, ol, li, dl, dd, table, section, aside, article, h1, h2, h3, h4, h5, h6'
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6, header'
const MAX_NOTE_CHARS = 1600

const cleanSpace = (s: string) => s.replace(/[\s\u00a0\u2009\u202f]+/g, ' ').trim()

function getTypes(el: Element | null): Set<string> {
  return new Set(el?.getAttributeNS?.(EPUB_NS, 'type')?.split(/\s+/).filter(Boolean))
}

function getRoles(el: Element | null): Set<string> {
  return new Set(el?.getAttribute?.('role')?.split(/\s+/).filter(Boolean))
}

function isSuper(el: Element | null): boolean {
  if (!el || el.nodeType !== 1) return false
  if (el.matches('sup')) return true
  const view = el.ownerDocument?.defaultView
  if (!view) return false
  const { verticalAlign } = view.getComputedStyle(el)
  return verticalAlign === 'super' || verticalAlign === 'top' || verticalAlign === 'text-top' || /^\d/.test(verticalAlign)
}

function isBacklink(a: Element): boolean {
  const types = getTypes(a)
  const roles = getRoles(a)
  if (types.has('backlink') || roles.has('doc-backlink')) return true
  return BACKLINK_TEXT_RE.test(cleanSpace(a.textContent ?? ''))
}

function hasProseContext(a: Element): boolean {
  const block = a.closest('p, dd, li, blockquote, td')
  if (!block) return false
  const total = cleanSpace(block.textContent ?? '').length
  const own = cleanSpace(a.textContent ?? '').length
  return total > own + 8
}

/** Whether an anchor inside a book chapter looks like a footnote/endnote reference. */
export function isFootnoteLink(a: HTMLAnchorElement, rawHref: string): boolean {
  if (!rawHref || /^[a-z][a-z0-9+.-]*:/i.test(rawHref)) return false
  if (isBacklink(a)) return false
  if (a.closest('nav, [role="doc-toc"], [role="doc-pagelist"], [role="doc-landmarks"]')) return false

  const types = getTypes(a)
  const roles = getRoles(a)
  if (REF_ROLES.some((r) => roles.has(r)) || REF_TYPES.some((t) => types.has(t))) return true

  const text = cleanSpace(a.textContent ?? '')
  if (!text || text.length > 16) return false

  if (
    isSuper(a) ||
    (a.children.length === 1 && isSuper(a.children[0]!)) ||
    isSuper(a.parentElement) ||
    isSuper(a.parentElement?.parentElement ?? null)
  ) {
    return true
  }

  if (MARKER_RE.test(text)) return true

  const hasHash = rawHref.includes('#')
  const hint = NOTE_HINT_RE.test(`${rawHref} ${a.className ?? ''} ${a.id ?? ''}`)
  if (NUMBER_RE.test(text) && hasHash && (hasProseContext(a) || hint)) return true
  if (hasHash && hint && text.length <= 12) return true
  return false
}

/** Format a raw link label ("[16]", "(4)", "*") into a neat compact marker ("16", "4", "*"). */
export function formatMarker(raw: string): string {
  const s = cleanSpace(raw)
  const m = s.match(/^[\[(](.+?)[\])]$/)
  return (m ? m[1]! : s).trim()
}

/** How wide the notes' numbers are to be, for their texts to start at one line: the longest, unless it is out of the ordinary. */
export const refWidth = (notes: { marker: string }[]) => `${Math.min(4, Math.max(0, ...notes.map((n) => n.marker.length)))}ch`

function isLabelOnly(el: Element | null): boolean {
  const text = cleanSpace(el?.textContent ?? '')
  return !text || (text.length <= 18 && LABEL_ONLY_RE.test(text))
}

function startsAnotherNote(el: Element | null): boolean {
  if (!el || el.nodeType !== 1) return true
  if (el.matches(`${HEADING_SELECTOR}, hr, section, aside, article, nav`)) return true
  if (el.id) return true
  if (el.querySelector('[id], a[name]')) return true
  return NEW_NOTE_PREFIX_RE.test(cleanSpace(el.textContent ?? ''))
}

/**
 * The links at the start of a note that lead back to the places it is mentioned at, one for each: "^ 1 2", "↑ a b c".
 * What makes them that is where they are, how short they are, and that they lead to a place in the book.
 */
function removeLeadingBacklinks(note: Element) {
  for (const el of Array.from(note.querySelectorAll('.mw-cite-backlink'))) el.remove()
  const texts = note.ownerDocument.createTreeWalker(note, 4 /* text */)
  const gone: Node[] = []
  let [found, isMore] = [false, false]
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const text = cleanSpace(node.textContent ?? '')
    const link = node.parentElement?.closest('a')
    if (link && note.contains(link)) {
      if (!link.getAttribute('href')?.includes('#') || !/^(?:[a-zа-яё]{1,2}|\d{1,3}|[↑↩←^])$/iu.test(cleanSpace(link.textContent ?? ''))) isMore = true
      else found = true
    } else if (!/^[\^↑↩←,.;\s]*$/.test(text)) isMore = true
    if (isMore) break
    gone.push(node)
  }
  // With nothing after them, they are the note.
  if (found && isMore) for (const node of gone) node.textContent = ' '
}

/** Strip backlinks and redundant number headings from a cloned note node before reading its text. */
function cleanNoteNode(node: Element, marker: string): string {
  const clone = node.cloneNode(true) as Element
  // Remove backlinks inside the note
  for (const link of Array.from(clone.querySelectorAll('a'))) {
    const lt = cleanSpace(link.textContent ?? '')
    if (isBacklink(link) || (lt && formatMarker(lt).replace(/\.$/, '') === marker)) {
      link.remove()
    }
  }
  removeLeadingBacklinks(clone)
  // Remove a leading title/heading that only repeats the note number (common in FB2 <section> and LitRes <div class="title1">)
  for (const head of Array.from(clone.querySelectorAll(`.title, [class*="title"], ${HEADING_SELECTOR}`))) {
    if (isLabelOnly(head)) head.remove()
  }

  // Gather paragraphs cleanly
  const blocks = Array.from(clone.querySelectorAll('p, li, blockquote, dd'))
  let text: string
  if (blocks.length) {
    const parts = blocks
      .filter((b) => !blocks.some((other) => other !== b && other.contains(b)))
      .map((b) => cleanSpace(b.textContent ?? ''))
      .filter(Boolean)
    while (parts.length > 1 && LABEL_ONLY_RE.test(parts[0]!)) parts.shift()
    text = parts.join('\n')
  } else {
    text = cleanSpace(clone.textContent ?? '')
  }

  // Strip a redundant leading copy of the marker ("16.", "[16]", "(16)", "16)")
  if (marker) {
    const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    text = text.replace(new RegExp(`^(?:\\[${escaped}\\]|\\(${escaped}\\)|${escaped})(?:[.)\\s:—–-]+)`, 'i'), '').trim()
  }
  return text
}

/** Extract clean, human-readable text for a footnote target inside `doc`. */
export function extractFootnoteText(
  doc: Document,
  anchorTarget: Element | Range | number | null | undefined,
  marker: string,
): string | null {
  if (!anchorTarget || typeof anchorTarget === 'number') {
    // Whole-document note file (rare): accept only if the body is genuinely short like a single note.
    if (anchorTarget === 0 && doc.body) {
      const blocks = doc.body.querySelectorAll('p, li, blockquote')
      const text = cleanNoteNode(doc.body, marker)
      if (text && blocks.length <= 4 && text.length <= 900) return text
    }
    return null
  }

  let targetEl: Element | null = null
  if ('startContainer' in anchorTarget) {
    const node = anchorTarget.startContainer
    targetEl = node.nodeType === 1 ? (node as Element) : node.parentElement
  } else {
    targetEl = anchorTarget
  }
  if (!targetEl) return null

  // Only climb out of an inline element when it isn't actually wrapping block note content
  // (many Russian/LitRes EPUBs wrap each full footnote in <span id="id16"><div>...</div><p>...</p></span>).
  let el: Element = targetEl
  while (el.matches(INLINE_SELECTOR) && !el.querySelector(BLOCK_CHILD_SELECTOR)) {
    const parent = el.parentElement
    if (!parent) break
    el = parent
  }

  const collectSiblings = (after: Element, max = 5): string[] => {
    const parts: string[] = []
    let cur = after.nextElementSibling
    while (cur && parts.length < max && !startsAnotherNote(cur)) {
      const t = cleanNoteNode(cur, marker)
      if (t) parts.push(t)
      cur = cur.nextElementSibling
    }
    return parts
  }

  let text = ''
  if (el === doc.body) {
    text = collectSiblings(targetEl).join('\n')
  } else if (el.matches(HEADING_SELECTOR) || (el.matches('p, div') && isLabelOnly(el))) {
    text = collectSiblings(el).join('\n')
  } else {
    // Guard against accidentally targeting a whole chapter wrapper containing dozens of paragraphs
    const pCount = el.querySelectorAll('p').length
    const isNoteContainer = el.matches('aside, li, dd, section') || NOTE_HINT_RE.test(`${el.className ?? ''} ${el.id ?? ''}`)
    if (pCount > 12 && !isNoteContainer) return null
    text = cleanNoteNode(el, marker)
    // In flat note lists (<p id="n16">Para 1</p><p>Para 2</p><p id="n17">...), include continuation paragraphs
    if (el.matches('p') && el.parentElement?.querySelector('p[id], p > a[id]')) {
      const more = collectSiblings(el, 3)
      if (more.length) text = [text, ...more].filter(Boolean).join('\n')
    }
  }

  text = text.trim()
  if (!text) return null
  if (text.length > MAX_NOTE_CHARS) text = text.slice(0, MAX_NOTE_CHARS).trimEnd() + '…'
  return text
}

async function getSectionDoc(view: FoliateView, index: number, cache: FootnoteDocCache): Promise<Document | null> {
  const existing = cache.get(index)
  if (existing) return existing
  const section = view.book.sections[index]
  if (!section?.createDocument) return null
  const promise = Promise.resolve(section.createDocument()).catch(() => null)
  cache.set(index, promise)
  return promise
}

/**
 * Find all footnote references currently visible inside `host` and resolve their text.
 * Works across single-page, two-column spread, and scrolled layouts.
 */
export function findVisibleFootnotes(view: FoliateView, host: HTMLElement, cache: FootnoteDocCache): Promise<PageFootnote[]> {
  return findFootnotesIn(view, host.getBoundingClientRect(), cache)
}

/**
 * The footnotes referenced inside `area` (app coordinates): one page exactly, so a reference in the next page's first
 * column, which lies in the side margin of a wide window, does not count for this one. `columns` (app coordinates) puts
 * them in reading order on a two-page spread: down the left page, then down the right one.
 */
export async function findFootnotesIn(
  view: FoliateView,
  area: { left: number; right: number; top: number; bottom: number },
  cache: FootnoteDocCache,
  columns: { left: number; right: number }[] = [],
): Promise<PageFootnote[]> {
  if (view.isFixedLayout) return []
  const contents = view.renderer.getContents?.() ?? []
  if (!contents.length) return []
  if (area.right - area.left <= 0 || area.bottom - area.top <= 0) return []

  const candidates: {
    a: HTMLAnchorElement
    doc: Document
    sectionIndex: number
    rawHref: string
    resolvedHref: string
    marker: string
    sortX: number
    sortY: number
    bottom: number
  }[] = []

  for (const { doc, index } of contents) {
    // Don't treat backlinks inside an FB2 notes body or EPUB endnotes section as footnote references.
    if (doc.body?.classList.contains('notesBodyType')) continue
    const frame = doc.defaultView?.frameElement?.getBoundingClientRect()
    if (!frame) continue
    const sectionIndex = index ?? 0
    const section = view.book.sections[sectionIndex]
    const links = doc.querySelectorAll<HTMLAnchorElement>('a[href]')
    for (const a of links) {
      const rawHref = a.getAttribute('href') ?? ''
      if (view.book.isExternal?.(rawHref)) continue
      if (a.closest('[role="doc-footnote"], [role="doc-endnote"], [role="doc-endnotes"], [role="doc-footnotes"]')) continue
      const rect = a.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) continue
      const cx = frame.left + (rect.left + rect.right) / 2
      const cy = frame.top + (rect.top + rect.bottom) / 2
      // Only links actually visible inside the current page viewport
      if (cx < area.left - 2 || cx > area.right + 2 || cy < area.top - 2 || cy > area.bottom + 2) continue
      if (!isFootnoteLink(a, rawHref)) continue
      const resolvedHref = section?.resolveHref?.(rawHref) ?? rawHref
      const marker = formatMarker(a.textContent ?? '')
      if (!marker) continue
      candidates.push({ a, doc, sectionIndex, rawHref, resolvedHref, marker, sortX: cx, sortY: cy, bottom: frame.top + rect.bottom })
    }
  }

  if (!candidates.length) return []

  // Reading order: column by column, each top to bottom, and along the line.
  const columnOf = (x: number) => Math.max(0, columns.findIndex((c) => x < c.right + 2))
  candidates.sort((a, b) => columnOf(a.sortX) - columnOf(b.sortX) || a.sortY - b.sortY || a.sortX - b.sortX)

  const seen = new Set<string>()
  const notes: PageFootnote[] = []

  for (const c of candidates) {
    const resolved = await view.book.resolveHref?.(c.resolvedHref)
    if (!resolved || resolved.index == null || resolved.index < 0) continue
    const hash = c.resolvedHref.split('#')[1] ?? ''
    const key = `${resolved.index}#${hash || c.marker}`
    if (seen.has(key)) continue

    const targetDoc =
      resolved.index === c.sectionIndex
        ? c.doc
        : await getSectionDoc(view, resolved.index, cache)
    if (!targetDoc) continue

    const target = resolved.anchor?.(targetDoc)
    // Skip self-links inside the same document (e.g. a note linking back to itself)
    if (resolved.index === c.sectionIndex && target && typeof target === 'object' && 'contains' in target && target.contains(c.a)) {
      continue
    }
    // Skip backlinks from the notes pointing back to the prose, in an earlier chapter or further up in this one
    const isBack = resolved.index === c.sectionIndex && target && typeof target === 'object' && 'compareDocumentPosition' in target
      && !!((target as Element).compareDocumentPosition(c.a) & 4) /* the link comes after it */
    if (resolved.index < c.sectionIndex || isBack) {
      const ownId = c.a.id || c.a.closest('[id]')?.id
      if (ownId && target && typeof target === 'object' && 'closest' in target) {
        const targetBlock = (target as Element).closest('p, li, div, section') ?? (target as Element)
        if (targetBlock.querySelector(`a[href$="#${CSS.escape(ownId)}"]`)) continue
      }
    }

    const text = extractFootnoteText(targetDoc, target, c.marker)
    if (!text) continue
    seen.add(key)
    notes.push({ key, marker: c.marker, text, href: c.resolvedHref, y: c.sortY, bottom: c.bottom })
  }

  return notes
}
