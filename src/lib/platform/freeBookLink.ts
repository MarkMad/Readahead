// Safe deep links and embedded reader bridge for the web version (`online.readaheadnow.com`).
// Deep links (`?book=<slug>`) accept only slugs in the hardcoded public-domain catalog (`FREE_BOOKS`).
// When embedded by readaheadnow.com/tools, the host may also hand over a locally converted/translated book's bytes.
import { findFreeBook, type FreeBook } from '../catalogs/freeBooks'
import { downloadBook, saveCatalogCover } from '../catalogs/opds'
import { SUPPORTED_EXTENSIONS, importBytes, listBooks, readMetadata, type Book } from '../library/library'
import { isWeb } from './platform'

const params = isWeb ? new URLSearchParams(window.location.search) : null
const embeddedFlag = isWeb && params?.get('embed') === '1' && window.parent !== window

const TRUSTED_EMBED_ORIGINS = new Set(['https://readaheadnow.com', 'https://www.readaheadnow.com'])
const MAX_LOCAL_BOOK_BYTES = 150 * 1024 * 1024

function isTrustedEmbedOrigin(origin: string): boolean {
  return TRUSTED_EMBED_ORIGINS.has(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
}

/** True when the web app was opened inside an embed frame (e.g. from readaheadnow.com/cozy or /tools). */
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

/** Import and open local bytes handed over from a trusted readaheadnow.com tool page (e.g., PDF to EPUB or Book Translator). */
async function importAndOpenLocal(
  name: string,
  bytes: Uint8Array,
  onState: (title: string | null) => void,
  onOpen: (book: Book) => void,
  onError: (reason: string) => void,
) {
  const cleanName = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim()
  const ext = cleanName.split('.').pop()?.toLowerCase() ?? ''
  if (!cleanName.includes('.') || !SUPPORTED_EXTENSIONS.includes(ext)) return
  if (!bytes.byteLength || bytes.byteLength > MAX_LOCAL_BOOK_BYTES) return

  const displayTitle = cleanName.slice(0, cleanName.lastIndexOf('.')) || cleanName
  onState(displayTitle)
  try {
    const { book, isNew } = await importBytes(cleanName, bytes)
    if (isNew) await readMetadata(book).catch(console.warn)
    onOpen((await listBooks()).find((b) => b.id === book.id) ?? book)
  } catch (e) {
    onError(e instanceof Error ? e.message : String(e))
  } finally {
    onState(null)
  }
}

/**
 * Watch for `?book=<slug>` on startup and embed messages when embedded inside readaheadnow.com.
 * Strictly ignores any slug outside `FREE_BOOKS`, and accepts local book bytes only from trusted origins.
 */
export function onFreeBookRequests(
  onState: (loadingTitle: string | null) => void,
  onOpen: (book: Book) => void,
  onError: (reason: string) => void,
  /** A book handed over to be changed (the website's EPUB editor page), rather than read. */
  onEdit?: (book: Book) => void,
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
    const data = e.data as { type?: string; slug?: unknown; name?: unknown; bytes?: unknown; edit?: unknown } | null
    if (!data?.type) return
    if (data.type === 'readahead-open-free-book' && typeof data.slug === 'string') {
      const free = findFreeBook(data.slug)
      if (free) void loadAndOpen(free, onState, onOpen, onError)
      return
    }
    if (data.type === 'readahead-open-local-book' && isTrustedEmbedOrigin(e.origin) && typeof data.name === 'string') {
      const raw = data.bytes instanceof Uint8Array ? data.bytes : data.bytes instanceof ArrayBuffer ? new Uint8Array(data.bytes) : null
      const edit = data.edit === true && /\.epub$/i.test(data.name) ? onEdit : undefined
      if (raw) void importAndOpenLocal(data.name, raw, onState, edit ?? onOpen, onError)
    }
  }
  window.addEventListener('message', onMessage)
  // Tell the parent page the embedded app is ready to receive slugs (and local tool files) without a reload.
  window.parent.postMessage({ type: 'readahead-embed-ready', localBook: true, editor: Boolean(onEdit) }, '*')
  return () => window.removeEventListener('message', onMessage)
}
