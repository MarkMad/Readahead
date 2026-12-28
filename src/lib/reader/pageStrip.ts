import type { PdfPages } from '../formats/pdfCrop'

/** A page's place in the strip over the progress line: where its left edge is, and how big it is (1 is the page at the finger). */
export interface StripPage {
  page: number
  x: number
  scale: number
}

const GAP = 2
/** Each page is this much of the one before it, going out from the finger, down to the smallest. */
const STEP = 0.89
const LEAST = 0.52
const scaleAt = (away: number) => Math.max(LEAST, STEP ** Math.abs(away))

/**
 * The pages that fit in `width`, from left to right. `at` is the page at the finger, counted from 0, `x` where the finger is,
 * and `big` how wide the biggest page is. At the ends of the line that page stays whole.
 */
export function stripPages(at: number, count: number, width: number, x: number, big: number): StripPage[] {
  if (count < 1 || width <= 0 || big <= 0) return []
  const here = Math.min(Math.max(0, at), count - 1)
  const left = Math.max(0, Math.min(x - big / 2, width - big))
  const pages: StripPage[] = [{ page: here, x: left, scale: 1 }]
  for (let i = here - 1, edge = left; i >= 0; i--) {
    const scale = scaleAt(i - here)
    edge -= big * scale + GAP
    if (edge < 0) break
    pages.unshift({ page: i, x: edge, scale })
  }
  for (let i = here + 1, edge = left + big; i < count; i++) {
    const scale = scaleAt(i - here)
    if (edge + GAP + big * scale > width) break
    pages.push({ page: i, x: edge + GAP, scale })
    edge += GAP + big * scale
  }
  return pages
}

type Page = Awaited<ReturnType<PdfPages['getPage']>> & { cleanup?(): unknown }

const KEEP = 160

/** Small pictures of a PDF's pages, drawn one at a time, the nearest first, and kept. */
export class PageThumbs {
  #pdf: PdfPages
  #kept = new Map<number, HTMLCanvasElement>()
  #failed = new Set<number>()
  #wanted: number[] = []
  #running: { page: number; task: { cancel(): void } | null } | null = null
  /** A picture is ready. */
  onready: (() => void) | null = null

  constructor(pdf: PdfPages) {
    this.#pdf = pdf
  }

  get(page: number) {
    return this.#kept.get(page)
  }

  /** The pages on screen now, the most wanted first, `width` pixels wide. What is not among them is left. */
  want(pages: number[], width: number) {
    this.#wanted = pages
    if (this.#running && !pages.includes(this.#running.page)) this.#running.task?.cancel()
    void this.#draw(width)
  }

  async #draw(width: number) {
    if (this.#running) return
    for (;;) {
      const page = this.#wanted.find((n) => !this.#kept.has(n) && !this.#failed.has(n))
      if (page === undefined) return
      const running: { page: number; task: { cancel(): void } | null } = (this.#running = { page, task: null })
      let source: Page | null = null
      try {
        source = (await this.#pdf.getPage(page + 1)) as Page
        if (!this.#wanted.includes(page)) continue
        const viewport = source.getViewport({ scale: width / source.getViewport({ scale: 1 }).width })
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        const task = source.render({ canvasContext: canvas.getContext('2d')!, viewport })
        running.task = task
        await task.promise
        this.#kept.set(page, canvas)
        for (const old of this.#kept.keys()) {
          if (this.#kept.size <= KEEP) break
          if (!this.#wanted.includes(old)) this.#kept.delete(old)
        }
        this.onready?.()
      } catch {
        // Cancelled, as it went out of sight; else it cannot be drawn, and is not tried again.
        if (this.#wanted.includes(page)) this.#failed.add(page)
      } finally {
        this.#running = null
        // A scan's pictures are large, and a phone has little memory. (The one on screen is wanted first, and keeps its own.)
        if (this.#wanted[0] !== page) source?.cleanup?.()
      }
      await new Promise((r) => setTimeout(r)) // a moment for the finger
      if (this.#running) return
    }
  }
}

const all = new WeakMap<PdfPages, PageThumbs>()
export function thumbsOf(pdf: PdfPages): PageThumbs {
  let thumbs = all.get(pdf)
  if (!thumbs) all.set(pdf, (thumbs = new PageThumbs(pdf)))
  return thumbs
}
