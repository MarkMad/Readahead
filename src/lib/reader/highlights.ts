import { t } from '../i18n'
import { invoke } from '@tauri-apps/api/core'
import { settings } from '../settings/settings.svelte'

export type HighlightStyle = 'highlight' | 'underline' | 'squiggly'

/** The five colours on offer. Highlights store the id; the shade is the reader's choice (Settings → Theme). */
export const HIGHLIGHT_COLORS = [
  { id: 'yellow', label: t('hl.colourN', { n: 1 }) },
  { id: 'green', label: t('hl.colourN', { n: 2 }) },
  { id: 'blue', label: t('hl.colourN', { n: 3 }) },
  { id: 'pink', label: t('hl.colourN', { n: 4 }) },
  { id: 'purple', label: t('hl.colourN', { n: 5 }) },
] as const

export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number]['id']

export const colorValue = (id: string) =>
  settings.highlightColors[Math.max(0, HIGHLIGHT_COLORS.findIndex((c) => c.id === id))]

/** A highlighted passage, as the Rust library stores it. */
export interface Highlight {
  /** foliate's address of the selected range; unique within a book. */
  cfi: string
  /** Index of the chapter (spine item) the passage is in. */
  section: number
  color: HighlightColor
  style: HighlightStyle
  text: string
  /** 0..1 through the book where the passage starts; null until worked out. */
  progress: number | null
  createdAt: number
  /** The reader's own words on it; '' or missing if none. */
  note?: string | null
}

export const listHighlights = (bookId: string) =>
  invoke<Highlight[]>('list_highlights', { bookId })

/** A highlight with the book it is in. */
export interface NoteEntry extends Highlight {
  bookId: string
}

export const listAllHighlights = () => invoke<NoteEntry[]>('list_all_highlights')

export const saveHighlight = (bookId: string, h: Omit<Highlight, 'createdAt'>) =>
  invoke<void>('save_highlight', { bookId, ...h })

export const setHighlightProgress = (bookId: string, cfi: string, progress: number) =>
  invoke<void>('set_highlight_progress', { bookId, cfi, progress })

export const deleteHighlight = (bookId: string, cfi: string) =>
  invoke<void>('delete_highlight', { bookId, cfi })
