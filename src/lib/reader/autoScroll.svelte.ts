import type { FoliateRelocate, FoliateView } from '../formats/foliate'
import { settings } from '../settings/settings.svelte'
import { pageSeconds, scrollSpeed } from './autoPace'
import { wordCount } from './textIndex'

/**
 * The book moves on by itself, at the words a minute of `settings.autoPace`. Text that scrolls glides up, and at the end of
 * a chapter waits until what is in the window can have been read; pages turn when their words can have been.
 */

/** How long the page stays put after the reader has let go of it, in ms, and when it starts. */
const REST = 1200
/** It has been moved by someone else if it is this far from where it was put, in pixels. */
const MOVED = 3

export function createAutoScroll(opts: {
  getView: () => FoliateView | null
  getDetail: () => FoliateRelocate | null
  /** Something is open over the page, or it is not on show: it waits. */
  waits: () => boolean
}) {
  let on = $state(false)
  let playing = $state(false)
  /** How much of the time has gone by that this page is up for, 0..1; null while text glides. */
  let share = $state<number | null>(null)

  let frame = 0
  let last = 0
  /** Where the text was put, with the fraction of a pixel that a window leaves out. */
  let put: number | null = null
  let waited = 0
  /** No moving before this time. */
  let rest = 0
  let turning = false

  type Contents = { doc: Document; index?: number }[]
  const contents = (v: FoliateView): Contents => (v.renderer.getContents?.() ?? []).filter((c) => c.doc)

  const counted = new WeakMap<Document, number>()
  function wordsIn(doc: Document): number {
    const known = counted.get(doc)
    if (known) return known
    const n = wordCount((doc.querySelector('.textLayer') ?? doc.body ?? doc.documentElement)?.textContent ?? '')
    // The words of a PDF's page come after its picture: with none, look again later.
    counted.set(doc, n)
    return n
  }

  const scrolls = (v: FoliateView) => (v.isFixedLayout ? v.renderer.hasAttribute('scroll') : !!v.renderer.scrolled)

  /** The scrolling text: where it is, where its end is, and how to move it. Null if the book has pages. */
  function scroller(v: FoliateView) {
    const r = v.renderer
    if (!scrolls(v)) return null
    if (v.isFixedLayout) return { at: r.scrollTop, end: r.scrollHeight - r.clientHeight, window: r.clientHeight, to: (y: number) => (r.scrollTop = y) }
    const window = r.size ?? 0
    return { at: r.start ?? 0, end: Math.max(0, (r.viewSize ?? 0) - window), window, to: (y: number) => r.scrollOn?.(y) }
  }

  /** The words at hand and how high they are: the chapter, or the row of pages a third down the window. */
  function text(v: FoliateView, window: number): { words: number; height: number } {
    const all = contents(v)
    if (!v.isFixedLayout) return { words: all.reduce((n, c) => n + wordsIn(c.doc), 0), height: v.renderer.viewSize ?? window }
    const top = v.renderer.getBoundingClientRect().top + window / 3
    let [words, height] = [0, window]
    for (const { doc } of all) {
      const box = doc.defaultView?.frameElement?.getBoundingClientRect()
      if (!box || box.top > top || box.bottom < top) continue
      words += wordsIn(doc)
      height = box.height
    }
    return { words, height }
  }

  // The words of the page on show, counted once for each.
  let seen: unknown
  let onPage = 0
  function wordsOnPage(v: FoliateView): number {
    const detail = opts.getDetail()
    if (v.isFixedLayout) return contents(v).reduce((n, c) => n + wordsIn(c.doc), 0)
    if (detail !== seen) {
      seen = detail
      onPage = wordCount(detail?.range?.toString() ?? '')
    }
    return onPage
  }

  const place = (v: FoliateView) => `${contents(v).map((c) => c.index)} ${scrolls(v) ? '' : v.renderer.page}`
  let was = ''

  function tick(now: number) {
    frame = requestAnimationFrame(tick)
    // A window that was hidden, or a page that took long to draw, is not time spent reading.
    const seconds = Math.min(0.1, (now - last) / 1000)
    last = now
    const v = opts.getView()
    if (!playing || turning || !v || now < rest || opts.waits()) {
      put = null
      return
    }
    const s = scroller(v)
    if (!s) {
      const here = place(v)
      if (here !== was) [was, waited] = [here, 0] // the reader turned the page
      stay(v, seconds, pageSeconds(wordsOnPage(v), settings.autoPace))
      return
    }
    const { words, height } = text(v, s.window)
    const speed = scrollSpeed(words, height, s.window, settings.autoPace)
    if (s.at >= s.end - 1) return stay(v, seconds, Math.min(s.window, height) / speed)
    waited = 0
    share = null
    if (put === null || Math.abs(put - s.at) > MOVED) put = s.at
    put = Math.min(s.end, put + speed * seconds)
    s.to(put)
  }

  /** The page stays until its time is over, then the next one comes. */
  function stay(v: FoliateView, seconds: number, needed: number) {
    waited += seconds
    share = Math.min(1, waited / needed)
    if (waited >= needed) void turn(v)
  }

  async function turn(v: FoliateView) {
    turning = true
    try {
      const before = place(v)
      // Twice: the first is not heard if the reader is just turning the page too.
      for (let i = 0; i < 2; i++) {
        await v.next()
        for (let n = 0; n < 10 && place(v) === before; n++) await new Promise((done) => setTimeout(done, 60))
        if (place(v) !== before) return
      }
      stop() // the end of the book
    } catch (e) {
      console.error(e)
      stop()
    } finally {
      turning = false
      waited = 0
      put = null
      was = place(v)
    }
  }

  function start() {
    on = playing = true
    share = null
    waited = 0
    last = performance.now()
    rest = last + REST
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(tick)
  }
  function stop() {
    on = playing = false
    cancelAnimationFrame(frame)
  }

  return {
    get on() {
      return on
    },
    get playing() {
      return playing
    },
    get share() {
      return share
    },
    start,
    stop,
    toggle() {
      playing = !playing
      rest = 0
    },
    /** The reader has a finger on the page, or the button of the mouse down: it is theirs until `release`. */
    grab: () => (rest = performance.now() + 30_000), // and should its end not be heard, not for good
    /** The reader has let go of the page, or turned the wheel. */
    release: () => (rest = performance.now() + REST),
  }
}
