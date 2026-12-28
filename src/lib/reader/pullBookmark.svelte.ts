import { onScrollingNotes } from './footnoteSpace'

/**
 * Pull the page down with one finger to toggle a bookmark (phones).
 * The page follows the finger at half speed; releasing past PULL_AT triggers the action.
 */
const PULL_AT = 64
const PULL_MAX = 110

export function createPullBookmark(opts: {
  canPull: (doc: Document) => boolean
  onTrigger: () => void
}) {
  let pull = $state(0)
  let pulling = $state(false)
  const ready = $derived(pull >= PULL_AT)

  /**
   * Watch a book page for a pull. Listens before the paginator and intercepts pull moves.
   * Fixed pages (PDFs) listen passively so scrolling stays smooth.
   */
  function attachDoc(doc: Document, fixed: boolean) {
    let from: { x: number; y: number } | null = null
    let engaged = false
    const reset = () => {
      from = null
      engaged = false
      pulling = false
    }
    doc.addEventListener(
      'touchstart',
      (e) => {
        reset()
        const touch = e.touches[0]
        if (e.touches.length === 1 && touch && !onScrollingNotes(e.target)) from = { x: touch.screenX, y: touch.screenY }
      },
      { capture: true, passive: true },
    )
    doc.addEventListener(
      'touchmove',
      (e) => {
        if (!from) return
        const touch = e.touches[0]
        if (e.touches.length !== 1 || !touch) {
          pull = 0
          return reset()
        }
        const dx = touch.screenX - from.x
        const dy = touch.screenY - from.y
        if (!engaged) {
          if (Math.hypot(dx, dy) < 12) return
          // Only a clear downward swipe; anything else (a page turn, a pinch) is left to the book.
          if (dy < Math.abs(dx) * 1.5 || !opts.canPull(doc)) return void (from = null)
          engaged = true
          pulling = true
        }
        if (!fixed) {
          e.preventDefault()
          e.stopPropagation()
        }
        pull = Math.min(PULL_MAX, Math.max(0, dy) / 2)
      },
      { capture: true, passive: fixed },
    )
    const release = () => {
      const done = engaged && ready
      reset()
      pull = 0
      if (done) opts.onTrigger()
    }
    doc.addEventListener('touchend', release, { capture: true })
    doc.addEventListener(
      'touchcancel',
      () => {
        reset()
        pull = 0
      },
      { capture: true },
    )
  }

  return {
    get pull() {
      return pull
    },
    get pulling() {
      return pulling
    },
    get ready() {
      return ready
    },
    attachDoc,
  }
}
