// Curated public-domain classics from Project Gutenberg. Shared between the web app (which strictly allowlists
// `?book=<slug>` deep links so only free public-domain books can ever be loaded from a URL) and the marketing website's
// interactive tools (/cozy, /how-long, /speed-test).
import raw from './freeBooks.json'

export type FreeBookFolder = 'russian' | 'gothic' | 'classics' | 'adventure'
export type KokoroSample = 'war-and-peace' | 'pride-and-prejudice' | 'frankenstein' | 'moby-dick'

export interface FreeBookEntry {
  slug: string
  gutenbergId: number
  title: string
  author: string
  year: number
  words: number
  pages: number
  folder: FreeBookFolder
  color: [number, number, number]
  sample: KokoroSample
  description: string
  excerpt: string
}

export interface FreeBook extends FreeBookEntry {
  epubUrl: string
  coverUrl: string
}

const GUTENBERG_EPUB = (id: number) => `https://www.gutenberg.org/ebooks/${id}.epub3.images`
const GUTENBERG_COVER = (id: number) => `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg`

export const FREE_BOOKS: readonly FreeBook[] = (raw as FreeBookEntry[]).map((b) => ({
  ...b,
  epubUrl: GUTENBERG_EPUB(b.gutenbergId),
  coverUrl: GUTENBERG_COVER(b.gutenbergId),
}))

const bySlug = new Map(FREE_BOOKS.map((b) => [b.slug, b]))

/** Look up a free public-domain book by its allowlisted slug; returns null for anything else. */
export function findFreeBook(slug: string | null | undefined): FreeBook | null {
  if (!slug) return null
  return bySlug.get(slug.trim().toLowerCase()) ?? null
}
