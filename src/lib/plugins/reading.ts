import type { Book } from '../library/library'

/** Where the reader is in the open book, as plugins see it. */
export interface Position {
  cfi: string
  /** 0..1 through the book. */
  progress: number
  chapter: string
  page: number | null
  pages: number | null
}

export type Kind = 'highlights' | 'bookmarks' | 'characters'

/** The open book, for plugins: what the reader (Reader.svelte) lets them do with it. */
export interface Reading {
  book: Book
  /** Comics and PDFs: their pages are pictures, with no text to restyle. */
  fixedLayout: boolean
  position(): Position | null
  goTo(cfi: string): Promise<void>
  next(): Promise<void>
  previous(): Promise<void>
  /** The chapters on screen. */
  docs(): Document[]
  /** The words on the page. */
  pageText(): string
  /** A plugin (in any window) changed one of the book's lists: read it again. */
  changed(kind: Kind): void
}

let now: Reading | null = null
const listeners = new Set<(book: Reading | null, before: Reading | null) => void>()

export const reading = () => now

/** The reader opened a book (or closed it: null). */
export function setReading(next: Reading | null) {
  const before = now
  now = next
  for (const f of listeners) f(next, before)
}

export function onReading(f: (book: Reading | null, before: Reading | null) => void) {
  listeners.add(f)
  return () => void listeners.delete(f)
}
