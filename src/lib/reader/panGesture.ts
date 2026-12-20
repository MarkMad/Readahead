import { isMobile } from '../platform/platform'
import type { FoliateView } from '../formats/foliate'

/**
 * Right-button hand pan for fixed-layout pages (PDFs, comics) on desktop.
 * Uses screen coordinates because the page moves under the pointer across frames.
 */
export function createPanGesture(getView: () => FoliateView | null) {
  let pan: { x: number; y: number; moved: boolean } | null = null
  let panned = false // suppress context menu right after a drag
  let pannedTimer: ReturnType<typeof setTimeout> | undefined

  function setCursor(on: boolean) {
    const docs = [document, ...(getView()?.renderer.getContents?.() ?? []).map((c) => c.doc)]
    for (const d of docs) d.documentElement.style.cursor = on ? 'grabbing' : ''
  }

  function start(ev: MouseEvent) {
    if (isMobile || ev.button !== 2 || !getView()?.isFixedLayout) return
    pan = { x: ev.screenX, y: ev.screenY, moved: false }
  }

  function move(ev: MouseEvent) {
    const view = getView()
    if (!pan || !view) return
    if (!(ev.buttons & 2)) return end()
    const dx = ev.screenX - pan.x
    const dy = ev.screenY - pan.y
    if (!pan.moved) {
      if (Math.hypot(dx, dy) < 4) return // a right-click that wobbled
      pan.moved = true
      setCursor(true)
    }
    view.renderer.scrollLeft -= dx
    view.renderer.scrollTop -= dy
    pan.x = ev.screenX
    pan.y = ev.screenY
  }

  function end() {
    if (!pan) return
    if (pan.moved) {
      panned = true
      clearTimeout(pannedTimer)
      pannedTimer = setTimeout(() => (panned = false), 300)
      setCursor(false)
    }
    pan = null
  }

  function menu(ev: MouseEvent) {
    if (pan?.moved || panned) ev.preventDefault()
  }

  function attachDoc(doc: Document) {
    doc.addEventListener('mousedown', start)
    doc.addEventListener('mousemove', move)
    doc.addEventListener('mouseup', (ev) => ev.button === 2 && end())
    doc.addEventListener('contextmenu', menu)
  }

  function destroy() {
    clearTimeout(pannedTimer)
    end()
  }

  return { start, move, end, menu, attachDoc, destroy }
}
