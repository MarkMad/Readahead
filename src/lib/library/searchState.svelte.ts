import { t } from '../i18n'
import type { Picked } from './searchScope'
import type { Names, Place } from './searchWords'

// English works in every language: it is what other apps have. A name of several words is written as its first.
const first = (name: string) => name.split(' ')[0]!
export const names: Names = {
  in: [t('search.in'), 'in'],
  for: [t('search.for'), 'for'],
  places: { notes: [first(t('search.notes')), 'notes'], bookmarks: [first(t('search.bookmarks')), 'bookmarks'], text: [first(t('search.text')), 'text', 'intext'] },
}

const nobody: Picked = new Set()
/** The library's search: what is written, and where it looks (nowhere picked: everywhere). It outlives the library page,
 *  so that coming back from something it found finds it as it was. */
export const search = $state({
  text: '',
  places: [] as Place[],
  /** The books picked to look in. Replaced, never changed. */
  books: nobody,
  open: false,
  /** The lists shown whole, the books folded, and how far the panel is scrolled. */
  whole: [] as string[],
  folded: [] as string[],
  top: 0,
})

/** Other words: the lists begin anew. */
export function freshLists() {
  search.whole = []
  search.folded = []
  search.top = 0
}

export function clearSearch() {
  search.text = ''
  search.places = []
  search.books = nobody
  search.open = false
  freshLists()
}

let kept = false
/** Something it found is being opened. */
export const keepSearch = () => (kept = true)
/** The library is shown: the search is new, unless it is come back to. */
export function arrive() {
  if (!kept) clearSearch()
  kept = false
}

/** A book opened at a place in its text: its own search goes on from there. The reader takes it (Reader.svelte). */
export const wanted = $state({ book: '', words: '', cfi: '' })
export const lookInside = (book: string, words: string, cfi: string) => Object.assign(wanted, { book, words, cfi })
