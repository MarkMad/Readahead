import { keeper } from './kept'

/**
 * Something a plugin has at words in a book, such as a recording. The app shows it at the end of the words in the book, in
 * the menu over them, and under them in the lists of notes.
 */
export interface Sign {
  bookId: string
  cfi: string
  /** The chapter the words are in. */
  section: number
  /** A few words on it, such as how long the recording is. */
  label: string
}

/** `stamp`: which items the plugin had when it said so (plugins.ts, itemsStamp). */
const kept = keeper<{ name: string; icon: string; stamp: string; signs: Sign[] }>('plugin-signs')
export const keptSigns = kept.read
export const keepSigns = kept.change
export const keepSignsOf = kept.onlyOf
