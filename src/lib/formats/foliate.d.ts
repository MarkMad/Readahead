// foliate-js ships plain JS with no types; declare just what we use.
import type { PageCrop } from './pdfCrop'

/** A zero-based position out of a total, as foliate reports it. */
export interface PageInfo {
  current: number
  next?: number
  total: number
  /** True while the total is still a guess, not measured. */
  estimated?: boolean
}

export interface FoliateRelocate {
  fraction: number
  /** Book-wide "pages": foliate splits the text into fixed-size chunks (1500 chars). */
  location?: PageInfo
  /** Spine section (chapter file) index out of the section count. */
  section?: PageInfo
  /** Estimated minutes left in the section and in the book. */
  time?: { section: number; total: number }
  tocItem?: { label: string; href: string }
  cfi: string
  /** The text on screen. */
  range?: Range
  /** Why foliate relocated ('page', 'snap', 'scroll', 'navigation', 'selection', 'anchor'). */
  reason?: string
}

export interface TocItem {
  label: string
  href?: string
  subitems?: TocItem[] | null
}

/** The player of an EPUB 3 book's narration (vendor/foliate-js/epub.js). */
export interface MediaOverlay extends EventTarget {
  /** Play from the first passage of section `index` that passes `filter`. */
  start(index: number, filter?: (item: { text: string }, i: number, items: { text: string }[]) => boolean): Promise<void>
  pause(): void
  resume(): void
  stop(): void
  prev(): void
  next(): void
  setVolume(volume: number): void
  setRate(rate: number): void
}

export interface FoliateView extends HTMLElement {
  book: {
    metadata?: { title?: string | Record<string, string>; author?: unknown }
    /** In a PDF only: finding its words on its pages. */
    words?: object
    sections: {
      size?: number
      linear?: string
      resolveHref?: (href: string) => string
      createDocument?: () => Promise<Document> | Document
    }[]
    toc?: TocItem[] | null
    resolveHref?: (href: string) =>
      | { index: number; anchor: (doc: Document) => Element | Range | number | null | undefined }
      | Promise<{ index: number; anchor: (doc: Document) => Element | Range | number | null | undefined } | null>
      | null
    isExternal?: (uri: string) => boolean
    /** 'rtl' for a book read from right to left. */
    dir?: string
    destroy?: () => void
  }
  /** EPUB 3 narration (media overlays): set when the book has audio synced to its text. */
  mediaOverlay?: MediaOverlay | null
  isFixedLayout: boolean
  /** The latest reported location (set when the book relocates). */
  lastLocation?: { cfi?: string; range?: Range } | null
  /** Where you have jumped from: links, footnotes and other jumps are recorded; page turns are not. */
  history: {
    pushState(state: string | number | { fraction: number }): void
    replaceState(state: string | number | { fraction: number }): void
    back(): void
    forward(): void
    readonly canGoBack: boolean
    readonly canGoForward: boolean
    addEventListener(type: 'index-change', listener: () => void): void
  }
  renderer: HTMLElement & {
    /** Text: the chapter on screen stays until the next one is ready. */
    keepUntilReady?: boolean
    atEnd?: boolean
    scrolled?: boolean
    /** Readahead patch: hold the page still (paginated flow) while a selection is dragged. */
    pinScroll?(on: boolean): void
    getContents?(): { doc: Document; index?: number }[]
    scrollToAnchor?(anchor: Range | Element | number, select?: boolean): Promise<void>
    scrollBy?(dx: number, dy: number): void
    /** Text that scrolls: how far down it is, how high it is and how high the window, in pixels (not a fixed layout). */
    start?: number
    viewSize?: number
    size?: number
    /** Readahead patch: put it at a place, over and over as it moves by itself. */
    scrollOn?(to: number): void
    /** Re-run the layout after changing an attribute that doesn't do so itself. */
    render?(): void
    /** Jump to a section; a numeric `anchor` is a 0..1 position inside it. */
    goTo(target: { index: number; anchor?: number }): Promise<void>
    page?: number
    pages?: number
    setStyles?: (css: string) => void
    /** Readahead patch: for a page that curls as it turns (vendor/foliate-js/page-curl.js), the colour of its paper. */
    paperOf?: (() => string) | null
    /** Text only: where the paper is in the window. */
    leafOf?: (() => { x: number; y: number; w: number; h: number }) | null
    /** PDFs: side by side, one page at a time, or all in one scrolling column (vendor/foliate-js/fixed-layout.js). */
    setLayout?: (
      mode: 'pages' | 'single' | 'scroll',
      options?: { across: number; cover: boolean; gap: number; rowGap: number; sides: number; crop: PageCrop | null },
    ) => Promise<void>
    /** PDFs: where reading begins, if not at the top of the page: its second area (see PageCrop) is on show. */
    firstWords?: Range | null
    /** PDFs: a page in two areas is open twice. These words, on the one that shows them. */
    inSight?(range: Range): Range
    /** PDFs: bring words of a page that is open into view. */
    showWords?(range: Range): Promise<void>
    /** The scale at which the pages just fit: the window's width when scrolling, the whole window when turning. */
    fitScale?: number
    /** The scrolling layout: the scale the pages are shown at. */
    scale?: number
    /** The scrolling layout: the least the pages may be zoomed out to. */
    minScale?: number
  }
  open(book: File | string | object): Promise<void>
  init(opts: { lastLocation?: string | null; showTextStart?: boolean }): Promise<void>
  goTo(target: string | number): Promise<void>
  /** `value` is a CFI; any other fields (colour, style) come back in "draw-annotation". */
  addAnnotation(annotation: { value: string; [key: string]: unknown }): Promise<unknown>
  deleteAnnotation(annotation: { value: string }): Promise<unknown>
  getCFI(index: number, range?: Range): string
  /** Yields { progress } while it works, { label, subitems } per chapter with matches, then 'done'. */
  search(opts: { query: string; matchCase?: boolean; matchWholeWords?: boolean }): AsyncGenerator<unknown>
  clearSearch(): void
  goToFraction(fraction: number): Promise<void>
  /** The same, without a place in the history. */
  showFraction(fraction: number): Promise<void>
  getSectionFractions(): number[]
  resolveNavigation(target: string | number): { index?: number } | null
  prev(): Promise<void>
  next(): Promise<void>
  goLeft(): Promise<void>
  goRight(): Promise<void>
  close(): void
}
