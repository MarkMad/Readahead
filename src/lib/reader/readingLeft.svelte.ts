import type { FoliateRelocate, FoliateView, PageInfo } from '../formats/foliate'
import { settings } from '../settings/settings.svelte'
import type { ScreenPages } from './pageinfo'
import { readingPace, type Pace } from './pace.svelte'
import { letters, lettersBefore, lettersIn, wordCount } from './textIndex'
import { flattenToc } from './tocMetrics'

/**
 * How much is left of the chapter and of the book: in pages, in the reader's own time, and in the time of the voice that
 * is reading aloud.
 *
 * A chapter runs from one entry of the contents to the next, whatever files the book is cut into: an entry can begin in
 * the middle of a file, and a chapter can go on over several. Time is counted in letters. The chapters that have been open
 * are counted exactly; the others are estimated from their size, by how many letters a byte has made so far (a Russian
 * book has half as many as an English one).
 */

/** foliate tells how much of a section is left as minutes, at this many bytes a minute (view.js, SectionProgress). */
const BYTES_PER_MINUTE = 1600
/** Letters a byte makes, and how many bytes that guess is worth, until a chapter has been counted. */
const USUAL_LETTERS = 0.7
const USUAL_BYTES = 2000
/** Words a letter makes, until some have been counted. */
const USUAL_WORDS = 0.175

/** A place in the book: a section, and the letters before it there. */
interface Place { index: number; at: number }

/** Where an entry of the contents begins. */
interface Start {
  index: number
  anchor: ((doc: Document) => unknown) | null
  /** It may begin somewhere other than the top of its section. */
  inside: boolean
  /** The letters before it in its section, once that has been read. */
  at: number | null
}

interface Left {
  chapterPages: number | null
  bookPages: number | null
  chapterLetters: number | null
  bookLetters: number | null
  /** How far through the chapter the page is, 0..1. */
  chapterShare: number | null
}
/** Of a chapter or a book that is read aloud, in seconds. */
export interface VoiceTime { at: number; of: number }

const NOTHING: Left = { chapterPages: null, bookPages: null, chapterLetters: null, bookLetters: null, chapterShare: null }

// A pace outside these (letters a second) is leafing through, or a book left open.
const READING = { min: 6, max: 60 }
/** Fewer letters than this say little about the pace. */
const MIN_READ = 300

