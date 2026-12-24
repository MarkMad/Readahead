import { tick } from 'svelte'
import { DEFAULT_FONT_SIZE, settings, updateSettings } from '../settings/settings.svelte'
import type { FoliateView } from '../formats/foliate'
import type { ZoomPoint } from './zoomGestures'
import { caretBox, frameRect, sleep } from './domGeom'

const ZOOM_STEP = 1.06 // per step of a fixed page; a wheel notch is about three steps
const HOLD = 350 // ms the page stays still after the fingers of a pinch last moved
const GLIDE = 0.4 // share of the remaining way covered per frame (~100 ms for a wheel notch)

/**
 * Zoom controller for both reflowable books (font-size steps anchored to text under pointer)
 * and fixed-layout books (PDF/comic page scaling with smooth glide toward pointer).
 */
export function createZoomController(opts: {
  getView: () => FoliateView | null
  getStage: () => HTMLDivElement | undefined
}) {
  let pageZoom: number | null = null // null: fit the page
  let zoomPercent = $state(100)
  let zoomNoted = 0
  let zoomChain: Promise<unknown> = Promise.resolve()
  let queued: { steps: number; at?: ZoomPoint } | null = null
  let textSteps = 0 // fractions of a step not yet applied to the font size
  let zoomTo: { zoom: number; at: ZoomPoint; fit: number; min: number; glide: boolean } | null = null
  let gliding = 0
  let holding: ReturnType<typeof setTimeout> | undefined

  /** The middle of the reading area, for zooming with the keyboard. */
  function centre(): ZoomPoint {
    const r = opts.getStage()!.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }

  /** The scale the page is shown at (pdf.js records it on the page). */
  function shownZoom(v: FoliateView): number {
    if (pageZoom != null) return pageZoom
    if (v.renderer.scale) return v.renderer.scale
    const doc = v.renderer.getContents?.()[0]?.doc
    return parseFloat(doc?.documentElement.style.getPropertyValue('--scale-factor') ?? '') / devicePixelRatio || 1
  }

  /** The scale at which the page (or both pages of a spread) just fits the view: what no zoom shows. */
  function fitZoom(v: FoliateView): number {
    const r = v.renderer
    if (r.fitScale) return r.fitScale // the scrolling layout: a page fits the width, whatever else is on screen
    const area = r.getBoundingClientRect()
    let w = 0
    let h = 0
    for (const { doc } of r.getContents?.() ?? []) {
      const b = frameRect(doc)
      if (b && b.width > 0) {
        w += b.width
        h = Math.max(h, b.height)
      }
    }
    return w && h ? shownZoom(v) * Math.min(area.width / w, area.height / h) : 0
  }

  /** Note the zoom for the buttons, once a frame at most. */
  function notePageZoom() {
    zoomNoted ||= requestAnimationFrame(() => {
      zoomNoted = 0
      const v = opts.getView()
      const fit = v && pageZoom != null ? fitZoom(v) : 0
      zoomPercent = fit ? Math.round((pageZoom! / fit) * 100) : 100
    })
  }

  /** The text under a window point, as a range in its book frame. */
  function textAt(v: FoliateView, at: ZoomPoint): { doc: Document; range: Range } | null {
    for (const { doc } of v.renderer.getContents?.() ?? []) {
      const f = frameRect(doc)
      const range = doc.caretRangeFromPoint(at.x - (f?.left ?? 0), at.y - (f?.top ?? 0))
      if (range && caretBox(doc, range)) return { doc, range }
    }
    return null
  }

  async function zoomText(v: FoliateView, steps: number, at: ZoomPoint) {
    const anchor = textAt(v, at)
    updateSettings({ fontSize: settings.fontSize + steps })
    await tick()
    await sleep(180) // the new size is applied, then the book re-lays itself out
    if (!anchor || opts.getView() !== v) return
    const r = v.renderer
    await r.scrollToAnchor?.(anchor.range)
    if (r.scrolled) {
      const box = caretBox(anchor.doc, anchor.range)
      const f = frameRect(anchor.doc)
      if (box) r.scrollBy?.(0, box.top + (f?.top ?? 0) - at.y)
    }
  }

  /** On-screen box of the page being shown. */
  function pageBox(v: FoliateView): DOMRect | null {
    for (const { doc } of v.renderer.getContents?.() ?? []) {
      const rect = frameRect(doc)
      if (rect && rect.width > 0) return rect
    }
    return null
  }

  /** Change the zoom with `change`, keeping the spot of the page under `at` where it is. */
  function keepSpot(v: FoliateView, at: ZoomPoint, change: () => void) {
    const r = v.renderer
    const before = pageBox(v)
    const spot = before && { u: (at.x - before.left) / before.width, v: (at.y - before.top) / before.height }
    change()
    const after = pageBox(v)
    if (spot && after) {
      r.scrollLeft += after.left + spot.u * after.width - at.x
      r.scrollTop += after.top + spot.v * after.height - at.y
    }
  }

  /** Show the page fitting the view, as when the book opens. */
  function fitPage(v: FoliateView) {
    pageZoom = null
    v.renderer.setAttribute('zoom', 'fit-page')
    notePageZoom()
  }

  /** Show the page at `zoom`, keeping the spot under `at` where it is. */
  function setPageZoom(v: FoliateView, zoom: number, at: ZoomPoint) {
    keepSpot(v, at, () => {
      pageZoom = zoom
      v.renderer.setAttribute('zoom', String(zoom))
    })
    notePageZoom()
  }

  function glide() {
    gliding = 0
    const v = opts.getView()
    const z = zoomTo
    if (!v?.isFixedLayout || !z) return
    const now = shownZoom(v)
    const ratio = z.zoom / now
    const zoom = !z.glide || Math.abs(ratio - 1) < 0.004 ? z.zoom : now * ratio ** GLIDE
    if (z.fit && Math.abs(zoom / z.fit - 1) < 0.001) {
      if (pageZoom != null) keepSpot(v, z.at, () => fitPage(v))
    } else setPageZoom(v, zoom, z.at)
    if (zoom === z.zoom) zoomTo = null
    else gliding = requestAnimationFrame(glide)
  }

  function zoomPage(steps: number, at: ZoomPoint, smooth: boolean) {
    const v = opts.getView()
    if (!v) return
    const fit = zoomTo?.fit ?? fitZoom(v)
    const min = zoomTo?.min ?? (v.renderer.minScale || fit || 0.3)
    const from = zoomTo?.zoom ?? shownZoom(v)
    let zoom = Math.min(6, Math.max(min, from * ZOOM_STEP ** steps))
    if (fit && from > fit * 1.001 && zoom < fit) zoom = fit
    zoomTo = { zoom, at, fit, min, glide: settings.animations && smooth }
    gliding ||= requestAnimationFrame(glide)
  }

  function zoomSteps(steps: number, at?: ZoomPoint, pinch?: number) {
    const v = opts.getView()
    if (v?.isFixedLayout) {
      const pageSteps = pinch ? Math.log(pinch) / Math.log(ZOOM_STEP) : Math.max(-4, Math.min(4, steps))
      return zoomPage(pageSteps, at ?? centre(), !pinch)
    }
    textSteps += steps
    const whole = Math.trunc(textSteps)
    if (!whole) return
    textSteps -= whole
    steps = whole
    if (queued) {
      queued.steps += steps
      queued.at = at ?? queued.at
      return
    }
    queued = { steps, at }
    zoomChain = zoomChain
      .then(() => {
        const q = queued!
        queued = null
        const cur = opts.getView()
        if (q.steps && cur) return zoomText(cur, q.steps, q.at ?? centre())
      })
      .catch(console.error)
  }

  /** A pinch on an iPhone or iPad: the page is not scrolled as well until the fingers rest or are gone (zoomGestures.ts). */
  function holdStill() {
    const v = opts.getView()
    if (!v?.isFixedLayout) return
    clearTimeout(holding)
    v.renderer.style.overflow = 'hidden'
    holding = setTimeout(() => (v.renderer.style.overflow = ''), HOLD)
  }

  function resetZoom() {
    zoomChain = zoomChain
      .then(async () => {
        const v = opts.getView()
        if (!v) return
        if (v.isFixedLayout) {
          cancelAnimationFrame(gliding)
          gliding = 0
          zoomTo = null
          fitPage(v)
        } else {
          await zoomText(v, DEFAULT_FONT_SIZE - settings.fontSize, centre())
        }
      })
      .catch(console.error)
  }

  function destroy() {
    cancelAnimationFrame(gliding)
    cancelAnimationFrame(zoomNoted)
    gliding = 0
    zoomNoted = 0
    zoomTo = null
  }

  return {
    get zoomPercent() {
      return zoomPercent
    },
    get isZoomed() {
      return pageZoom != null
    },
    notePageZoom,
    zoomSteps,
    holdStill,
    resetZoom,
    fitPage,
    destroy,
  }
}
