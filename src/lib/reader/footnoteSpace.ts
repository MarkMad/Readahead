// Room for the page footnotes, as in a printed book: the page keeps its size, and the text that would sit under the notes
// panel moves on to the next page. An empty spacer is put into the chapter just before the first line the panel would
// cover, filling the rest of the column, so everything after it flows on. Nothing before the spacer moves, so pages that
// were already read stay as they were, and the view never has to lay itself out again (no blink, no lost place).
//
// The spacers are not part of the book: vendor/foliate-js/epubcfi.js skips them, so reading positions and highlights are
// the same with or without them. They are tied to the page size and the text settings, so a change of either clears them.
//
// Paginated, horizontal, left-to-right text only; anything else keeps the notes panel over the page.

export const SPACER_ATTR = 'data-readahead-spacer'

/** One page of the chapter, in the chapter frame's own coordinates (x across the whole chapter, y down the column). */
export interface PageGeometry {
  doc: Document
  /** The chapter frame on screen, to convert to and from the app's coordinates. */
  frame: DOMRect
  /** Width of a page: foliate lays every page out at the same width, side by side. */
  size: number
  page: number
  columns: { left: number; right: number }[]
  /** The bottom of the text column. */
  bottom: number
}

/**
 * The page on screen (`offset` 0), or the one after it (1). Null when the layout is not one this handles, or the page is
 * past the end of the chapter (the next chapter is not loaded yet).
 */
export function pageGeometry(doc: Document, host: HTMLElement, offset = 0): PageGeometry | null {
  const win = doc.defaultView
  const frameEl = win?.frameElement
  if (!win || !frameEl || !doc.body) return null
  const html = doc.documentElement
  const cs = win.getComputedStyle(html)
  const bodyCs = win.getComputedStyle(doc.body)
  if (cs.writingMode.startsWith('vertical') || bodyCs.writingMode.startsWith('vertical')) return null
  if (cs.direction === 'rtl' || bodyCs.direction === 'rtl') return null
  const frame = frameEl.getBoundingClientRect()
  const size = html.getBoundingClientRect().width
  const gap = parseFloat(cs.columnGap) || 0
  const width = parseFloat(cs.columnWidth)
  if (!size || !width || !Number.isFinite(width)) return null
  const n = Math.max(1, Math.round(size / (width + gap)))
  const colW = size / n - gap
  const area = host.getBoundingClientRect()
  const page = Math.floor(((area.left + area.right) / 2 - frame.left) / size) + offset
  if (page < 0 || (page + 1) * size > frame.width + 1) return null
  const columns = Array.from({ length: n }, (_, i) => {
    const left = page * size + gap / 2 + i * (colW + gap)
    return { left, right: left + colW }
  })
  return { doc, frame, size, page, columns, bottom: html.clientHeight }
}

/** The page in the app's coordinates, to look for the footnote references on it. */
export function pageArea(g: PageGeometry): { left: number; right: number; top: number; bottom: number } {
  return {
    left: g.frame.left + g.page * g.size,
    right: g.frame.left + (g.page + 1) * g.size,
    top: g.frame.top,
    bottom: g.frame.top + g.bottom,
  }
}

/** The page's columns in the app's coordinates, to put its notes in reading order. */
export function pageColumns(g: PageGeometry): { left: number; right: number }[] {
  return g.columns.map((c) => ({ left: g.frame.left + c.left, right: g.frame.left + c.right }))
}

/** What the spacers were made for: a change means they no longer fit and must go. */
export function layoutKey(g: PageGeometry): string {
  const win = g.doc.defaultView!
  const cs = win.getComputedStyle(g.doc.documentElement)
  const body = win.getComputedStyle(g.doc.body)
  return [g.size, g.bottom, cs.columnWidth, cs.columnGap, body.fontSize, body.lineHeight, body.fontFamily].join('|')
}

const spacers = (doc: Document) => Array.from(doc.querySelectorAll<HTMLElement>(`[${SPACER_ATTR}]`))

/** A paragraph that was split keeps its own widows/orphans to put back once the spacer goes. */
const savedBreaks = new WeakMap<Element, { widows: string; orphans: string }>()

