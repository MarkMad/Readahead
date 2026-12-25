import { t } from '../i18n'
import type { Names, Place } from './searchWords'

// English works in every language: it is what other apps have. A name of several words is written as its first.
const first = (name: string) => name.split(' ')[0]!
export const names: Names = {
  in: [t('search.in'), 'in'],
  for: [t('search.for'), 'for'],
  places: { notes: [first(t('search.notes')), 'notes'], bookmarks: [first(t('search.bookmarks')), 'bookmarks'], text: [first(t('search.text')), 'text', 'intext'] },
}

/** The library's search: what is written, and where it looks (nowhere picked: everywhere). It outlives the library page,
 *  so that coming back from something it found finds it as it was. */
export const search = $state({ text: '', places: [] as Place[], books: [] as string[], open: false })

export function clearSearch() {
  search.text = ''
  search.places = []
  search.books = []
  search.open = false
}

let kept = false
/** Something it found is being opened. */
export const keepSearch = () => (kept = true)
/** The library is shown: the search is new, unless it is come back to. */
export function arrive() {
  if (!kept) clearSearch()
  kept = false
}

/** A book that is to open with its own search running for these words. The reader takes it (Reader.svelte). */
export const wanted = $state({ book: '', words: '' })
export function lookInside(book: string, words: string) {
  wanted.book = book
  wanted.words = words
}
