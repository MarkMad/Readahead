// Shared public-domain classics catalog, imported directly from the app's allowlist so the website and web app
// always agree on slugs, word counts, and verified Project Gutenberg editions.
import raw from '../../../src/lib/catalogs/freeBooks.json'
import type { Lang } from './site'

export type FreeBookFolder = 'russian' | 'gothic' | 'classics' | 'adventure'
export type KokoroSample = 'war-and-peace' | 'pride-and-prejudice' | 'frankenstein' | 'moby-dick'

export interface FreeBook {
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

export const FREE_BOOKS: readonly FreeBook[] = raw as FreeBook[]

export const FOLDER_NAMES: Record<Lang, Record<FreeBookFolder, string>> = {
  en: { russian: 'Russian Classics', classics: 'Classics', gothic: 'Gothic', adventure: 'Adventure & Mystery' },
  ru: { russian: 'Русская классика', classics: 'Классика', gothic: 'Готика', adventure: 'Приключения и детектив' },
  ro: { russian: 'Clasici ruși', classics: 'Clasici', gothic: 'Gotic', adventure: 'Aventură și mister' },
  fr: { russian: 'Classiques russes', classics: 'Classiques', gothic: 'Gothique', adventure: 'Aventure et mystère' },
}
