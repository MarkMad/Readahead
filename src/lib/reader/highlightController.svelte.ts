import { untrack } from 'svelte'
import { isMobile } from '../platform/platform'
import { settings, updateSettings } from '../settings/settings.svelte'
import type { FoliateRelocate, FoliateView } from '../formats/foliate'
import { iconOf, type SignAt } from '../plugins/plugins.svelte'
import { linesOf, type IconName } from '../ui/Icon.svelte'
import type { CharacterPassage } from '../characters/characterController.svelte'
import { sortByBook } from './bookmarkController.svelte'
import { frameRect } from './domGeom'
import {
  deleteHighlight,
  HIGHLIGHT_COLORS,
  listHighlights,
  saveHighlight,
  setHighlightProgress,
  type Highlight,
  type HighlightColor,
  type HighlightStyle,
} from './highlights'

export type Anchor = { left: number; right: number; top: number; bottom: number }

export type ToolbarState = {
  mode: 'new' | 'edit'
  anchor: Anchor
  style: HighlightStyle
  color: HighlightColor | null
  doc: Document
  cfi: string
  /** Only for a new selection. */
  index?: number
  text?: string
}

/** How far a touch selection's handle reaches below its line. */
const HANDLE_DROP = 24

export const hasTextLayer = (doc: Document) => !!doc.querySelector('.textLayer')

type Shape = (rects: DOMRect[], options: never) => Element

const svg = (name: string, attributes: Record<string, string | number> = {}) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name)
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value))
  return node
}

/** How big a plugin's sign is, and how near it a press counts, from its middle. */
const SIGN = 7
const SIGN_REACH = 14

/**
 * What a passage has besides its colour, at the end of its last line: a dot for a written note, and the picture of what a
 * plugin has there, which can be pressed. Without a `shape` the passage itself is not marked.
 */
/** A wavy underline, smoother than the overlayer's own zigzag. */
export function wave(rects: DOMRect[], { color }: { color: string }) {
  const group = svg('g', { fill: 'none', stroke: color, 'stroke-width': 1.6, 'stroke-linecap': 'round' })
  for (const { left, bottom, width } of rects) {
    const humps = Math.max(1, Math.round(width / 4.5))
    const hump = width / humps
    // One curve up, and each `t` after it mirrors the one before: down, up, down.
    group.append(svg('path', { d: `M${left} ${bottom - 2}q${hump / 2} -4 ${hump} 0${`t${hump} 0`.repeat(humps - 1)}` }))
  }
  return group
}