function removeSpacer(s: HTMLElement) {
  const block = s.parentElement
  const inline = s.tagName === 'SPAN'
  s.remove()
  if (!block) return
  if (inline) block.normalize() // join the text the spacer had split, as it was
  const owner = block.closest(`[data-readahead-split]`)
  if (owner && !owner.querySelector(`[${SPACER_ATTR}]`)) {
    const saved = savedBreaks.get(owner)
    if (saved) {
      ;(owner as HTMLElement).style.widows = saved.widows
      ;(owner as HTMLElement).style.orphans = saved.orphans
    }
    owner.removeAttribute('data-readahead-split')
  }
}

export function clearSpacers(doc: Document) {
  for (const s of spacers(doc)) removeSpacer(s)
}

/** The spacers on this page or after it. Any made for later pages are stale once this page changes. */
export function clearSpacersFrom(g: PageGeometry) {
  const from = g.page * g.size
  for (const s of spacers(g.doc)) if (s.getBoundingClientRect().left >= from - 1) removeSpacer(s)
}

/**
 * Whether this page's room is made ('made'), not made ('none'), or was made but no longer reaches the bottom of its
 * column ('stale': something above it changed size, a picture that loaded late) and has to be made again.
 */
export function roomState(g: PageGeometry): 'none' | 'made' | 'stale' {
  const from = g.page * g.size
  const mine = spacers(g.doc)
    .map((s) => s.getBoundingClientRect())
    .filter((r) => r.left >= from - 1 && r.left < from + g.size - 1)
  if (!mine.length) return 'none'
  return mine.every((r) => r.bottom <= g.bottom + 0.5 && r.bottom >= g.bottom - 6) ? 'made' : 'stale'
}

const BLOCK_DISPLAYS = new Set(['block', 'list-item', 'flow-root', 'table', 'table-cell', 'table-row', 'flex', 'grid'])

function blockOf(node: Node): HTMLElement | null {
  let el: Element | null = node.nodeType === 1 ? (node as Element) : node.parentElement
  const win = node.ownerDocument?.defaultView
  while (el && win) {
    if (BLOCK_DISPLAYS.has(win.getComputedStyle(el).display)) break
    el = el.parentElement
  }
  // A table can't be cut through: it moves on whole.
  return (el?.closest('table') as HTMLElement | null) ?? (el as HTMLElement | null)
}

/** The glyph box of the character at a caret, or of the one before it at the end of a text. */
function charRect(doc: Document, node: Text, offset: number): DOMRect | null {
  const len = node.data.length
  if (!len) return null
  const start = offset < len ? offset : offset - 1
  const r = doc.createRange()
  r.setStart(node, start)
  r.setEnd(node, start + 1)
  const rects = r.getClientRects()
  return rects[rects.length - 1] ?? null
}

/** Things that can't be cut through: they move on to the next page whole. */
const WHOLE = 'img, svg, video, canvas, picture, figure, table, hr, math, iframe, object'


type Covered = { kind: 'text'; node: Text; offset: number; top: number } | { kind: 'block'; el: HTMLElement; top: number }

/**
 * The first thing in the column whose bottom is below `cut`: a line of text (its start), or a picture, table or other
 * block. Null when everything in the column ends above it.
 */
function firstCovered(g: PageGeometry, col: { left: number; right: number }, cut: number): Covered | null {
  const { doc } = g
  const x = col.left + 2
  const inColumn = (r: DOMRect) => r.right > col.left - 2 && r.left < col.right + 2
  let y = Math.max(1, cut)
  for (let i = 0; i < 200 && y < g.bottom; i++) {
    // A picture, a table or a rule under the point: it moves on whole.
    const hit = doc.elementFromPoint(x, y)?.closest(WHOLE) as HTMLElement | null
    if (hit) {
      const block = blockOf(hit) ?? hit
      const rect = block.getBoundingClientRect()
      if (inColumn(rect) && rect.bottom > cut + 0.5) return { kind: 'block', el: block, top: rect.top }
      y = Math.max(y + 3, rect.bottom + 1)
      continue
    }
    const caret = doc.caretRangeFromPoint?.(x, y)
    const node = caret?.startContainer
    if (!caret || !node || node.nodeType !== 3) {
      y += 3 // between paragraphs
      continue
    }
    const rect = charRect(doc, node as Text, caret.startOffset)
    if (!rect || !inColumn(rect)) return null // the column's text ends above
    // The line under the point, or the nearest one: covered if it reaches below the cut.
    if (rect.bottom > cut + 0.5) return { kind: 'text', node: node as Text, offset: caret.startOffset, top: rect.top }
    y = Math.max(y + 3, rect.bottom + 1)
  }
  return null
}

