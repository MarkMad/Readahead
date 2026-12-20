import type { FoliateView, PageInfo, TocItem } from '../formats/foliate'
import type { ScreenPages } from './pageinfo'

/** Chapter marks on the progress line closer than this (a share of its length) to the one before are left out. */
const MIN_TICK_GAP = 0.002

/** Flatten a Foliate TOC tree into hrefs (Foliate uses null for "no sub-chapters"). */
export const flattenToc = (items: TocItem[] | null | undefined): string[] =>
  (items ?? []).flatMap((i) => [...(i.href ? [i.href] : []), ...flattenToc(i.subitems)])

/** The section each contents entry leads to, worked out once per book: a book can have thousands of them. */
const tocSections = new WeakMap<FoliateView, number[]>()

function sectionsOfToc(v: FoliateView): number[] {
  let indices = tocSections.get(v)
  if (!indices) {
    indices = []
    for (const href of flattenToc(v.book.toc)) {
      const index = v.resolveNavigation(href)?.index
      if (typeof index === 'number') indices.push(index)
    }
    tocSections.set(v, indices)
  }
  return indices
}

/** Chapter start positions (0..1) along the progress line. */
export function computeTicks(v: FoliateView | null, page: PageInfo | null, screens: ScreenPages | null): number[] {
  if (!page || !v || !screens || v.isFixedLayout || page.total < 3) return []
  const scrolled = v.renderer.scrolled
  const fractions = scrolled ? v.getSectionFractions() : []
  const found = new Set<number>()
  for (const index of sectionsOfToc(v)) {
    // Scrolling has no screens: a chapter's place is its share of the book's text.
    const at = scrolled ? fractions[index] : (screens.startOf(index) ?? NaN) / (page.total - 1)
    if (at !== undefined && at > 0 && at < 1) found.add(at)
  }
  // A mark is 2px wide, so marks nearer each other than this would be drawn over one another anyway.
  const ticks: number[] = []
  for (const at of [...found].sort((a, b) => a - b)) {
    if (!ticks.length || at - ticks[ticks.length - 1]! >= MIN_TICK_GAP) ticks.push(at)
  }
  return ticks
}

export type TocPlace = { index: number; within: number }

/** Locate where each TOC entry begins (section index and 0..1 offset within its text). */
export async function placeToc(v: FoliateView): Promise<Map<string, TocPlace>> {
  const places = new Map<string, TocPlace>()
  /** Per section: the share of its text before each element. */
  const sections = new Map<number, { doc: Document; before: Map<Node, number> }>()
  for (const href of flattenToc(v.book.toc)) {
    try {
      const to = (await v.resolveNavigation(href)) as { index?: number; anchor?: unknown } | undefined
      if (typeof to?.index !== 'number') continue
      let within = 0
      const section = v.book.sections[to.index] as { createDocument?: () => Document | Promise<Document> }
      if (!v.isFixedLayout && typeof to.anchor === 'function' && section.createDocument) {
        let read = sections.get(to.index)
        if (!read) {
          const doc = await section.createDocument()
          const before = new Map<Node, number>()
          const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
          let length = 0
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.nodeType === Node.TEXT_NODE) length += node.textContent!.length
            else before.set(node, length)
          }
          for (const [node, at] of before) before.set(node, length ? at / length : 0)
          sections.set(to.index, (read = { doc, before }))
        }
        const target = to.anchor(read.doc) as Node | Range | number | null
        if (target && typeof target === 'object') {
          const node = 'startContainer' in target ? target.startContainer : target
          within = read.before.get(node) ?? read.before.get(node.parentNode!) ?? 0
        }
      }
      places.set(href, { index: to.index, within })
    } catch {
      // an entry that leads nowhere gets no number
    }
  }
  return places
}

/** Map each located TOC entry to a 1-based page number given the current page count. */
export function computeTocPages(
  tocPlaces: Map<string, TocPlace> | null,
  v: FoliateView | null,
  page: PageInfo | null,
  screens: ScreenPages | null,
): Map<string, number> {
  const pages = new Map<string, number>()
  if (!tocPlaces || !page || !v || page.total <= 0) return pages
  const fractions = !v.isFixedLayout && v.renderer.scrolled ? v.getSectionFractions() : null
  for (const [href, { index, within }] of tocPlaces) {
    let at: number | null
    if (v.isFixedLayout) at = index
    else if (fractions) {
      const from = fractions[index] ?? 0
      at = Math.floor((from + within * ((fractions[index + 1] ?? 1) - from)) * page.total)
    } else {
      const start = screens?.startOf(index) ?? null
      const count = screens?.countOf(index) ?? 0
      at = start === null ? null : start + Math.min(count - 1, Math.floor(within * count))
    }
    if (at !== null) pages.set(href, Math.min(page.total, Math.max(1, at + 1)))
  }
  return pages
}
