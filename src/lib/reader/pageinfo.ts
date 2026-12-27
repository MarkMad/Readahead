import type { FoliateRelocate, FoliateView, PageInfo } from '../formats/foliate'

/**
 * Screen-counted pages, the approach Readest uses with "stable page numbers"
 * turned off: one page is one screen, so an arrow press moves exactly one page.
 *
 * - Chapters we have rendered are measured: the paginator knows how many
 *   screens the chapter takes in the current layout.
 * - Chapters we haven't rendered yet are estimated from their byte size,
 *   using the bytes-per-screen ratio of the chapters we have measured.
 * - Book page = screens in all earlier chapters + screen within this chapter.
 *
 * Measurements depend on window size and font, so call `reset()` when the
 * layout changes.
 */

interface Section {
  size?: number
  linear?: string
}

/**
 * Guess used until a real chapter has been measured. A screen holds roughly
 * 3000 characters of text, and the HTML file is a bit bigger than its text.
 */
const DEFAULT_BYTES_PER_SCREEN = 3000

/**
 * Only chapters at least this long calibrate the bytes-per-screen ratio.
 * Cover pages, title pages and the like are mostly markup or images, and
 * a one-screen chapter says almost nothing about how much text fits a screen.
 */
const MIN_SCREENS_TO_CALIBRATE = 3

export class ScreenPages {
  #measured = new Map<number, number>()
  #sections: Section[]
  /** The page map, kept until a measurement changes: a book can have thousands of chapters, and it is read often. */
  #cached: { counts: number[]; starts: number[]; total: number } | null = null

  constructor(sections: Section[]) {
    this.#sections = sections
  }

  reset() {
    this.#measured.clear()
    this.#cached = null
  }

  /** Record how many screens chapter `spine` takes in the current layout. */
  record(spine: number, screens: number) {
    if (screens > 0 && this.#measured.get(spine) !== screens) {
      this.#measured.set(spine, screens)
      this.#cached = null
    }
  }

  /** True once the bytes-per-screen ratio comes from real chapters, not a guess. */
  get calibrated() {
    for (const [spine, screens] of this.#measured) {
      if (screens >= MIN_SCREENS_TO_CALIBRATE && (this.#sections[spine]?.size ?? 0) > 0) return true
    }
    return false
  }

  #map() {
    return (this.#cached ??= this.#build())
  }

  #build() {
    let measuredBytes = 0
    let measuredScreens = 0
    for (const [spine, screens] of this.#measured) {
      const s = this.#sections[spine]
      if (!s || s.linear === 'no' || screens < MIN_SCREENS_TO_CALIBRATE) continue
      measuredBytes += s.size ?? 0
      // The last screen of a chapter is on average half full.
      measuredScreens += screens - 0.5
    }
    const bytesPerScreen =
      measuredBytes > 0 && measuredScreens > 0
        ? measuredBytes / measuredScreens
        : DEFAULT_BYTES_PER_SCREEN

    const counts: number[] = []
    const starts: number[] = []
    let total = 0
    this.#sections.forEach((s, spine) => {
      const size = s.size ?? 0
      const count =
        s.linear === 'no'
          ? 0
          : (this.#measured.get(spine) ?? (size > 0 ? Math.floor(size / bytesPerScreen) + 1 : 0))
      counts.push(count)
      starts.push(total)
      total += count
    })
    return { counts, starts, total }
  }

  /** First book page (zero-based) of chapter `index`, or null if it has no pages. */
  startOf(index: number): number | null {
    const { counts, starts } = this.#map()
    return (counts[index] ?? 0) > 0 ? starts[index]! : null
  }

  /** How many pages come before chapter `index`. */
  pagesBefore(index: number): number {
    const { starts, total } = this.#map()
    return starts[index] ?? total
  }

  /** How many pages chapter `index` takes. */
  countOf(index: number): number {
    return this.#map().counts[index] ?? 0
  }

  /** The chapter and position inside it (0..1) where book page `page` (zero-based) lies. */
  locate(page: number): { index: number; fraction: number } | null {
    const { counts, starts, total } = this.#map()
    if (total <= 0) return null
    const target = Math.min(Math.max(0, page), total - 1)
    for (let index = 0; index < counts.length; index++) {
      const count = counts[index]!
      const inChapter = target - starts[index]!
      if (count > 0 && inChapter < count) {
        return { index, fraction: count > 1 ? inChapter / (count - 1) : 0 }
      }
    }
    return null
  }

  /** Zero-based book page for screen `page` (zero-based) of chapter `spine`. */
  pageAt(spine: number, page: number, atEnd: boolean): PageInfo {
    const { counts, starts, total } = this.#map()
    const count = counts[spine] ?? 0
    const start = starts[spine] ?? total
    let current =
      count === 0 ? Math.max(0, Math.min(start, total - 1)) : start + Math.min(Math.max(0, page), count - 1)
    const fixedTotal = Math.max(total, current + 1)
    // A short last chapter can share the final screen: the end reads N / N.
    if (atEnd) current = fixedTotal - 1
    return { current, total: fixedTotal, estimated: !this.calibrated }
  }
}

/** Renderer state we read on every relocate. */
interface Renderer {
  page?: number
  pages?: number
  atEnd?: boolean
  /** True in infinite-scroll mode, where there are no screens to count. */
  scrolled?: boolean
}

/**
 * Page info for a relocate event. Fixed-layout books (comics, fixed-layout
 * EPUB) have one section per page, so the section index is the page.
 */
export function pageInfoFrom(
  detail: FoliateRelocate,
  isFixedLayout: boolean,
  renderer: Renderer,
  screens: ScreenPages | null,
): PageInfo | null {
  if (isFixedLayout) return detail.section ?? null
  if (renderer.scrolled) {
    // Infinite scroll has no screens: fall back to foliate's fixed-size
    // locations (about 1500 characters each), like Readest does.
    const loc = detail.location
    if (!loc || loc.total <= 0) return null
    return { current: Math.min(loc.current, loc.total - 1), next: loc.next, total: loc.total }
  }
  const spine = detail.section?.current
  if (spine == null || !screens || renderer.page == null || renderer.pages == null) return null
  // Upstream foliate pads every chapter with one blank screen on each side.
  const chapterScreens = renderer.pages - 2
  screens.record(spine, chapterScreens)
  return screens.pageAt(spine, renderer.page - 1, renderer.atEnd ?? false)
}

/** The book is one long page to scroll, not pages to turn. Fixed pages (PDFs, comics) have no `scrolled`, only an attribute. */
export function scrolls(v: FoliateView): boolean {
  return v.isFixedLayout ? v.renderer.hasAttribute('scroll') : !!v.renderer.scrolled
}

/** "12 / 340" style label; `current` is zero-based. */
export function formatPage(info: PageInfo | null): string {
  if (!info || info.total <= 0 || info.current < 0) return ''
  // "~" marks a total that is still a guess (nothing substantial measured yet).
  return `${info.current + 1} / ${info.estimated ? '~' : ''}${info.total}`
}

/** Percent read, one decimal mid-book on long books, 100 on the last page. */
export function formatPercent(info: PageInfo | null): string {
  if (!info || info.total <= 0 || info.current < 0) return ''
  const n = info.current + 1
  const digits = n < info.total && info.total > 100 ? 1 : 0
  return `${((n / info.total) * 100).toFixed(digits)}%`
}
