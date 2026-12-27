const HOLD = 450
/** How far a finger held still may stray, in pixels. */
const STILL = 10

/** Calls `run` once a finger was held still on an element. Letting go of it then does not count as a tap. */
export const onHold = (run: (e: PointerEvent) => void) => (node: HTMLElement) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let from: PointerEvent | null = null
  let held = false

  const drop = () => {
    clearTimeout(timer)
    from = null
  }
  // On the window: the element may hand its pointers to another one, and a second finger can come down anywhere.
  const down = (e: PointerEvent) => {
    held = false
    drop()
    if (e.pointerType !== 'touch' || !e.isPrimary || !node.contains(e.target as Node)) return
    from = e
    timer = setTimeout(() => {
      drop()
      held = true
      navigator.vibrate?.(12)
      run(e)
    }, HOLD)
  }
  const move = (e: PointerEvent) => from && Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > STILL && drop()
  const click = (e: MouseEvent) => {
    if (held) e.stopImmediatePropagation()
    held = false
  }
  // The browser's own answer to a long press.
  const menu = (e: Event) => (from || held) && e.preventDefault()

  addEventListener('pointerdown', down, true)
  addEventListener('pointermove', move, true)
  addEventListener('pointerup', drop, true)
  addEventListener('pointercancel', drop, true)
  addEventListener('click', click, true)
  node.addEventListener('contextmenu', menu)
  return () => {
    drop()
    removeEventListener('pointerdown', down, true)
    removeEventListener('pointermove', move, true)
    removeEventListener('pointerup', drop, true)
    removeEventListener('pointercancel', drop, true)
    removeEventListener('click', click, true)
    node.removeEventListener('contextmenu', menu)
  }
}
