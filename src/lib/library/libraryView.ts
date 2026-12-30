import { t } from '../i18n'
// What the library page shows: which books, and in which order.
import type { Book } from './library'
import { booksWithin, type Folder } from './folders'
import { compareCustomOrder } from './customOrder'
import type { IconName } from '../ui/Icon.svelte'
import { ago } from '../sync/sync.svelte'
import { SYNC_STATES } from '../sync/states'

export type Sort = 'recent' | 'added' | 'title' | 'author' | 'progress' | 'custom'
export type Layout = 'grid' | 'list'

/** Icon and labels describing a book's sync state. */
export function bookSyncInfo(book: Book): { icon: IconName; short: string; long: string; about: (place: string) => string } {
  const [synced, waiting, off] = SYNC_STATES
  const of = ({ icon, name, about }: (typeof SYNC_STATES)[number], long: string) =>
    ({ icon, short: t(name), long, about: (place: string) => t(about, { place }) })
  if (!book.syncEnabled) return of(off, t('book.notSynced'))
  if (book.syncedAt) return of(synced, t('book.syncedAgo', { ago: ago(book.syncedAt) }))
  return of(waiting, t('book.waitingSync'))
}

export const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: t('lib.sortRecent') },
  { id: 'added', label: t('lib.sortAdded') },
  { id: 'title', label: t('lib.sortTitle') },
  { id: 'author', label: t('lib.sortAuthor') },
  { id: 'progress', label: t('lib.sortProgress') },
  { id: 'custom', label: t('lib.sortCustom') },
]

/** Read: marked so, or read to the end and not marked unread since. */
export const isFinished = (b: Book) => b.read ?? b.progress >= 0.995
export const isReading = (b: Book) => !!b.lastReadAt && !isFinished(b)

/** The most recently read unfinished book: the one "Continue reading" offers. */
export function currentBook(books: Book[]): Book | undefined {
  return books.filter(isReading).sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0))[0]
}

const ORDER: Record<Exclude<Sort, 'custom'>, (a: Book, b: Book) => number> = {
  recent: (a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt),
  added: (a, b) => b.addedAt - a.addedAt,
  title: (a, b) => a.title.localeCompare(b.title),
  // Books without an author go last.
  author: (a, b) => (a.author || '￿').localeCompare(b.author || '￿'),
  progress: (a, b) => b.progress - a.progress,
}

/** The books that match the search, in the chosen order, with the pinned ones first and the read ones last (except in
 *  custom order, where explicitly ordered books stay wherever the reader put them). */
export function visibleBooks(books: Book[], query: string, sort: Sort, pinned: string[]): Book[] {
  const q = query.trim().toLowerCase()
  const list = books.filter((b) => !q || [b.title, b.author, ...b.tags].some((text) => text.toLowerCase().includes(q)))
  const rank = (b: Book) => (pinned.includes(b.id) ? 0 : isFinished(b) ? 2 : 1)
  if (sort === 'custom') {
    return list.sort((a, b) => compareCustomOrder(a, b, (x, y) => rank(x) - rank(y) || ORDER.recent(x, y)))
  }
  return list.sort((a, b) => rank(a) - rank(b) || ORDER[sort](a, b))
}

/** Folders in alphabetical order, or in the reader's custom order when chosen. */
export function sortFolders(folders: Folder[], sort: Sort): Folder[] {
  const byName = (a: Folder, b: Folder) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id)
  if (sort === 'custom') return [...folders].sort((a, b) => compareCustomOrder(a, b, byName))
  return [...folders].sort(byName)
}

export type ShelfItem =
  | { kind: 'folder'; id: string; sortOrder: number | null; folder: Folder }
  | { kind: 'book'; id: string; sortOrder: number | null; book: Book }

/**
 * Folders and books together on one shelf (when folders are shown as tiles).
 * In standard sorts folders stay first; in Custom sort, explicitly ordered folders and books interleave freely by
 * their shared `sortOrder`, while unordered ones keep the default folders-then-books order.
 */
export function shelfItems(folders: Folder[], books: Book[], sort: Sort): ShelfItem[] {
  const items = [
    ...folders.map((folder, index) => ({ kind: 'folder' as const, id: folder.id, sortOrder: folder.sortOrder ?? null, folder, index })),
    ...books.map((book, index) => ({ kind: 'book' as const, id: book.id, sortOrder: book.sortOrder ?? null, book, index: folders.length + index })),
  ]
  if (sort === 'custom') items.sort((a, b) => compareCustomOrder(a, b, (x, y) => x.index - y.index))
  return items
}

/** The covers a folder's tile shows: its first books in the shelf's order, those in its subfolders too. */
const TILE_COVERS = 4
export const tileBooks = (books: Book[], folders: Folder[], folder: string, sort: Sort, pinned: string[]) =>
  visibleBooks(booksWithin(books, folders, folder), '', sort, pinned).slice(0, TILE_COVERS)