export const withMarks =
  (shape: Shape | null, { noted, sign }: { noted?: boolean; sign?: IconName }) =>
  (rects: DOMRect[], options: { color: string }) => {
    const group = svg('g')
    if (shape) group.append(shape(rects, options as never))
    const last = Array.from(rects).at(-1)
    if (!last) return group
    if (noted) group.append(svg('circle', { cx: last.right, cy: last.top, r: 4, fill: options.color }))
    if (sign) {
      const x = last.right + (noted ? SIGN + 6 : 1)
      const y = last.top + 1
      const disc = svg('circle', { r: SIGN })
      disc.setAttribute('style', 'fill: var(--accent)')
      const lines = svg('g', { transform: 'scale(0.42) translate(-12 -12)', fill: 'none', stroke: '#fff', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
      lines.innerHTML = linesOf(sign)
      const picture = svg('g', { transform: `translate(${x} ${y})` })
      picture.append(disc, lines)
      group.append(picture)
      Object.assign(group, { sign: { x, y, reach: SIGN_REACH } }) // for the overlayer's hitTest
    }
    return group
  }

export function createHighlightController(opts: {
  bookId: () => string
  getView: () => FoliateView | null
  getLastDetail: () => FoliateRelocate | null
  getPointer: () => { x: number; y: number }
  onBeforeOpen: () => void
  /** What plugins have at words in the book, by their place. */
  getSigns: () => ReadonlyMap<string, SignAt[]>
  onSign: (sign: SignAt) => void
  /** A change is saved. */
  onSaved: () => void
}) {
  let highlights = $state<Highlight[]>([])
  let toolbar = $state<ToolbarState | null>(null)
  /** The highlight a note is being written on; one not yet saved when the note started from a selection. */
  let noting = $state.raw<Highlight | null>(null)
  /** When a click last landed on an existing highlight (so the page-click handler can stand aside). */
  let highlightHitAt = 0

  const sorted = $derived(sortByBook(highlights))
  const save = (h: Highlight) => saveHighlight(opts.bookId(), h).then(opts.onSaved)

  function closeToolbar() {
    toolbar = null
  }

  function find(cfi: string): Highlight | undefined {
    return highlights.find((h) => h.cfi === cfi)
  }

  /**
   * Where to put the toolbar: above the line the pointer was on, centred on the pointer.
   * On a phone it keeps clear of all of the selection that is on the page, including the bottom handle.
   */
  function anchorOf(doc: Document, range: Range, at?: { x: number; y: number }): Anchor | null {
    const rects = Array.from(range.getClientRects())
    if (!rects.length) return null
    const f = frameRect(doc)
    const dx = f?.left ?? 0
    const dy = f?.top ?? 0
    if (isMobile) {
      // The selection may run on to other pages, which lie off this one sideways.
      const page = opts.getView()?.renderer.getBoundingClientRect()
      const shown = rects.filter((r) => r.width > 0 && (!page || (r.left + dx >= page.left - 1 && r.right + dx <= page.right + 1)))
      if (shown.length) {
        const x = at?.x ?? (Math.min(...shown.map((r) => r.left)) + Math.max(...shown.map((r) => r.right))) / 2 + dx
        const top = Math.min(...shown.map((r) => r.top)) + dy
        const bottom = Math.max(...shown.map((r) => r.bottom)) + dy + HANDLE_DROP
        return { left: x, right: x, top, bottom }
      }
    }
    const last = rects[rects.length - 1]!
    if (!at) return { left: last.right + dx, right: last.right + dx, top: last.top + dy, bottom: last.bottom + dy }
    const y = at.y - dy
    const line = rects.reduce((best, r) =>
      Math.abs((r.top + r.bottom) / 2 - y) < Math.abs((best.top + best.bottom) / 2 - y) ? r : best,
    )
    return { left: at.x, right: at.x, top: line.top + dy, bottom: line.bottom + dy }
  }

  async function draw(h: Highlight) {
    await opts.getView()?.addAnnotation({ value: h.cfi, color: h.color, style: h.style, noted: !!h.note, sign: signAt(h.cfi) } as never)
  }

  const signAt = (cfi: string) => {
    const [first] = opts.getSigns().get(cfi) ?? []
    return first && iconOf(first.by)
  }

  /** Paint what is at a place now: a highlight, what a plugin has there, both, or nothing any more. */
  async function redraw(cfi: string) {
    const h = find(cfi)
    if (h) return draw(h)
    const sign = signAt(cfi)
    await (sign ? opts.getView()?.addAnnotation({ value: cfi, sign } as never) : opts.getView()?.deleteAnnotation({ value: cfi }))
  }

  function drawSection(index: number) {
    for (const h of highlights) if (h.section === index) draw(h).catch(console.error)
    for (const [cfi, [sign]] of opts.getSigns()) if (sign!.section === index && !find(cfi)) redraw(cfi).catch(console.error)
  }

  // A plugin has something at other words than before.
  let signed = new Set<string>()
  $effect(() => {
    const now = new Set(opts.getSigns().keys())
    untrack(() => {
      for (const cfi of new Set([...signed, ...now])) if (signed.has(cfi) !== now.has(cfi)) redraw(cfi).catch(console.error)
      signed = now
    })
  })

  // New shades chosen in the settings: paint the highlights on screen again.
  $effect(() => {
    void settings.highlightColors.join()
    untrack(() => highlights.forEach((h) => void draw(h)))
  })

  async function load() {
    highlights = await listHighlights(opts.bookId())
  }

  /** The highlights were changed elsewhere (by a plugin): show them as they are now. */
  async function reload() {
    const before = highlights
    await load()
    for (const h of before) if (!find(h.cfi)) await redraw(h.cfi)
    for (const h of highlights) await draw(h).catch(console.error)
  }

  /** Highlights saved before positions were tracked: use where their chapter starts. */
  function backfillProgress(v: FoliateView) {
    const starts = v.getSectionFractions()
    for (const h of highlights) {
      if (h.progress != null) continue
      const p = starts[h.section]
      if (p == null) continue
      h.progress = p
      setHighlightProgress(opts.bookId(), h.cfi, p).catch(console.error)
    }
    highlights = [...highlights]
  }

  /** Called after a mouse or keyboard selection finishes. */
  function offer(doc: Document, index: number, at?: { x: number; y: number }) {
    const v = opts.getView()
    const sel = doc.getSelection()
    // Of the fixed pages only PDF's have a text layer to anchor a highlight to.
    if (!v || (v.isFixedLayout && !hasTextLayer(doc)) || !sel || sel.isCollapsed || sel.rangeCount === 0) return
    const text = sel.toString().trim()
    const range = sel.getRangeAt(0)
    const anchor = anchorOf(doc, range, at)
    if (!text || !anchor) return
    opts.onBeforeOpen()
    toolbar = {
      mode: 'new',
      anchor,
      style: settings.highlightStyle,
      color: null,
      doc,
      cfi: v.getCFI(index, range),
      index,
      text,
    }
  }

  /** `onSign`: the press was on the picture of what a plugin has there, not on the words. */
  function showAnnotation(value: string, range: Range, onSign = false) {
    highlightHitAt = Date.now()
    const h = find(value)
    const signs = opts.getSigns().get(value) ?? []
    // With several, or on the words, the menu has them all. Words that are not highlighted have no menu.
    if (signs.length && (!h || (onSign && signs.length === 1))) {
      closeToolbar()
      return opts.onSign(signs[0]!)
    }
    const doc = range.commonAncestorContainer.ownerDocument
    const anchor = doc && anchorOf(doc, range, opts.getPointer())
    if (!h || !doc || !anchor) return
    opts.onBeforeOpen()
    // Clicking the highlight whose menu is open puts the menu away.
    if (toolbar?.mode === 'edit' && toolbar.cfi === h.cfi) return closeToolbar()
    toolbar = { mode: 'edit', anchor, style: h.style, color: h.color, doc, cfi: h.cfi }
  }

  function writeNote() {
    const tb = toolbar
    if (!tb) return
    noting = find(tb.cfi) ?? {
      cfi: tb.cfi,
      section: tb.index ?? 0,
      color: tb.color ?? HIGHLIGHT_COLORS[0].id,
      style: tb.style,
      text: tb.text ?? '',
      progress: opts.getLastDetail()?.fraction ?? null,
      createdAt: Date.now(),
    }
    tb.doc.getSelection()?.removeAllRanges()
    closeToolbar()
  }

  async function saveNote(text: string) {
    const h = noting
    noting = null
    const note = text.trim()
    // Nothing written on a passage that was not highlighted: leave it alone.
    if (!h || (!note && !highlights.some((x) => x.cfi === h.cfi))) return
    const next = { ...h, note }
    highlights = [...highlights.filter((x) => x.cfi !== h.cfi), next]
    await save(next)
    await draw(next)
  }

  async function restyle(h: Highlight, patch: Partial<Pick<Highlight, 'color' | 'style'>>) {
    const next = { ...h, ...patch }
    highlights = highlights.map((x) => (x.cfi === h.cfi ? next : x))
    await save(next)
    await draw(next)
  }

  async function chooseColor(color: HighlightColor) {
    const tb = toolbar
    const v = opts.getView()
    if (!tb || !v) return
    if (tb.mode === 'new') {
      const h: Highlight = {
        cfi: tb.cfi,
        section: tb.index ?? 0,
        color,
        style: tb.style,
        text: tb.text ?? '',
        progress: opts.getLastDetail()?.fraction ?? null,
        createdAt: Date.now(),
        note: find(tb.cfi)?.note, // the same words highlighted again keep their note
      }
      highlights = [...highlights.filter((x) => x.cfi !== h.cfi), h]
      tb.doc.getSelection()?.removeAllRanges()
      closeToolbar()
      await save(h)
      await draw(h)
    } else {
      const h = find(tb.cfi)
      if (!h) return
      await restyle(h, { color })
      closeToolbar()
    }
  }

  async function chooseStyle(style: HighlightStyle) {
    const tb = toolbar
    if (!tb) return
    updateSettings({ highlightStyle: style })
    tb.style = style
    if (tb.mode === 'edit') {
      const h = find(tb.cfi)
      if (h) await restyle(h, { style }) // stays open so the colour can be changed too
    }
  }

  async function removeAt(cfi: string) {
    highlights = highlights.filter((x) => x.cfi !== cfi)
    await redraw(cfi)
    await deleteHighlight(opts.bookId(), cfi)
    opts.onSaved()
  }

  async function removeCurrent() {
    const tb = toolbar
    if (!tb) return
    closeToolbar()
    await removeAt(tb.cfi)
  }

  function copySelection() {
    const text = toolbar?.text
    if (text) navigator.clipboard?.writeText(text).catch(console.error)
    toolbar?.doc.getSelection()?.removeAllRanges()
    closeToolbar()
  }

  /** What the menu is over: its words, and where they are. */
  function selected() {
    const tb = toolbar
    if (!tb) return null
    const lit = find(tb.cfi)
    return {
      text: (tb.text ?? lit?.text ?? '').trim(),
      cfi: tb.cfi,
      section: tb.index ?? lit?.section ?? 0,
      progress: lit?.progress ?? opts.getLastDetail()?.fraction ?? null,
    }
  }

  /** The words the menu is over (whitespace flattened), closing the menu. */
  function takeWords(): string {
    const tb = toolbar
    const words = (tb?.text ?? find(tb?.cfi ?? '')?.text ?? '').replace(/\s+/g, ' ').trim()
    tb?.doc.getSelection()?.removeAllRanges()
    closeToolbar()
    return words
  }

  /** The text the menu is over (preserving paragraph breaks), closing the menu. */
  function takeText(): string {
    const tb = toolbar
    const text = (tb?.text ?? find(tb?.cfi ?? '')?.text ?? '').trim()
    tb?.doc.getSelection()?.removeAllRanges()
    closeToolbar()
    return text
  }

  async function markPassage(p: CharacterPassage) {
    if (highlights.some((h) => h.cfi === p.at.cfi)) return
    const h: Highlight = {
      cfi: p.at.cfi,
      section: p.at.section,
      color: HIGHLIGHT_COLORS[0].id,
      style: settings.highlightStyle,
      text: p.words,
      progress: p.at.progress,
      createdAt: Date.now(),
    }
    highlights = [...highlights, h]
    await save(h).catch((e) => console.error('Could not highlight the passage', e))
    await draw(h)
  }

  return {
    get highlights() {
      return highlights
    },
    get sorted() {
      return sorted
    },
    get toolbar() {
      return toolbar
    },
    get noting() {
      return noting
    },
    set noting(v: Highlight | null) {
      noting = v
    },
    get lastHitAt() {
      return highlightHitAt
    },
    load,
    reload,
    backfillProgress,
    find,
    redraw,
    drawSection,
    offer,
    showAnnotation,
    closeToolbar,
    writeNote,
    saveNote,
    chooseColor,
    chooseStyle,
    removeAt,
    removeCurrent,
    copySelection,
    takeWords,
    selected,
    takeText,
    markPassage,
  }
}
