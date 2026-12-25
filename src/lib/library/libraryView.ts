import { t } from '../i18n'
// What the library page shows: which books, and in which order.
import type { Book } from './library'
import { booksWithin, type Folder } from './folders'
import type { IconName } from '../ui/Icon.svelte'
import { ago } from '../sync/sync.svelte'

export type Sort = 'recent' | 'added' | 'title' | 'author' | 'progress'
export type Layout = 'grid' | 'list'

/** Icon and labels describing a book's sync state. */
export function bookSyncInfo(book: Book): { icon: IconName; short: string; long: string } {
  if (!book.syncEnabled) return { icon: 'cloudOff', short: t('card.thisDevice'), long: t('book.notSynced') }
  if (book.syncedAt) return { icon: 'cloud', short: t('card.synced'), long: t('book.syncedAgo', { ago: ago(book.syncedAt) }) }
  return { icon: 'cloudWait', short: t('card.waiting'), long: t('book.waitingSync') }
}

export const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: t('lib.sortRecent') },
  { id: 'added', label: t('lib.sortAdded') },
  { id: 'title', label: t('lib.sortTitle') },
  { id: 'author', label: t('lib.sortAuthor') },
  { id: 'progress', label: t('lib.sortProgress') },
]

/** Read: marked so, or read to the end and not marked unread since. */
export const isFinished = (b: Book) => b.read ?? b.progress >= 0.995
export const isReading = (b: Book) => !!b.lastReadAt && !isFinished(b)

/** The most recently read unfinished book: the one "Continue reading" offers. */
export function currentBook(books: Book[]): Book | undefined {
  return books.filter(isReading).sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0))[0]
}

const ORDER: Record<Sort, (a: Book, b: Book) => number> = {
  recent: (a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt),
  added: (a, b) => b.addedAt - a.addedAt,
  title: (a, b) => a.title.localeCompare(b.title),
  // Books without an author go last.
  author: (a, b) => (a.author || '￿').localeCompare(b.author || '￿'),
  progress: (a, b) => b.progress - a.progress,
}

/** The books that match the search, in the chosen order, with the pinned ones first and the read ones last. */
export function visibleBooks(books: Book[], query: string, sort: Sort, pinned: string[]): Book[] {
  const q = query.trim().toLowerCase()
  const list = books.filter((b) => !q || [b.title, b.author, ...b.tags].some((text) => text.toLowerCase().includes(q)))
  const rank = (b: Book) => (pinned.includes(b.id) ? 0 : isFinished(b) ? 2 : 1)
  return list.sort((a, b) => rank(a) - rank(b) || ORDER[sort](a, b))
}

/** The covers a folder's tile shows: its first books in the shelf's order, those in its subfolders too. */
const TILE_COVERS = 4
export const tileBooks = (books: Book[], folders: Folder[], folder: string, sort: Sort, pinned: string[]) =>
  visibleBooks(booksWithin(books, folders, folder), '', sort, pinned).slice(0, TILE_COVERS)
