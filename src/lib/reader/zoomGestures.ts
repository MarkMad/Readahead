/**
 * Zoom gestures: Ctrl + mouse wheel, a trackpad pinch (which browsers report as
 * Ctrl + wheel) and a two-finger pinch on a touch screen. Each reports an amount
 * in steps, positive to zoom in. Amounts are continuous (a trackpad pinch gives
 * fractions of a step), so a page can follow the gesture exactly; the caller
 * decides what a step means and rounds where it has to (font sizes are whole).
 * Whatever arrives within one frame is reported together.
 *
 * A pinch (on a trackpad or a touch screen) also reports how much the fingers spread, so a page can follow them
 * exactly, as browsers do.
 */

import { isIos } from '../platform/platform'

const WHEEL_STEP = 100 // wheel delta per step: a mouse notch is 100, so one step (a page grows by about a twentieth)
const PINCH_STEP_WHEEL = 30 // wheel delta per step of a trackpad pinch
const PINCH_MOST = 50 // a trackpad pinch moves the wheel by less than this at a time; a mouse notch by more
const PINCH_STEP = 1.12 // finger spread ratio per step

export interface ZoomPoint {
  x: number
  y: number
}

/**
 * `onSteps` also gets where the gesture was (the pointer, or between the two
 * fingers), so the caller can zoom toward it. For a book frame, `toWindow` maps
 * the frame's own coordinates to the window's.
 */
export function attachZoom(
  target: Window | Document | Element,
  onSteps: (steps: number, at: ZoomPoint, pinch?: number) => void,
  toWindow: (x: number, y: number) => ZoomPoint = (x, y) => ({ x, y }),
  {
    /** For a page whose CSS already turns off the browser's pinch (`touch-action`): touch moves never wait on this. */
    passive = false,
    /** Two fingers are on the page: told again as they move. Only on an iPhone or iPad (see below). */
    onPinching = () => {},
  }: { passive?: boolean; onPinching?: () => void } = {},
): () => void {
  let pending = 0
  let spread = 1 // how much the fingers spread since the last report (1: no pinch)
  let pinched = false
  let at: ZoomPoint = { x: 0, y: 0 }
  let frame = 0
  const push = (n: number, pinch?: number) => {
    pending += n
    if (pinch) {
      spread *= pinch
      pinched = true
    }
    frame ||= requestAnimationFrame(() => {
      const n = pending
      const pinch = pinched ? spread : undefined
      pending = 0
      spread = 1
      pinched = false
      frame = 0
      if (n) onSteps(n, at, pinch)
    })
  }

  const wheel = (e: Event) => {
    const w = e as WheelEvent
    if (!w.ctrlKey) return
    w.preventDefault() // otherwise the webview zooms the whole page
    at = toWindow(w.clientX, w.clientY)
    const px = w.deltaMode === 1 ? w.deltaY * 33 : w.deltaMode === 2 ? w.deltaY * 400 : w.deltaY
    // A trackpad pinch comes as Ctrl + wheel in small fractions: browsers turn the fingers' spread s into
    // deltaY = -100·ln(s), and the page follows the fingers. A mouse notch is whole steps, and may come in fractions too
    // (with the screen scaled): those go by how far the wheel went, or one turn of it would zoom a page to the full.
    const pinch = w.deltaMode === 0 && !Number.isInteger(w.deltaY) && Math.abs(w.deltaY) < PINCH_MOST
    push(-px / (pinch ? PINCH_STEP_WHEEL : WHEEL_STEP), pinch ? Math.exp(-w.deltaY / 100) : undefined) // wheel up zooms in
  }

  // The fingers may be on two pages side by side, each in a frame of its own. Then only the page the first finger is on
  // is told, and of the second only once they move; and each finger's client coordinates are those of its own page. So a
  // pinch may begin with a move, and the fingers are measured on the screen.
  let last = 0 // finger distance at the last move; 0 when not pinching
  const distance = (t: TouchList) => Math.hypot(t[0]!.screenX - t[1]!.screenX, t[0]!.screenY - t[1]!.screenY)
  const isHere = (t: Touch) => {
    const doc = (t.target as Node).ownerDocument
    return doc === target || doc === (target as Node).ownerDocument || doc === (target as Window).document
  }
  /** The place between two fingers, in the window's coordinates. */
  const between = (t: TouchList): ZoomPoint => {
    const [here, other] = isHere(t[0]!) ? [t[0]!, t[1]!] : [t[1]!, t[0]!]
    const p = toWindow(here.clientX, here.clientY)
    return { x: p.x + (other.screenX - here.screenX) / 2, y: p.y + (other.screenY - here.screenY) / 2 }
  }
  // Safari scrolls with two fingers even where `touch-action` leaves out pinching (WebKit bug 238543), and a page that is
  // scrolled while it is zoomed jumps about. So there the listeners do hold up the browser, from the second finger on.
  // Where one finger had it scrolling already it is past stopping from here, and `onPinching` has to.
  if (isIos) passive = false
  const touchStart = (e: Event) => {
    const t = (e as TouchEvent).touches
    last = t.length === 2 ? distance(t) : 0
    if (isIos && t.length === 2) hold(e)
  }
  const hold = (e: Event) => {
    if (e.cancelable) e.preventDefault()
    onPinching()
  }
  const touchMove = (e: Event) => {
    const t = (e as TouchEvent).touches
    if (t.length !== 2) return void (last = 0)
    if (isIos) hold(e)
    else if (!passive) e.preventDefault() // no native pinch-zoom of the page
    at = between(t)
    const d = distance(t)
    if (d > 0 && last) push(Math.log(d / last) / Math.log(PINCH_STEP), d / last)
    last = d
  }
  const touchEnd = () => (last = 0)

  target.addEventListener('wheel', wheel, { passive: false })
  target.addEventListener('touchstart', touchStart, { passive: !isIos })
  target.addEventListener('touchmove', touchMove, { passive })
  target.addEventListener('touchend', touchEnd)
  target.addEventListener('touchcancel', touchEnd)
  return () => {
    cancelAnimationFrame(frame)
    target.removeEventListener('wheel', wheel)
    target.removeEventListener('touchstart', touchStart)
    target.removeEventListener('touchmove', touchMove)
    target.removeEventListener('touchend', touchEnd)
    target.removeEventListener('touchcancel', touchEnd)
  }
}
