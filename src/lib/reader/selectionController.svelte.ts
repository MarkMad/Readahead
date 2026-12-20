import { isMobile } from '../platform/platform'
import { settings } from '../settings/settings.svelte'
import type { FoliateView } from '../formats/foliate'
import { caretBox, charBoxAt, frameRect } from './domGeom'

export type HandleSpot = { x: number; top: number; bottom: number }
export type SelectionHandlesState = { start: HandleSpot | null; end: HandleSpot | null }

const EDGE = 36 // px from an edge that counts as "at the edge"
const DWELL = 450 // ms before the first turn
const REPEAT = 750 // ms between further turns
const SCREEN_BOTTOM = 6 // px from the bottom of the screen where a finger on a handle turns the page

/**
 * Cross-page mouse selection dragging and custom mobile touch selection handles.
 */
export function createSelectionController(opts: {
  getView: () => FoliateView | null
  getPointer: () => { x: number; y: number }
  setPointer: (p: { x: number; y: number }) => void
  onOfferHighlight: (doc: Document, index: number, at?: { x: number; y: number }) => void
  onCloseToolbar: () => void
}) {
  let drag: {
    doc: Document
    /** Where the selection began; null when the browser is handling the selection (double click, shift+click). */
    anchor: { node: Node; offset: number } | null
    /** A finger on one of the reader's selection handles (phones), not the mouse. */
    touch: boolean
    since: number
    turning: boolean
    timer: ReturnType<typeof setInterval>
  } | null = null

  let handles = $state<SelectionHandlesState | null>(null)
  let handleDoc: { doc: Document; index: number } | null = null
  let ownSelection: { a: Node; ao: number; f: Node; fo: number } | null = null
  let finger = { x: 0, y: 0 }
  let grab = { dx: 0, dy: 0 }
  let placing = false

  function select(doc: Document, a: Node, ao: number, f: Node, fo: number) {
    ownSelection = { a, ao, f, fo }
    doc.getSelection()?.setBaseAndExtent(a, ao, f, fo)
  }

  function isOwn(sel: Selection): boolean {
    const o = ownSelection
    return !!o && sel.anchorNode === o.a && sel.anchorOffset === o.ao && sel.focusNode === o.f && sel.focusOffset === o.fo
  }

  function endDrag() {
    if (!drag) return
    clearInterval(drag.timer)
    drag = null
    opts.getView()?.renderer.pinScroll?.(false)
  }

  function startDrag(doc: Document, anchor: { node: Node; offset: number } | null, touch = false) {
    endDrag()
    opts.getView()?.renderer.pinScroll?.(true)
    drag = { doc, anchor, touch, since: 0, turning: false, timer: setInterval(dragTick, 80) }
  }

  /**
   * Take over a plain mouse-down on text so the browser never extends the selection itself.
   * Double and triple clicks, shift+click, links and scrolled layouts stay native.
   */
  function onSelectStart(doc: Document, ev: MouseEvent) {
    const native = ev.detail !== 1 || ev.shiftKey || settings.layout === 'scroll' || opts.getView()?.isFixedLayout
    const interactive = (ev.target as Element | null)?.closest?.('a, button, input, select, textarea, summary, img, svg')
    const at = !native && !interactive ? doc.caretRangeFromPoint(ev.clientX, ev.clientY) : null
    if (!at || !caretBox(doc, at)) return startDrag(doc, null)
    ev.preventDefault() // no native selection or text drag from here on
    doc.defaultView?.focus() // keep keyboard shortcuts working
    doc.getSelection()?.collapse(at.startContainer, at.startOffset)
    startDrag(doc, { node: at.startContainer, offset: at.startOffset })
  }

  /**
   * The text position a dragged selection should end at. Over blank space (below the last line of a column,
   * above the first) probes back toward the text until it lands on a real line.
   */
  function textPosition(doc: Document): { at: Range; exact: boolean } | null {
    const pointer = opts.getPointer()
    const frame = frameRect(doc)
    const x = pointer.x - (frame?.left ?? 0)
    const y = pointer.y - (frame?.top ?? 0)
    const r = opts.getView()?.renderer.getBoundingClientRect()
    const step = r && pointer.y < r.top + r.height / 2 ? 8 : -8 // toward the text
    for (let i = 0; i <= 20; i++) {
      const py = y + i * step
      const at = doc.caretRangeFromPoint(x, py)
      const box = at && caretBox(doc, at)
      if (at && box && py >= box.top - 1 && py <= box.bottom + 1) return { at, exact: i === 0 }
    }
    return null
  }

  /** Stretch the selection from where it began to the pointer (called as the pointer moves). */
  function updateSelection() {
    const d = drag
    if (!d?.anchor || d.turning) return
    const found = textPosition(d.doc)
    if (!found) return
    select(d.doc, d.anchor.node, d.anchor.offset, found.at.startContainer, found.at.startOffset)
  }

  /** Which way the pointer is pushing, if it is at an edge: 1 forward, -1 back, 0 neither. */
  function edgeDirection(): 1 | -1 | 0 {
    const r = opts.getView()?.renderer.getBoundingClientRect()
    if (!r) return 0
    const { x, y } = opts.getPointer()
    const columns = settings.layout === 'double' ? 2 : 1
    const inLast = columns === 1 || x > r.left + r.width / 2
    const inFirst = columns === 1 || x < r.left + r.width / 2
    if (drag?.touch) {
      const f = frameRect(drag.doc)
      if (!f) return 0
      if (inLast && (y > Math.min(f.bottom, r.bottom) - 2 || finger.y > innerHeight - SCREEN_BOTTOM)) return 1
      if (inFirst && y < Math.max(f.top, r.top)) return -1
      return 0
    }
    if (x > r.right - EDGE || (y > r.bottom - EDGE && inLast)) return 1
    if (x < r.left + EDGE || (y < r.top + EDGE && inFirst)) return -1
    return 0
  }

  async function dragTick() {
    const d = drag
    const v = opts.getView()
    if (!d || !v || d.turning || settings.layout === 'scroll') return
    const sel = d.doc.getSelection()
    if (!sel || sel.isCollapsed) return
    updateSelection()
    const dir = edgeDirection()
    const r = v.renderer
    const canTurn = dir > 0 ? (r.page ?? 0) < (r.pages ?? 2) - 2 : dir < 0 ? (r.page ?? 0) > 1 : false
    if (!dir || !canTurn) {
      d.since = 0
      return
    }
    const now = Date.now()
    if (!d.since) d.since = now
    if (now - d.since < DWELL) return
    d.turning = true
    const animated = r.hasAttribute('animated')
    r.removeAttribute('animated')
    try {
      await (dir > 0 ? v.next() : v.prev())
    } finally {
      if (animated) r.setAttribute('animated', '')
      r.pinScroll?.(true)
      d.since = Date.now() + (REPEAT - DWELL)
      d.turning = false
    }
    if (drag === d) updateSelection()
  }

  function placeHandles() {
    if (placing) return
    placing = true
    queueMicrotask(() => {
      placing = false
      const h = handleDoc
      const sel = h?.doc.getSelection()
      const f = h ? frameRect(h.doc) : null
      const page = opts.getView()?.renderer.getBoundingClientRect()
      if (!h || !sel || sel.isCollapsed || !sel.rangeCount || !f || !page) {
        handles = null
        return
      }
      const range = sel.getRangeAt(0)
      const boxes = [...range.getClientRects()].filter((b) => b.width > 0 && b.height > 0)
      const first = charBoxAt(h.doc, range.startContainer, range.startOffset) ?? boxes[0]
      const last = charBoxAt(h.doc, range.endContainer, range.endOffset - 1) ?? boxes[boxes.length - 1]
      const spot = (x: number | undefined, box: DOMRect | undefined): HandleSpot | null => {
        if (x === undefined || !box) return null
        const at = x + f.left
        return at >= page.left - 1 && at <= page.right + 1 ? { x: at, top: box.top + f.top, bottom: box.bottom + f.top } : null
      }
      handles = { start: spot(first?.left, first), end: spot(last?.right, last) }
    })
  }

  function dropHandles() {
    handleDoc = null
    handles = null
  }

  /** The selection changed in a chapter: take it over if Android made it, and move the handles. */
  function onTouchSelection(doc: Document, index: number) {
    if (!isMobile || opts.getView()?.isFixedLayout || settings.layout === 'scroll') return
    const sel = doc.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      if (handleDoc?.doc === doc && !drag?.touch) dropHandles()
      return
    }
    handleDoc = { doc, index }
    if (!drag && !isOwn(sel)) {
      const range = sel.getRangeAt(0).cloneRange()
      sel.removeAllRanges()
      select(doc, range.startContainer, range.startOffset, range.endContainer, range.endOffset)
      opts.onOfferHighlight(doc, index)
    }
    placeHandles()
  }

  function moveFinger(e: PointerEvent) {
    finger = { x: e.clientX, y: e.clientY }
    opts.setPointer({ x: e.clientX + grab.dx, y: e.clientY + grab.dy })
  }

  function grabHandle(which: 'start' | 'end', e: PointerEvent) {
    const h = handleDoc
    const sel = h?.doc.getSelection()
    const spot = handles?.[which]
    if (!h || !spot || !sel?.rangeCount) return
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    const range = sel.getRangeAt(0)
    const anchor =
      which === 'end'
        ? { node: range.startContainer, offset: range.startOffset }
        : { node: range.endContainer, offset: range.endOffset }
    grab = { dx: spot.x + (which === 'end' ? -1 : 1) - e.clientX, dy: (spot.top + spot.bottom) / 2 - e.clientY }
    moveFinger(e)
    opts.onCloseToolbar()
    startDrag(h.doc, anchor, true)
  }

  function dragHandle(e: PointerEvent) {
    if (!drag?.touch) return
    e.stopPropagation()
    moveFinger(e)
    updateSelection()
  }

  function releaseHandle(e: PointerEvent) {
    if (!drag?.touch) return
    e.stopPropagation()
    endDrag()
    const h = handleDoc
    if (h) opts.onOfferHighlight(h.doc, h.index, opts.getPointer())
    placeHandles()
  }

  function destroy() {
    endDrag()
    dropHandles()
  }

  return {
    get handles() {
      return handles
    },
    get isDragging() {
      return drag !== null
    },
    onSelectStart,
    endDrag,
    updateSelection,
    placeHandles,
    onTouchSelection,
    grabHandle,
    dragHandle,
    releaseHandle,
    destroy,
  }
}
