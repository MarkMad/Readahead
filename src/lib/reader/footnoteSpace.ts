// The page footnotes, set as in a printed book: at the foot of each column (so each page of a two-page spread has its
// own), drawn in the chapter itself. Being part of the page, they turn with it, and the next page's are there before it
// comes in. The page keeps its size: the text that would sit under a column's notes moves on to the next page. An empty
// spacer is put into the chapter just before the first line they would cover, filling the rest of the column, so
// everything after it flows on. Nothing before the spacer moves, so pages already read stay as they were.
//
// Neither is part of the book: vendor/foliate-js/epubcfi.js skips them, so reading positions and highlights are the same
// with or without them, and the notes are drawn in a shadow root, out of reach of the book's styles, its search and read
// aloud. They are tied to the page size and the text settings, so a change of either clears them.
//
// Paginated, horizontal, left-to-right text only; anything else keeps the notes panel over the page.
import { refWidth, type PageFootnote } from './pageFootnotes'

export const SPACER_ATTR = 'data-readahead-spacer'
/** The notes at the foot of a column. Its value: the references the column holds as set (their keys, in order). */
export const NOTES_ATTR = 'data-readahead-notes'
/** The left of the column the notes are for, in the chapter's coordinates. */
const COLUMN_ATTR = 'data-readahead-column'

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

export type Column = { left: number; right: number }

