// Safe deep links and embedded reader bridge for the web version (`online.readaheadnow.com`).
// Only slugs in the hardcoded public-domain catalog (`FREE_BOOKS`) are accepted — arbitrary URLs are never fetched.
import { findFreeBook, type FreeBook } from '../catalogs/freeBooks'
import { downloadBook, saveCatalogCover } from '../catalogs/opds'
import { listBooks, readMetadata, type Book } from '../library/library'
import { isWeb } from './platform'

const params = isWeb ? new URLSearchParams(window.location.search) : null
const embeddedFlag = isWeb && params?.get('embed') === '1' && window.parent !== window

/** True when the web app was opened inside an embed frame (e.g. from readaheadnow.com/cozy). */
export const isEmbedded = () => embeddedFlag

/** Ask the enclosing page (if embedded) to close the reader overlay and return to the 3D room or tool. */
export function notifyEmbedClose(): boolean {
  if (!embeddedFlag) return false
  window.parent.postMessage({ type: 'readahead-embed-close' }, '*')
  return true
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Download (if not already in the browser library) and open a verified public-domain classic. */
async function loadAndOpen(free: FreeBook, onState: (title: string | null) => void, onOpen: (book: Book) => void, onError: (reason: string) => void) {
  onState(free.title)
  try {
    const existing = (await listBooks()).find((b) => norm(b.title) === norm(free.title) && (!b.author || norm(b.author).includes(norm(free.author).split(' ').at(-1) ?? '')))
    if (existing) {
      onOpen(existing)
      return
    }
    const { book, isNew } = await downloadBook({ url: free.epubUrl, format: 'epub' }, free.title)
    if (isNew) {
      await readMetadata(book).catch(console.warn)
      const fresh = (await listBooks()).find((b) => b.id === book.id) ?? book
      if (!fresh.coverPath) await saveCatalogCover(fresh.id, free.coverUrl).catch(() => {})
      onOpen((await listBooks()).find((b) => b.id === book.id) ?? fresh)
    } else {
      onOpen(book)
    }
  } catch (e) {
    onError(e instanceof Error ? e.message : String(e))
  } finally {
    onState(null)
  }
}

/**
 * Watch for `?book=<slug>` on startup and `{ type: 'readahead-open-free-book', slug }` messages when embedded.
 * Strictly ignores any slug outside `FREE_BOOKS`.
 */
export function onFreeBookRequests(
  onState: (loadingTitle: string | null) => void,
  onOpen: (book: Book) => void,
  onError: (reason: string) => void,
): () => void {
  if (!isWeb) return () => {}

  const initial = findFreeBook(params?.get('book'))
  if (params?.has('book')) {
    const clean = new URL(window.location.href)
    clean.searchParams.delete('book')
    window.history.replaceState(null, '', clean.pathname + clean.search + clean.hash)
  }
  if (initial) void loadAndOpen(initial, onState, onOpen, onError)

  if (!embeddedFlag) return () => {}
  const onMessage = (e: MessageEvent) => {
    const data = e.data as { type?: string; slug?: unknown } | null
    if (data?.type !== 'readahead-open-free-book' || typeof data.slug !== 'string') return
    const free = findFreeBook(data.slug)
    if (free) void loadAndOpen(free, onState, onOpen, onError)
  }
  window.addEventListener('message', onMessage)
  // Tell the parent page the embedded app is ready to receive slugs without a reload.
  window.parent.postMessage({ type: 'readahead-embed-ready' }, '*')
  return () => window.removeEventListener('message', onMessage)
}
