import { settings } from '../settings/settings.svelte'

// Opening a book from the library: its cover grows from where it was tapped to the middle of the screen, and stays
// there while the book loads, then fades into the page.

const GROW_MS = 340
const FADE_MS = 260
/** The longest the cover stays if the book never says it is ready. */
const WAIT_MS = 5000

let pressed: Element | null = null
addEventListener('pointerdown', (e) => (pressed = (e.target as Element).closest?.('[data-book]') ?? null), true)

let done: (() => void) | null = null
/** The reader has the book on screen (or has given up on it). */
export const bookShown = () => done?.()

let opening = false

/** Run `show` (which puts the reader up), with the cover growing first when there is one to grow from. */
export async function openWithCover(id: string, show: () => void) {
  if (opening) return
  const named = `[data-book="${CSS.escape(id)}"]`
  const from = pressed?.matches(named) ? pressed : document.querySelector(named)
  pressed = null
  if (!settings.animations || !from) return show()
  opening = true
  try {
    const source = from.querySelector('.cover') ?? from
    const start = source.getBoundingClientRect()
    // The cover's own shape (a list thumbnail or a grid cover), as large as fits the screen.
    const image = source.querySelector<HTMLImageElement>('img')
    const ratio = start.height > start.width ? start.height / start.width : 1.5
    const width = Math.min(innerWidth, innerHeight / ratio)
    const height = width * ratio

    const screen = document.createElement('div')
    screen.className = 'opening-book'
    screen.style.cssText = 'position:fixed;inset:0;z-index:1000'
    const backdrop = document.createElement('div')
    backdrop.style.cssText = 'position:absolute;inset:0;background:var(--bg)'
    const cover = document.createElement('div')
    cover.style.cssText = 'position:absolute;overflow:hidden;box-shadow:0 12px 40px rgb(0 0 0 / 0.3)'
    const placeholder = source.querySelector('.placeholder')
    if (image) {
      const copy = new Image()
      copy.src = image.currentSrc || image.src
      copy.style.cssText = `display:block;width:100%;height:100%;object-fit:${getComputedStyle(image).objectFit};background:#fff`
      cover.append(copy)
    } else {
      cover.style.background = placeholder ? getComputedStyle(placeholder).background : 'var(--accent)'
    }
    screen.append(backdrop, cover)
    document.body.append(screen)

    const box = (left: number, top: number, w: number, h: number, radius: number) => ({
      left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px`, borderRadius: `${radius}px`,
    })
    const timing: KeyframeAnimationOptions = { duration: GROW_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' }
    backdrop.animate([{ opacity: 0 }, { opacity: 1 }], timing)
    const grow = cover.animate(
      [box(start.left, start.top, start.width, start.height, 10), box((innerWidth - width) / 2, (innerHeight - height) / 2, width, height, 0)],
      timing,
    )
    // The book is loaded only now: parsing it would make the growing stutter.
    await grow.finished.catch(() => {})

    const ready = new Promise<void>((resolve) => {
      done = resolve
      setTimeout(resolve, WAIT_MS)
    })
    show()
    await ready
    done = null
    screen.style.pointerEvents = 'none'
    await screen.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'forwards' }).finished.catch(() => {})
    screen.remove()
  } finally {
    done = null
    opening = false
  }
}
