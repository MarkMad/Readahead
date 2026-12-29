import { flushSync } from 'svelte'
import { animDuration } from '../ui/motion'

/** How wide a cover may get, in pixels. */
export const COVER_MIN = 64
export const COVER_MAX = 260

/** The columns of a grid `room` wide whose covers are at least `cover` wide (CSS: repeat(auto-fill, minmax(cover, 1fr))). */
export const columnsOf = (room: number, gap: number, cover: number) => Math.max(1, Math.floor((room + gap) / (cover + gap)))

/** The least width of a cover that gives one column more (`by` 1) or fewer (-1), or null if they would get too small or large. */
export function coverFor(room: number, gap: number, cover: number, by: 1 | -1): number | null {
  const columns = columnsOf(room, gap, cover) + by
  if (columns < 1) return null
  const width = Math.floor((room - (columns - 1) * gap) / columns)
  return width >= COVER_MIN && width <= COVER_MAX ? width : null
}

/**
 * Whether fingers now `ratio` times as far apart as they were mean a column fewer (-1) or one more (1): once they are half
 * way to the covers' new size.
 */
export function stepFor(ratio: number, columns: number): 1 | -1 | null {
  if (ratio >= Math.max(1.1, Math.sqrt(columns / Math.max(1, columns - 1)))) return -1
  return 1 / ratio >= Math.max(1.1, Math.sqrt((columns + 1) / columns)) ? 1 : null
}

/**
 * Two fingers on the library, or a trackpad's pinch (Ctrl and the mouse wheel), change how large the covers of `grid` are, a
 * column at a time. The covers give a little under the fingers, then glide to where they are next.
 */
export function pinchGrid(grid: HTMLElement, cover: () => number, setCover: (width: number) => void) {
  const page = grid.closest<HTMLElement>('.home') ?? grid
  let from = 0 // how far apart the fingers were at the last step
  let turned = 1 // what the wheel has added up to since
  let resting: ReturnType<typeof setTimeout> | undefined

  const size = () => {
    const style = getComputedStyle(grid)
    return { room: grid.clientWidth, gap: parseFloat(style.columnGap) || 0 }
  }
  /** The books, the folders shown as tiles (in a box of their own that is not one of the grid) and the add button. */
  const items = () => [...grid.children].flatMap((c) => (getComputedStyle(c).display === 'contents' ? [...c.children] : [c])) as HTMLElement[]

  function step(by: 1 | -1, y: number): boolean {
    const { room, gap } = size()
    const next = coverFor(room, gap, cover(), by)
    if (next === null) return false
    const all = items()
    const before = all.map((el) => el.getBoundingClientRect())
    const top = page.getBoundingClientRect().top
    // What is under the fingers stays there, unless what is above the books is in sight, which would jump.
    const held = grid.getBoundingClientRect().top < top ? before.findIndex((r) => r.bottom > y) : -1
    grid.style.scale = ''
    for (const el of all) for (const a of el.getAnimations()) if (a.id === 'pinch') a.cancel()
    flushSync(() => setCover(next))
    if (held >= 0) {
      const now = all[held]!.getBoundingClientRect()
      page.scrollTop += now.top + now.height / 2 - (before[held]!.top + before[held]!.height / 2)
    }
    const duration = animDuration(260)
    if (!duration) return true
    const seen = (r: DOMRect) => r.bottom > 0 && r.top < innerHeight
    const after = all.map((el) => el.getBoundingClientRect())
    all.forEach((el, i) => {
      const [a, b] = [before[i]!, after[i]!]
      if (!b.width || (!seen(a) && !seen(b))) return
      el.animate(
        [{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})` }, { transformOrigin: '0 0', transform: 'none' }],
        { id: 'pinch', duration, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      )
    })
    return true
  }

  const apart = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY)
  const middle = (e: TouchEvent) => ({ x: (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2, y: (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2 })

  function start(e: TouchEvent) {
    if (e.touches.length !== 2) return stop()
    from = Math.max(1, apart(e))
    const at = middle(e)
    const r = grid.getBoundingClientRect()
    grid.style.transition = ''
    grid.style.transformOrigin = `${at.x - r.left}px ${at.y - r.top}px`
    grid.style.willChange = 'scale'
    // The browser would hold the page still in its own way as the covers change.
    page.style.setProperty('overflow-anchor', 'none')
  }
  function move(e: TouchEvent) {
    if (!from || e.touches.length !== 2) return
    if (e.cancelable) e.preventDefault()
    const { room, gap } = size()
    const ratio = apart(e) / from
    const by = stepFor(ratio, columnsOf(room, gap, cover()))
    if (by && step(by, middle(e).y)) from = Math.max(1, apart(e))
    // At the last size they give no further.
    else if (animDuration(1)) grid.style.scale = String(1 + (Math.min(1.5, Math.max(0.67, ratio)) - 1) * 0.3)
  }
  function stop() {
    if (!from) return
    from = 0
    grid.style.transition = `scale ${animDuration(200)}ms ease-out`
    grid.style.scale = ''
    grid.style.willChange = ''
    page.style.removeProperty('overflow-anchor')
  }

  function wheel(e: WheelEvent) {
    if (!e.ctrlKey || !e.deltaY) return
    e.preventDefault()
    clearTimeout(resting)
    resting = setTimeout(() => (turned = 1), 400)
    turned *= Math.exp(-e.deltaY * 0.01)
    const { room, gap } = size()
    const by = stepFor(turned, columnsOf(room, gap, cover()))
    if (!by) return
    step(by, e.clientY)
    turned = 1
  }

  page.addEventListener('touchstart', start, { passive: true })
  page.addEventListener('touchmove', move, { passive: false })
  page.addEventListener('touchend', stop)
  page.addEventListener('touchcancel', stop)
  page.addEventListener('wheel', wheel, { passive: false })
  return () => {
    stop()
    clearTimeout(resting)
    grid.style.transition = ''
    page.removeEventListener('touchstart', start)
    page.removeEventListener('touchmove', move)
    page.removeEventListener('touchend', stop)
    page.removeEventListener('touchcancel', stop)
    page.removeEventListener('wheel', wheel)
  }
}