export function createReadingLeft(opts: {
  getView: () => FoliateView | null
  getPage: () => PageInfo | null
  getScreens: () => ScreenPages | null
}) {
  let left = $state.raw<Left>(NOTHING)
  /** What the voice has left to say, what comes before that in the chapter and in the book, and how fast it goes. */
  let voice = $state.raw<{ chapter: number; book: number; chapterSaid: number; bookSaid: number; pace: Pace } | null>(null)
  /** The letters and words of what has been read aloud in this book, for how long its words are. */
  let heard = $state.raw({ letters: 0, words: 0 })
  let heardLast = ''

  /** In the order of the book. */
  let starts: Start[] = []
  let last: FoliateRelocate | null = null
  /** Letters in the sections that have been open. */
  const counted = new Map<number, number>()
  /** The words in them, and the letters those are, for the sections counted for the statistics. */
  const worded = new Map<number, [words: number, letters: number]>()
  /** Sections whose entries have been found in them. */
  const searched = new Set<number>()
  const peeked = new Set<number>()
  /** The section each loaded page of the book is of. */
  const loaded = new WeakMap<Document, number>()

  const sections = () => opts.getView()?.book.sections ?? []
  const sizeOf = (i: number) => (sections()[i]?.linear === 'no' ? 0 : (sections()[i]?.size ?? 0))

  /** Read where the chapters begin, once the book is open. */
  async function open(v: FoliateView) {
    const found: Start[] = []
    for (const href of flattenToc(v.book.toc)) {
      try {
        const to = (await v.resolveNavigation(href)) as { index?: number; anchor?: unknown } | null
        if (typeof to?.index !== 'number' || to.index < 0) continue
        const anchor = !v.isFixedLayout && typeof to.anchor === 'function' ? (to.anchor as Start['anchor']) : null
        const inside = !!anchor && /[#:]/.test(href)
        found.push({ index: to.index, anchor, inside, at: inside ? null : 0 })
      } catch {
        // an entry that leads nowhere
      }
    }
    if (opts.getView() !== v) return
    starts = found
    sortStarts()
    searched.clear()
    recount()
  }

  const sortStarts = () => starts.sort((a, b) => a.index - b.index || (a.at ?? 0) - (b.at ?? 0))

  /** Count a section that is open, and find the chapters that begin in it. */
  function read(index: number, doc: Document) {
    const total = lettersIn(doc)
    if (total || !opts.getView()?.isFixedLayout) counted.set(index, total)
    if (searched.has(index)) return
    searched.add(index)
    let moved = false
    for (const s of starts) {
      if (s.index !== index || s.at !== null) continue
      s.at = 0
      try {
        const to = s.anchor?.(doc) as Range | Node | number | null | undefined
        if (to && typeof to === 'object')
          s.at = 'startContainer' in to ? lettersBefore(doc, to.startContainer, to.startOffset) : lettersBefore(doc, to)
      } catch {
        // the place it names is not there: the top
      }
      moved = true
    }
    if (moved) sortStarts()
  }

  /** Read a section that is not open yet, to see how far into it the next chapter begins. */
  function peek(index: number) {
    if (peeked.has(index)) return
    peeked.add(index)
    void Promise.resolve(sections()[index]?.createDocument?.())
      .then((doc) => {
        if (!doc) return
        read(index, doc)
        recount()
      })
      .catch(() => {})
  }

  /**
   * The sections on screen that have loaded. While the next one loads, foliate already lists it as open, with an empty
   * page: counting that would lose the chapters that begin in it.
   */
  const contents = () => (opts.getView()?.renderer.getContents?.() ?? []).filter((c) => c.doc && c.index !== undefined && loaded.get(c.doc) === c.index)

  /** Letters a byte of this book makes; 0 when it has no text (a comic, a scanned PDF). */
  function lettersPerByte(): number {
    const guess = !opts.getView()?.isFixedLayout
    let all = guess ? USUAL_LETTERS * USUAL_BYTES : 0
    let bytes = guess ? USUAL_BYTES : 0
    for (const [i, n] of counted) {
      all += n
      bytes += sizeOf(i)
    }
    return bytes ? all / bytes : 0
  }

  /** Letters from `from` to `to`, or to the end of the book. */
  function between(from: Place, to: Place | null): number {
    if (to?.index === from.index) return Math.max(0, to.at - from.at)
    const rate = lettersPerByte()
    const inSection = (i: number) => (sections()[i]?.linear === 'no' ? 0 : (counted.get(i) ?? sizeOf(i) * rate))
    let sum = Math.max(0, inSection(from.index) - from.at)
    const end = to?.index ?? sections().length
    for (let i = from.index + 1; i < end; i++) sum += inSection(i)
    return sum + (to?.at ?? 0)
  }

  /**
   * The page of the open section an entry begins on, and whether the chapter before it ends on the same one. Null in a
   * layout this does not measure (vertical and right-to-left text), or when the entry cannot be seen.
   */
  function measure(s: Start): { screen: number; shared: boolean } | null {
    const v = opts.getView()!
    const doc = contents().find((c) => c.index === s.index)?.doc
    const win = doc?.defaultView
    const width = (v.renderer as unknown as { size?: number }).size
    if (!doc?.body || !win || !width) return null
    const style = win.getComputedStyle(doc.body)
    if (style.writingMode.startsWith('vertical') || style.direction === 'rtl') return null
    try {
      const to = s.anchor?.(doc) as Range | Element | null
      const rects = [...(to?.getClientRects?.() ?? [])]
      const r = rects.find((r) => r.width > 0 && r.height > 0) ?? rects[0]
      if (!r) return null
      const atTop = r.left % width < width * 0.4 && r.top < doc.documentElement.clientHeight * 0.25
      return { screen: Math.max(0, Math.floor(r.left / width)), shared: !atTop }
    } catch {
      return null
    }
  }

  /** Work out what is left from the page last reported. */
  function recount() {
    const v = opts.getView()
    const page = opts.getPage()
    if (!v || !last || !page || page.total <= 0) return void (left = NOTHING)
    for (const { doc, index } of contents()) read(index!, doc)

    const index = last.section?.current ?? 0
    const size = sizeOf(index)
    const rate = lettersPerByte()
    const share = size && last.time ? Math.min(1, Math.max(0, 1 - (last.time.section * BYTES_PER_MINUTE) / size)) : 0
    const here: Place = { index, at: share * (counted.get(index) ?? size * rate) }
    const lettersLeft = (inChapter: boolean, next: Start | undefined) => ({
      chapterLetters: inChapter && rate ? between(here, next ? { index: next.index, at: next.at ?? 0 } : null) : null,
      bookLetters: rate ? between(here, null) : null,
    })
    const bookPages = Math.max(0, page.total - page.current - 1)

    if (!v.isFixedLayout && v.renderer.scrolled) {
      // Scrolling has no screens to count: a page is a share of the text (see pageInfoFrom), and what matters is how far
      // down the text on screen goes.
      const fractions = v.getSectionFractions()
      const fraction = (p: Place) => {
        const from = fractions[p.index] ?? 0
        return from + Math.min(1, p.at / Math.max(1, counted.get(p.index) ?? p.at)) * ((fractions[p.index + 1] ?? 1) - from)
      }
      const end = last.range
      const doc = end?.endContainer.ownerDocument
      const seen: Place = { index, at: end && doc ? lettersBefore(doc, end.endContainer, end.endOffset) : here.at }
      const after = starts.findIndex((s) => s.index > index || (s.index === index && (s.at ?? 0) > seen.at))
      const next = after < 0 ? undefined : starts[after]
      const current = starts[(after < 0 ? starts.length : after) - 1]
      if (next?.at === null) peek(next.index)
      const inChapter = !!current || !starts.length
      const from = current ? fraction({ index: current.index, at: current.at ?? 0 }) : 0
      const to = next ? fraction({ index: next.index, at: next.at ?? 0 }) : 1
      const at = fraction(seen)
      left = {
        chapterPages: inChapter ? Math.max(0, Math.round((to - at) * page.total)) : null,
        bookPages,
        chapterShare: inChapter ? Math.min(1, Math.max(0, (at - from) / Math.max(1e-6, to - from))) : null,
        ...lettersLeft(inChapter, next),
      }
      return
    }

    const screens = opts.getScreens()
    /** The page an entry begins on, zero-based like `page.current`. */
    const pageOf = (s: Start): { page: number; shared: boolean } => {
      if (v.isFixedLayout) return { page: s.index, shared: false }
      const first = screens?.pagesBefore(s.index) ?? 0
      if (!s.at) return { page: first, shared: false }
      const seen = measure(s)
      if (seen) return { page: first + seen.screen, shared: seen.shared }
      const count = screens?.countOf(s.index) ?? 1
      const into = Math.floor((s.at / Math.max(1, counted.get(s.index) ?? s.at)) * count)
      return { page: first + Math.max(0, Math.min(count - 1, into)), shared: true }
    }

    // The chapter is the last to begin by the end of this page, as in the line above the page.
    let low = 0
    let high = starts.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (pageOf(starts[mid]!).page <= page.current) low = mid + 1
      else high = mid
    }
    const current = starts[low - 1]
    const next = starts[low]
    if (next?.at === null) peek(next.index)

    const end = next ? pageOf(next) : { page: page.total, shared: false }
    // A chapter that ends on the page the next begins on has that page too.
    const endPage = end.page + (end.shared ? 1 : 0)
    // A book without contents is one chapter; the pages before the first one are in none.
    const inChapter = !!current || !starts.length
    const startPage = current ? pageOf(current).page : 0
    left = {
      chapterPages: inChapter ? Math.max(0, endPage - page.current - 1) : null,
      bookPages,
      chapterShare: inChapter ? Math.min(1, (page.current - startPage + 1) / Math.max(1, endPage - startPage)) : null,
      ...lettersLeft(inChapter, next),
    }
  }

  /** Where the reader last was and since when, to learn their pace from the next page turn. */
  let mark: { bytes: number; time: number } | null = null

  const minutes = (n: number | null | undefined, perSecond: number) => (n == null || !perSecond ? null : n / perSecond / 60)

  return {
    open: (v: FoliateView) => void open(v),
    /** A section has loaded. */
    loaded: (doc: Document, index: number) => void loaded.set(doc, index),
    /** The page changed, or its numbers did. */
    update(detail: FoliateRelocate) {
      last = detail
      recount()
    },
    /** The reader went on to another page by themselves. */
    turned(detail: FoliateRelocate) {
      const bytes = (detail.time?.total ?? 0) * BYTES_PER_MINUTE
      const time = performance.now()
      if (mark) {
        const read = (mark.bytes - bytes) * lettersPerByte()
        // The same page again, or a few lines scrolled: go on counting from there.
        if (read >= 0 && read < MIN_READ) return
        const seconds = (time - mark.time) / 1000
        if (read / seconds >= READING.min && read / seconds <= READING.max) readingPace.learn(read, seconds)
      }
      mark = { bytes, time }
    },
    /** Where the page begins, and what the text here is made of, for the statistics (stats/tracker.ts). */
    spot(detail: FoliateRelocate) {
      for (const { doc, index } of contents()) {
        if (worded.has(index!)) continue
        const n = lettersIn(doc)
        if (n) worded.set(index!, [wordCount((doc.querySelector('.textLayer') ?? doc.body ?? doc.documentElement).textContent ?? ''), n])
      }
      let [words, all] = [USUAL_WORDS * USUAL_BYTES, USUAL_BYTES]
      for (const [n, of] of worded.values()) {
        words += n
        all += of
      }
      return { bytes: -(detail.time?.total ?? 0) * BYTES_PER_MINUTE, lettersPerByte: lettersPerByte(), wordsPerLetter: words / all }
    },
    /** The time from here on is not spent reading: a voice reads, or the app is out of sight. */
    interrupt: () => void (mark = null),
    /** A voice is about to say `range`, going at `pace`; `text` is the paragraph it is in, when that is known. */
    listen(range: Range, pace: Pace, text = range.toString()) {
      if (text !== heardLast) {
        heardLast = text
        heard = { letters: heard.letters + letters(text), words: heard.words + wordCount(text) }
      }
      const doc = range.startContainer.ownerDocument
      const index = doc ? loaded.get(doc) : undefined
      if (!doc || index === undefined) return
      read(index, doc)
      const here: Place = { index, at: lettersBefore(doc, range.startContainer, range.startOffset) }
      const after = starts.findIndex((s) => s.index > index || (s.index === index && (s.at ?? 0) > here.at))
      const next = after < 0 ? undefined : starts[after]
      const current = starts[(after < 0 ? starts.length : after) - 1]
      if (next?.at === null) peek(next.index)
      voice = {
        chapter: between(here, next ? { index: next.index, at: next.at ?? 0 } : null),
        book: between(here, null),
        chapterSaid: between({ index: current?.index ?? 0, at: current?.at ?? 0 }, here),
        bookSaid: between({ index: 0, at: 0 }, here),
        pace,
      }
    },
    stopListening: () => void (voice = null),
    /** How many words a minute the voice says at `rate`, to the nearest five; null when none is reading. */
    wordsAt(rate: number): number | null {
      if (!voice || !heard.words) return null
      return Math.round((voice.pace.perSecond * rate * 60 * heard.words) / heard.letters / 5) * 5
    },
    get chapterPages() {
      return left.chapterPages
    },
    get bookPages() {
      return left.bookPages
    },
    get chapterShare() {
      return left.chapterShare
    },
    /** Minutes left at the reader's own pace. */
    get chapterMinutes() {
      return minutes(left.chapterLetters, readingPace.perSecond)
    },
    get bookMinutes() {
      return minutes(left.bookLetters, readingPace.perSecond)
    },
    /** Minutes left at the pace of the voice that is reading aloud, or null when none is. */
    get listening(): { chapter: number; book: number } | null {
      if (!voice) return null
      const perSecond = voice.pace.perSecond * settings.speechRate
      return { chapter: minutes(voice.chapter, perSecond) ?? 0, book: minutes(voice.book, perSecond) ?? 0 }
    },
    /** How far into the chapter or the book (`settings.aloudTime`) the voice is, and how long that takes it, in seconds. */
    get voiceTime(): VoiceTime | null {
      if (!voice) return null
      const perSecond = voice.pace.perSecond * settings.speechRate
      const [said, toSay] = settings.aloudTime === 'book' ? [voice.bookSaid, voice.book] : [voice.chapterSaid, voice.chapter]
      return { at: said / perSecond, of: (said + toSay) / perSecond }
    },
  }
}

export type ReadingLeft = ReturnType<typeof createReadingLeft>