function makeSpacer(doc: Document, inline: boolean): HTMLElement {
  const s = doc.createElement(inline ? 'span' : 'div')
  s.setAttribute(SPACER_ATTR, '')
  s.setAttribute('aria-hidden', 'true')
  s.style.cssText = [
    `display: ${inline ? 'inline-block' : 'block'}`,
    'width: 100%',
    'height: 0',
    'margin: 0',
    'padding: 0',
    'border: 0',
    'vertical-align: top',
    'font-size: 0',
    'line-height: 0',
    'text-indent: 0',
    'background: none',
  ]
    .map((d) => `${d} !important`)
    .join(';')
  return s
}

function setHeight(s: HTMLElement, h: number) {
  s.style.setProperty('height', `${Math.max(0, Math.floor(h))}px`, 'important')
}

/** Put a spacer before what is covered, as tall as the rest of the column. False if it could not be placed. */
function placeSpacer(g: PageGeometry, col: { left: number; right: number }, covered: Covered): boolean {
  const { doc } = g
  let spacer: HTMLElement
  if (covered.kind === 'text') {
    const { node } = covered
    let { offset } = covered
    // A line that starts inside a hyphenated word: the whole word moves on. (Not in text written without spaces,
    // where that would walk back up the page.)
    let back = offset
    while (back > 0 && offset - back < 40 && !/[\s\u00a0]/.test(node.data[back - 1]!)) back--
    if (back === 0 || /[\s\u00a0]/.test(node.data[back - 1]!)) offset = back
    const block = blockOf(node)
    const before = doc.createRange()
    if (block) before.setStart(block, 0)
    before.setEnd(node, offset)
    if (!block || block === doc.body || block.tagName === 'TABLE' || !before.toString().trim()) {
      // The first line of a paragraph (or a heading, a list item): the whole of it moves on.
      if (!block || block === doc.body) return false
      spacer = makeSpacer(doc, false)
      block.before(spacer)
    } else {
      // Inside a paragraph. Its own widows/orphans would otherwise pull the spacer's line over to the next page with
      // the last line; lowering them cannot change where the paragraph broke before this page.
      if (!block.hasAttribute('data-readahead-split')) {
        savedBreaks.set(block, { widows: block.style.widows, orphans: block.style.orphans })
        block.setAttribute('data-readahead-split', '')
      }
      block.style.setProperty('widows', '1', 'important')
      block.style.setProperty('orphans', '1', 'important')
      spacer = makeSpacer(doc, true)
      const at = doc.createRange()
      at.setStart(node, offset)
      at.insertNode(spacer)
    }
  } else {
    spacer = makeSpacer(doc, false)
    covered.el.before(spacer)
  }
  // Fill from where the spacer starts to the bottom of the column, less a pixel so it stays on this page.
  let rect = spacer.getBoundingClientRect()
  if (rect.left > col.right) {
    removeSpacer(spacer) // it went to the next column already: nothing to make room for
    return false
  }
  setHeight(spacer, g.bottom - rect.top - 1)
  rect = spacer.getBoundingClientRect()
  for (let i = 0; i < 4 && rect.left > col.right; i++) {
    setHeight(spacer, g.bottom - rect.top - 1 - (i + 1) * 4)
    rect = spacer.getBoundingClientRect()
  }
  if (rect.left > col.right) {
    removeSpacer(spacer)
    return false
  }
  return true
}

/**
 * Make room on page `g` for a notes panel whose top is at `panelTop` (app coordinates): in each column, everything
 * that would sit under the panel moves on to the next page. Columns are done in order, since cutting one moves text
 * into the next.
 */
export function makeRoom(g: PageGeometry, panelTop: number) {
  const cut = panelTop - g.frame.top - 12 // a little air between the last line and the notes
  if (cut >= g.bottom) return // the panel fits in the bottom margin
  if (cut < g.bottom * 0.35) return // a panel that tall would leave no page: it stays over the text
  for (const col of g.columns) {
    const covered = firstCovered(g, col, cut)
    if (covered) placeSpacer(g, col, covered)
  }
}