/** A column in the app's coordinates, to look for the footnote references in it. */
export function columnArea(g: PageGeometry, col: Column): { left: number; right: number; top: number; bottom: number } {
  return { left: g.frame.left + col.left, right: g.frame.left + col.right, top: g.frame.top, bottom: g.frame.top + g.bottom }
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

const noteBoxes = (doc: Document) => Array.from(doc.querySelectorAll<HTMLElement>(`[${NOTES_ATTR}]`))
const keysOf = (notes: PageFootnote[]) => notes.map((n) => n.key).join(' ')

/** Whether the chapter has anything of this in it. */
export function hasInjected(doc: Document): boolean {
  return !!doc.querySelector(`[${SPACER_ATTR}], [${NOTES_ATTR}]`)
}

/**
 * Lays the chapter out again from scratch. After text moves from column to column, Chromium (WebView2) can go on painting
 * some of what follows where it was before, two lines drawn over each other, even though the layout itself is right; a
 * full layout puts it right. It is cheap: a millisecond for a long chapter. Run after every change to the chapter, before
 * anything can be painted.
 */
function relayout(doc: Document) {
  const { style } = doc.documentElement
  const width = style.getPropertyValue('column-width')
  if (!parseFloat(width)) return
  const priority = style.getPropertyPriority('column-width')
  style.setProperty('column-width', `${parseFloat(width) - 1}px`, 'important')
  doc.documentElement.getBoundingClientRect()
  style.setProperty('column-width', width, priority)
  doc.documentElement.getBoundingClientRect()
}

export function clearAll(doc: Document) {
  for (const b of noteBoxes(doc)) b.remove()
  for (const s of spacers(doc)) removeSpacer(s)
  relayout(doc)
}

/**
 * Takes out what was set from `x` on (chapter coordinates): for a column that changed, and every one after it, which it
 * changes too. True if there was any.
 */
export function clearFrom(doc: Document, x: number): boolean {
  const boxes = noteBoxes(doc).filter((b) => Number(b.getAttribute(COLUMN_ATTR)) >= x - 1)
  // Where the spacers are before any goes: taking one out moves the text after it, and the spacers in it.
  const doomed = spacers(doc).filter((s) => s.getBoundingClientRect().left >= x - 1)
  for (const b of boxes) b.remove()
  for (const s of doomed) removeSpacer(s)
  if (doomed.length) relayout(doc)
  return boxes.length + doomed.length > 0
}

/**
 * Whether column `col` is set for the references it holds now (`found`): its notes are there for them, and the room it
 * made still reaches the bottom of the column (a picture that loaded late above it would have pushed it on).
 */
export function columnMade(g: PageGeometry, col: Column, found: PageFootnote[]): boolean {
  const inColumn = (x: number) => x >= col.left - 1 && x < col.right + 1
  const boxes = noteBoxes(g.doc).filter((b) => inColumn(Number(b.getAttribute(COLUMN_ATTR))))
  const rooms = spacers(g.doc)
    .map((s) => s.getBoundingClientRect())
    .filter((r) => inColumn(r.left))
  if (!boxes.length) return !found.length && !rooms.length
  if (boxes.length > 1 || rooms.length > 1 || boxes[0]!.getAttribute(NOTES_ATTR) !== keysOf(found)) return false
  return rooms.every((r) => r.bottom <= g.bottom + 0.5 && r.bottom >= g.bottom - 6)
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

/** Between the last line of text and the notes. */
const AIR = 12
/** How many lines may be left empty above the notes for all of them to be there whole. */
const MOST_EMPTY = 2.5

/** The bottom of the line a reference is on (chapter coordinates): it stays on the page if the cut is at or below it. */
function lineBottom(g: PageGeometry, col: Column, n: PageFootnote): number {
  const y = n.y - g.frame.top
  const foot = n.bottom - g.frame.top
  // The first character of the line, as firstCovered measures lines.
  const caret = g.doc.caretRangeFromPoint?.(col.left + 2, y)
  const node = caret?.startContainer
  const r = caret && node?.nodeType === 3 ? charRect(g.doc, node as Text, caret.startOffset) : null
  if (!r || r.right < col.left - 2 || r.left > col.right + 2 || r.top > y + 4 || r.bottom < y - 4) return foot + 4
  return Math.max(r.bottom, foot)
}

const BOX_CSS = `
  .notes {
    all: initial; display: block; box-sizing: border-box;
    font-family: var(--ra-notes-font, serif); font-size: var(--ra-notes-size, 13px); line-height: 1.4;
    color: var(--ra-fg, currentColor); text-align: start; -webkit-user-select: none; user-select: none; cursor: default;
  }
  .rule {
    width: min(30%, 10em); height: 0; margin: 0 0 0.45em;
    border-top: 1px solid color-mix(in srgb, var(--ra-fg, currentColor) 40%, transparent);
  }
  ol {
    list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.15em;
    max-height: var(--ra-notes-max, 40vh); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none;
  }
  ol::-webkit-scrollbar { display: none; }
  /* More than fits: the last line fades, and the rest scrolls. */
  .notes.clipped ol {
    -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 1.6em), transparent);
    mask-image: linear-gradient(to bottom, #000 calc(100% - 1.6em), transparent);
  }
  li { margin: 0; padding: 0; }
  button {
    all: unset; box-sizing: border-box; display: flex; align-items: baseline; gap: 0.45em;
    width: calc(100% + 0.5em); margin: 0 -0.25em; padding: 0.05em 0.25em; border-radius: 5px; cursor: pointer;
  }
  /* Not on touch screens, where it would stay on after a press. */
  @media (hover: hover) {
    button:hover { background: color-mix(in srgb, var(--ra-fg, currentColor) 7%, transparent); }
    button:hover .ref { text-decoration: underline; text-underline-offset: 2px; }
  }
  button:active { background: color-mix(in srgb, var(--ra-fg, currentColor) 7%, transparent); }
  button:focus-visible { outline: 2px solid var(--ra-accent, currentColor); outline-offset: -2px; }
  .ref {
    flex-shrink: 0; min-width: var(--ra-ref, 0); font-size: 0.85em; font-weight: 600; font-variant-numeric: tabular-nums;
    color: var(--ra-accent, currentColor);
  }
  .text {
    min-width: 0; white-space: pre-line; overflow-wrap: anywhere;
    color: color-mix(in srgb, var(--ra-fg, currentColor) 84%, var(--ra-bg, transparent));
  }
`

/** What the notes say about themselves, and what a click on one does. */
export interface NotesText {
  label: string
  goTo: string
  open: (href: string) => void
}

/** The notes of a column, laid out (out of sight) at its top to be measured. */
function makeBox(g: PageGeometry, col: Column, notes: PageFootnote[], text: NotesText): HTMLElement {
  const { doc } = g
  const body = doc.defaultView!.getComputedStyle(doc.body)
  const size = Math.max(12, Math.min(15, Math.round(parseFloat(body.fontSize) * 0.8)))
  const box = doc.createElement('div')
  box.setAttribute(NOTES_ATTR, keysOf(notes))
  box.setAttribute(COLUMN_ATTR, String(col.left))
  box.setAttribute('role', 'note')
  box.setAttribute('aria-label', text.label)
  box.style.cssText = [
    'position: absolute',
    `left: ${col.left}px`,
    'top: 0',
    `width: ${col.right - col.left}px`,
    'height: auto',
    'margin: 0',
    'padding: 0',
    'border: 0',
    'display: block',
    'visibility: hidden',
    'z-index: 1',
    'background: none',
    'transform: none',
  ]
    .map((d) => `${d} !important`)
    .join(';')
  box.style.setProperty('--ra-notes-font', body.fontFamily)
  box.style.setProperty('--ra-notes-size', `${size}px`)
  box.style.setProperty('--ra-notes-max', `${Math.round(g.bottom * 0.36)}px`)
  box.style.setProperty('--ra-ref', refWidth(notes))
  const root = box.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>${BOX_CSS}</style><div class="notes"><div class="rule"></div><ol></ol></div>`
  const ol = root.querySelector('ol')!
  for (const n of notes) {
    const button = doc.createElement('button')
    button.type = 'button'
    button.title = text.goTo
    const ref = doc.createElement('span')
    ref.className = 'ref'
    ref.textContent = n.marker
    const words = doc.createElement('span')
    words.className = 'text'
    words.textContent = n.text
    button.append(ref, words)
    // Kept from the page, where a click would turn it or look up a word.
    button.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      text.open(n.href)
    })
    const li = doc.createElement('li')
    li.append(button)
    ol.append(li)
  }
  const notesEl = root.querySelector('.notes')!
  ol.addEventListener('scroll', () => notesEl.classList.toggle('clipped', ol.scrollTop + ol.clientHeight < ol.scrollHeight - 1), {
    passive: true,
  })
  scrollByTouch(ol)
  doc.documentElement.append(box)
  return box
}

const canScroll = (ol: Element) => ol.scrollHeight > ol.clientHeight + 1

/** Whether a touch is on notes that scroll: then a pull down scrolls them back, and is not a pull on the page. */
export function onScrollingNotes(target: EventTarget | null): boolean {
  const ol = (target as Element | null)?.closest?.(`[${NOTES_ATTR}]`)?.shadowRoot?.querySelector('ol')
  return !!ol && canScroll(ol)
}

/**
 * Notes that do not fit scroll under a finger. The page takes every move for turning itself, and cancels the browser's
 * own scrolling, so an upright one is kept from it. A sideways one still turns the page.
 */
function scrollByTouch(ol: HTMLElement) {
  let from: { x: number; y: number } | null = null
  let isUpright = false
  ol.addEventListener('touchstart', (e) => {
    const touch = e.touches[0]
    from = e.touches.length === 1 && touch && canScroll(ol) ? { x: touch.screenX, y: touch.screenY } : null
    isUpright = false
  }, { passive: true })
  ol.addEventListener('touchmove', (e) => {
    const touch = e.touches[0]
    if (from && touch) {
      isUpright = Math.abs(touch.screenY - from.y) > Math.abs(touch.screenX - from.x)
      from = null // the first move says which it is
    }
    if (isUpright) e.stopPropagation()
  }, { passive: true })
}

/** The notes' list starts this far below the top of the box (under the rule). */
function listTop(box: HTMLElement): number {
  const ol = box.shadowRoot?.querySelector('ol')
  return ol ? ol.getBoundingClientRect().top - box.getBoundingClientRect().top : 0
}

/** The least a box is worth showing at: the rule and three lines. */
function leastHeight(box: HTMLElement): number {
  const size = parseFloat(box.style.getPropertyValue('--ra-notes-size')) || 13
  return listTop(box) + size * 1.4 * 3
}

/** Fits the notes into `room`: what does not fit scrolls, its last line fading. */
function fitBox(box: HTMLElement, room: number) {
  box.style.setProperty('--ra-notes-max', `${Math.max(0, Math.floor(room - listTop(box)))}px`)
}

function showBox(g: PageGeometry, box: HTMLElement) {
  box.style.setProperty('display', 'block', 'important')
  const ol = box.shadowRoot?.querySelector('ol')
  if (ol) box.shadowRoot!.querySelector('.notes')!.classList.toggle('clipped', ol.scrollHeight > ol.clientHeight + 1)
  box.style.setProperty('top', `${Math.floor(g.bottom - box.getBoundingClientRect().height)}px`, 'important')
  box.style.setProperty('visibility', 'visible', 'important')
}

/**
 * Sets column `col` of page `g` for the references in it (`found`, as the column holds them with nothing set in it):
 * their notes at its foot, and the text that would be under them moved on. A reference so near the foot that not even a
 * few lines of its note would fit under it goes on with its line, to the next page. Returns the notes it shows.
 */
export function setColumn(g: PageGeometry, col: Column, found: PageFootnote[], text: NotesText): PageFootnote[] {
  if (!found.length) return []
  const lines = new Map(found.map((n) => [n, lineBottom(g, col, n)]))
  let notes = found
  // The cut stays at or above this, so the lines of the references sent on do go.
  let ceiling = g.bottom
  let cut = g.bottom
  let box: HTMLElement | null = null
  const style = g.doc.defaultView!.getComputedStyle(g.doc.body)
  const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5
  for (let round = 0; round < 6; round++) {
    box?.remove()
    box = null
    if (!notes.length) {
      cut = ceiling
      break
    }
    box = makeBox(g, col, notes, text)
    const h = box.getBoundingClientRect().height
    cut = Math.min(g.bottom - h - AIR, ceiling)
    const low = Math.max(...notes.map((n) => lines.get(n)!))
    if (low <= cut + 0.5) break
    // A reference under the cut. Its note fits below its line, if only in part: it stays, and the note scrolls.
    const room = g.bottom - low - AIR
    // A few pixels short: they come out of the space above the notes.
    if (room < h && room + AIR / 2 >= h) {
      cut = low
      break
    }
    // Rather than cutting a note short, its line goes on with it when the others then fit whole and little is left empty.
    const upper = notes.filter((n) => lines.get(n)! < low - 1)
    if (upper.length && room < h - 1) {
      const trial = makeBox(g, col, upper, text)
      const free = g.bottom - trial.getBoundingClientRect().height - AIR
      trial.remove()
      if (free >= Math.max(...upper.map((n) => lines.get(n)!)) && free - (low - line) <= line * MOST_EMPTY) {
        ceiling = Math.min(ceiling, low - 1)
        notes = upper
        continue
      }
    }
    if (room >= Math.min(h, leastHeight(box))) {
      fitBox(box, room)
      cut = low
      break
    }
    // It does not: it goes on with its line, and its note with it.
    const sent = notes.filter((n) => lines.get(n)! > cut + 0.5)
    ceiling = Math.min(ceiling, ...sent.map((n) => lines.get(n)! - 1))
    notes = notes.filter((n) => !sent.includes(n))
  }
  box?.style.setProperty('display', 'none', 'important') // out of the way of the lines being measured
  let placed = false
  if (cut < g.bottom - 0.5) {
    const covered = firstCovered(g, col, cut)
    if (covered) placed = placeSpacer(g, col, covered)
  }
  // The references the column holds now, to know it as set next time: only those kept, if the rest did go on.
  const holds = placed ? notes : found
  if (box) {
    box.setAttribute(NOTES_ATTR, keysOf(holds))
    showBox(g, box)
  } else {
    // Every reference went on: an empty box still says the column is set.
    const empty = makeBox(g, col, [], text)
    empty.setAttribute(NOTES_ATTR, keysOf(holds))
    empty.style.setProperty('display', 'none', 'important')
  }
  if (placed) relayout(g.doc)
  return notes
}
