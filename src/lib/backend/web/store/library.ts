// The library's commands (src-tauri/src/library.rs): books, their files and covers, reading position, highlights and
// bookmarks. The SQL is the desktop app's.

import type { Ctx, Handler, Raw } from './context'
import type { Db } from './db'
import { SUPPORTED, UNTITLED, bookId, downloadFormat, nameParts, sniffFormat } from './format'
import { Tree, allTags } from './organize'

export interface BookDetails {
  series: string
  seriesIndex: string
  publisher: string
  language: string
  published: string
  isbn: string
  description: string
  genres: string[]
}

const NO_DETAILS: BookDetails = { series: '', seriesIndex: '', publisher: '', language: '', published: '', isbn: '', description: '', genres: [] }

interface BookRow {
  id: string
  title: string
  author: string
  format: string
  cover: string | null
  added_at: number
  last_read_at: number | null
  location: string | null
  progress: number
  page: number | null
  total_pages: number | null
  sync_enabled: number
  synced_at: number | null
  folder_id: string | null
  read: number | null
  sort_order: number | null
  details: string | null
}

const now = () => Date.now()
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

function detailsFrom(json: string | null): BookDetails {
  try {
    const parsed = json ? JSON.parse(json) : {}
    return { ...NO_DETAILS, ...parsed, genres: Array.isArray(parsed.genres) ? parsed.genres.filter((g: unknown): g is string => typeof g === 'string') : [] }
  } catch {
    return { ...NO_DETAILS, genres: [] }
  }
}

/** The details as stored: nothing when there are none. */
function detailsToJson(d: BookDetails): string | null {
  const merged: BookDetails = { ...NO_DETAILS, ...d, genres: Array.isArray(d.genres) ? d.genres : [] }
  const hasText = (['series', 'seriesIndex', 'publisher', 'language', 'published', 'isbn', 'description'] as const).some((k) => !!merged[k])
  if (!hasText && !merged.genres.length) return null
  const out: Record<string, unknown> = {
    series: merged.series,
    seriesIndex: merged.seriesIndex,
    publisher: merged.publisher,
    language: merged.language,
    published: merged.published,
    isbn: merged.isbn,
    description: merged.description,
  }
  if (merged.genres.length) out.genres = merged.genres
  return JSON.stringify(out)
}

/** Books as the app takes them: with the cover as a link, the folder that still exists, and the tags. */
async function present(c: Ctx, rows: BookRow[]) {
  const covers = new Map<string, string | null>()
  await Promise.all([...new Set(rows.map((r) => r.cover).filter((n): n is string => !!n))].map(async (n) => covers.set(n, await c.covers.url(n))))
  const tree = Tree.load(c.db)
  const tags = allTags(c.db)
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    author: r.author,
    format: r.format,
    coverPath: (r.cover && covers.get(r.cover)) || null,
    addedAt: r.added_at,
    lastReadAt: r.last_read_at,
    location: r.location,
    progress: r.progress,
    page: r.page,
    totalPages: r.total_pages,
    syncEnabled: r.sync_enabled !== 0,
    syncedAt: r.synced_at,
    folderId: tree.resolve(r.folder_id),
    tags: tags.get(r.id) ?? [],
    read: r.read === null ? null : r.read !== 0,
    sortOrder: r.sort_order ?? null,
    details: detailsFrom(r.details),
  }))
}

async function getBook(c: Ctx, id: string) {
  const row = c.db.one<BookRow>('SELECT * FROM books WHERE id = ?1', id)
  return row ? (await present(c, [row]))[0] : undefined
}

function formatOf(c: Ctx, id: string): string {
  const row = c.db.one<{ format: string }>('SELECT format FROM books WHERE id = ?1', id)
  if (!row) throw new Error(`No book with id ${id}`)
  return row.format
}

export const bookFile = (id: string, format: string) => `${id}.${format}`
export const originalFile = (id: string, format: string) => `${id}.original.${format}`
const versionIndex = (id: string) => `${id}.versions.json`
export const versionFile = (id: string, versionId: string, format: string) => `${id}.ver.${versionId}.${format}`

interface BookVersion {
  id: string
  label: string
  savedAt: number
  size: number
}

let versionSeq = 0
const enc = new TextEncoder()
const dec = new TextDecoder()

export async function readVersionList(c: Ctx, id: string): Promise<BookVersion[]> {
  const bytes = await c.blobs.read('books', versionIndex(id))
  if (!bytes) return []
  try {
    return JSON.parse(dec.decode(bytes)) as BookVersion[]
  } catch {
    return []
  }
}

export async function writeVersionList(c: Ctx, id: string, list: BookVersion[]) {
  if (!list.length) await c.blobs.remove('books', versionIndex(id)).catch(() => {})
  else await c.blobs.write('books', versionIndex(id), enc.encode(JSON.stringify(list)))
}

/** Store the bytes as a new book (or find the existing one with the same content). */
export async function addBook(c: Ctx, bytes: Uint8Array, format: string, title: string) {
  const id = await bookId(bytes)
  const have = await getBook(c, id)
  if (have) {
    // Imported again with a name where it had none: take the name.
    if (have.title === UNTITLED && title !== UNTITLED) {
      c.db.run('UPDATE books SET title = ?2 WHERE id = ?1', id, title)
      return { book: (await getBook(c, id))!, isNew: false }
    }
    return { book: have, isNew: false }
  }
  await c.blobs.write('books', bookFile(id, format), bytes)
  c.db.tx(() => {
    // Synced from the start, unless Settings → Sync says not to.
    c.db.run(
      "INSERT INTO books (id, title, format, added_at, sync_enabled) VALUES (?1, ?2, ?3, ?4, COALESCE((SELECT value FROM meta WHERE key = 'sync.new'), '1') <> '0')",
      id, title, format, now(),
    )
    // Imported again after being removed: it is wanted after all.
    c.db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind IN ('book', 'left')", id)
    c.db.run('DELETE FROM excluded WHERE book_id = ?1', id)
  })
  return { book: (await getBook(c, id))!, isNew: true }
}

/** Why a book is being deleted, which decides what syncing does about it. */
export type Removal = 'everywhere' | 'this-device' | 'follow'

export async function removeBook(c: Ctx, id: string, why: Removal) {
  const format = formatOf(c, id)
  const cover = c.db.one<{ cover: string | null }>('SELECT cover FROM books WHERE id = ?1', id)?.cover
  c.db.tx(() => {
    for (const table of ['highlights', 'bookmarks', 'characters', 'book_tags']) c.db.run(`DELETE FROM ${table} WHERE book_id = ?1`, id)
    // That it was taken out of sync is still to be told, or its copy would stay stored.
    c.db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind != 'left'", id)
    // What was read stays in the statistics, and stays on this device if the book did.
    c.db.run('UPDATE reading_sessions SET private = 1 WHERE book_id = ?1 AND ?1 IN (SELECT id FROM books WHERE sync_enabled = 0)', id)
    c.db.run('DELETE FROM books WHERE id = ?1', id)
    if (why === 'everywhere') c.db.run("INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'book', '', ?2)", id, now())
    if (why === 'this-device') c.db.run('INSERT OR IGNORE INTO excluded (book_id) VALUES (?1)', id)
  })
  // Files are best-effort: the catalogue row is what matters.
  await c.blobs.remove('books', bookFile(id, format)).catch(() => {})
  await c.blobs.remove('books', originalFile(id, format)).catch(() => {})
  const versions = await readVersionList(c, id)
  for (const v of versions) await c.blobs.remove('books', versionFile(id, v.id, format)).catch(() => {})
  await c.blobs.remove('books', versionIndex(id)).catch(() => {})
  if (cover) {
    c.covers.forget(cover)
    await c.blobs.remove('covers', cover).catch(() => {})
  }
}

/** Keep a book in sync from now on. */
export function startSync(db: Db, id: string) {
  db.tx(() => {
    // It counts as added now, so a removal made elsewhere meanwhile doesn't take it away. And as added after it was taken
    // out of sync, even by a device whose clock is ahead.
    db.run(
      `UPDATE books SET sync_enabled = 1, synced_at = NULL, sync_since = MAX(?2, COALESCE(
           (SELECT deleted_at + 1 FROM tombstones WHERE book_id = ?1 AND kind = 'left'), 0)) WHERE id = ?1`,
      id, now(),
    )
    db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'left'", id)
  })
}

/**
 * Take a book out of sync at this time: what is stored of it is deleted, and the other devices keep their copy without
 * syncing it. Not if it was added later than that, or is not synced here; tells whether it was done.
 */
export function leaveSync(db: Db, id: string, at: number): boolean {
  return db.tx(() => {
    const synced = db.one('SELECT id FROM books WHERE id = ?1 AND sync_enabled = 1 AND COALESCE(sync_since, added_at) <= ?2', id, at)
    if (!synced) return false
    db.run('UPDATE books SET sync_enabled = 0, synced_at = NULL, file_stored_at = 0 WHERE id = ?1', id)
    db.run("INSERT OR REPLACE INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'left', '', ?2)", id, at)
    return true
  })
}

/** Put the edited `bytes` in place of the book's file, keeping the file as it came the first time. */
async function replaceFile(c: Ctx, id: string, bytes: Uint8Array): Promise<number> {
  if (!bytes.length) throw new Error('The edited book is empty')
  const format = formatOf(c, id)
  if (!(await c.blobs.exists('books', originalFile(id, format)))) {
    const first = await c.blobs.read('books', bookFile(id, format))
    if (first) await c.blobs.write('books', originalFile(id, format), first)
  }
  await c.blobs.write('books', bookFile(id, format), bytes)
  const at = now()
  c.db.run('UPDATE books SET file_at = ?2 WHERE id = ?1', id, at)
  return at
}

async function keepCover(c: Ctx, name: string, id: string, bytes: Uint8Array): Promise<string> {
  await c.blobs.write('covers', name, bytes)
  const old = c.db.one<{ cover: string | null }>('SELECT cover FROM books WHERE id = ?1', id)?.cover
  c.db.run('UPDATE books SET cover = ?2 WHERE id = ?1', id, name)
  // The same name keeps its place but not its picture.
  c.covers.forget(name)
  if (old && old !== name) {
    c.covers.forget(old)
    await c.blobs.remove('covers', old).catch(() => {})
  }
  return (await c.covers.url(name))!
}

/** Keep a picture as a book's cover; returns the link to show it by. */
export const setCover = (c: Ctx, id: string, ext: string, bytes: Uint8Array) => keepCover(c, `${id}.${ext}`, id, bytes)

const header = (raw: Raw, name: string) => raw.headers[name]

const COVER_TYPES: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' }

const commands: Record<string, Handler> = {
  /** The file's bytes are the body; `name` is what it was called. */
  async import_file(c, { name }: { name: string }, raw) {
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
    if (!name.includes('.') || !SUPPORTED.includes(ext)) throw new Error(`Unsupported file type: ${name}`)
    if (!raw.body) throw new Error('No file')
    const stem = name.slice(0, name.lastIndexOf('.'))
    return addBook(c, raw.body, ext, stem || UNTITLED)
  },

  /** A file that came with no usable name (a catalog's download): the format is told, or worked out from the bytes. */
  async import_bytes(c, { name, format }: { name: string; format?: string }, raw) {
    if (!raw.body) throw new Error('No file')
    const { title, ext } = nameParts(name)
    const kind = SUPPORTED.includes(format ?? '') ? format! : SUPPORTED.includes(ext) ? ext : sniffFormat(raw.body)
    if (!kind) throw new Error('That does not look like a supported book')
    return addBook(c, raw.body, kind, title)
  },

  /** A book a plugin has made. The header `x-book-name` is what to call it, percent-encoded. */
  async import_book_bytes(c, _args, raw) {
    const { title, ext } = nameParts(header(raw, 'x-book-name') ?? '')
    if (!SUPPORTED.includes(ext)) throw new Error('That is not a kind of book Readahead reads')
    if (!raw.body?.length) throw new Error('The book is empty')
    return addBook(c, raw.body, ext, title)
  },

  /** What a catalog offered: the bytes are the download, `format` what the catalog says it is. */
  async import_download(c, { format, title }: { format: string; title: string }, raw) {
    if (!raw.body) throw new Error('No file')
    const kind = downloadFormat(raw.body, format)
    return addBook(c, raw.body, kind, title.trim() || UNTITLED)
  },

  async list_books(c) {
    return present(c, c.db.all<BookRow>('SELECT * FROM books ORDER BY COALESCE(last_read_at, added_at) DESC'))
  },

  async read_library_book(c, { id }: { id: string }) {
    const bytes = await c.blobs.read('books', bookFile(id, formatOf(c, id)))
    if (!bytes) throw new Error('Could not read book file: it is not in the library')
    return bytes
  },

  /** The title, author and details read from the book's file when it was added. Not an edit: a later edit is kept. */
  set_book_meta(c, { id, title, author, details }: { id: string; title: string; author: string; details?: BookDetails | null }) {
    const json = details ? detailsToJson(details) : null
    c.db.run('UPDATE books SET title = ?2, author = ?3, details = COALESCE(details, ?4) WHERE id = ?1 AND meta_at = 0', id, title, author, json)
  },

  /** The reader's edit of a book's title, author and details; the latest edit wins across devices. */
  set_book_details(c, { id, title, author, details }: { id: string; title: string; author: string; details: BookDetails }) {
    const name = title.trim()
    if (!name) throw new Error('A book needs a title')
    c.db.run('UPDATE books SET title = ?2, author = ?3, details = ?4, meta_at = ?5 WHERE id = ?1', id, name, author.trim(), detailsToJson({ ...NO_DETAILS, ...details }), now())
  },

  async save_cover(c, _args, raw) {
    const id = header(raw, 'x-book-id')
    if (!id) throw new Error('Missing x-book-id header')
    if (!raw.body) throw new Error('Expected image bytes')
    const ext = COVER_TYPES[header(raw, 'content-type') ?? ''] ?? 'jpg'
    // "x-cover-edit": the reader picked it, rather than it being read from the book. A new name, so the page shows
    // it at once rather than the old one it has kept.
    // "x-cover-renew": the book's file changed. A cover that the reader picked stays.
    if (header(raw, 'x-cover-renew') !== undefined) {
      const was = c.db.one<{ cover: string | null; cover_at: number | null }>('SELECT cover, cover_at FROM books WHERE id = ?1', id)
      if (was?.cover_at != null) return was.cover ? c.covers.url(was.cover) : ''
      return keepCover(c, `${id}.${now()}.${ext}`, id, raw.body)
    }
    if (header(raw, 'x-cover-edit') === undefined) return setCover(c, id, ext, raw.body)
    const at = now()
    const url = await keepCover(c, `${id}.${at}.${ext}`, id, raw.body)
    c.db.run('UPDATE books SET cover_at = ?2 WHERE id = ?1', id, at)
    return url
  },

  async remove_cover(c, { id }: { id: string }) {
    const old = c.db.one<{ cover: string | null }>('SELECT cover FROM books WHERE id = ?1', id)?.cover
    c.db.run('UPDATE books SET cover = NULL, cover_at = ?2 WHERE id = ?1', id, now())
    if (old) {
      c.covers.forget(old)
      await c.blobs.remove('covers', old).catch(() => {})
    }
  },

  /** Save an edited book file (BookEditor). The body is the file; the header `x-book-id` says which book. */
  async replace_book_file(c, _args, raw) {
    const id = header(raw, 'x-book-id')
    if (!id) throw new Error('Missing x-book-id header')
    return replaceFile(c, id, raw.body ?? new Uint8Array())
  },

  /** Whether the book was edited in the app, so it can go back to how it came. */
  async book_was_edited(c, { id }: { id: string }) {
    return c.blobs.exists('books', originalFile(id, formatOf(c, id)))
  },

  async restore_book_file(c, { id }: { id: string }) {
    const format = formatOf(c, id)
    const original = await c.blobs.read('books', originalFile(id, format))
    if (!original) return
    await replaceFile(c, id, original)
    await c.blobs.remove('books', originalFile(id, format))
  },

  async list_book_versions(c, { id }: { id: string }) {
    const format = formatOf(c, id)
    const all = await readVersionList(c, id)
    const kept: BookVersion[] = []
    for (const v of all) if (await c.blobs.exists('books', versionFile(id, v.id, format))) kept.push(v)
    return kept
  },

  async save_book_version(c, _args, raw) {
    const id = header(raw, 'x-book-id')
    if (!id) throw new Error('Missing x-book-id header')
    const bytes = raw.body ?? new Uint8Array()
    if (!bytes.length) throw new Error('The book version is empty')
    const format = formatOf(c, id)
    const savedAt = now()
    const versionId = `v-${savedAt}-${versionSeq++}`
    const label = decodeURIComponent(header(raw, 'x-version-label') ?? '').trim().slice(0, 120)
    const entry: BookVersion = { id: versionId, label, savedAt, size: bytes.length }
    await c.blobs.write('books', versionFile(id, versionId, format), bytes)
    const list = await readVersionList(c, id)
    list.unshift(entry)
    await writeVersionList(c, id, list)
    return entry
  },

  async read_book_version(c, { id, versionId }: { id: string; versionId: string }) {
    const format = formatOf(c, id)
    const bytes = await c.blobs.read('books', versionFile(id, versionId, format))
    if (!bytes) throw new Error('Could not read book version')
    return bytes
  },

  async delete_book_version(c, { id, versionId }: { id: string; versionId: string }) {
    const format = formatOf(c, id)
    await c.blobs.remove('books', versionFile(id, versionId, format)).catch(() => {})
    const list = (await readVersionList(c, id)).filter((v) => v.id !== versionId)
    await writeVersionList(c, id, list)
  },

  save_progress(
    c,
    { id, location, progress, page, totalPages }: { id: string; location: string; progress: number; page: number | null; totalPages: number | null },
  ) {
    c.db.run('UPDATE books SET location = ?2, progress = ?3, page = ?4, total_pages = ?5, last_read_at = ?6 WHERE id = ?1', id, location, clamp01(progress), page, totalPages, now())
  },

  remove_book(c, { id, everywhere }: { id: string; everywhere: boolean }) {
    return removeBook(c, id, everywhere ? 'everywhere' : 'this-device')
  },

  /**
   * Keep a book in sync, or stop: it then stays on this device only. What is stored of it stays too, and other devices go
   * on syncing it, unless `deleteStored`: the next sync then deletes that, and they keep their copy unsynced.
   */
  set_book_sync(c, { id, enabled, deleteStored }: { id: string; enabled: boolean; deleteStored?: boolean }) {
    if (enabled) {
      startSync(c.db, id)
    } else if (deleteStored) {
      const since = c.db.one<{ at: number }>('SELECT COALESCE(sync_since, added_at) AS at FROM books WHERE id = ?1', id)?.at ?? 0
      leaveSync(c.db, id, Math.max(now(), since))
    } else {
      c.db.run('UPDATE books SET sync_enabled = 0 WHERE id = ?1', id)
    }
  },

  // ----- highlights -----------------------------------------------------------

  list_highlights(c, { bookId }: { bookId: string }) {
    return c.db
      .all<HighlightRow>('SELECT cfi, section, color, style, text, progress, created_at, note FROM highlights WHERE book_id = ?1 ORDER BY created_at', bookId)
      .map(highlight)
  },

  /** The highlights of every book, newest first. */
  list_all_highlights(c) {
    return c.db
      .all<HighlightRow & { book_id: string }>('SELECT book_id, cfi, section, color, style, text, progress, created_at, note FROM highlights ORDER BY created_at DESC')
      .map((r) => ({ bookId: r.book_id, ...highlight(r) }))
  },

  /** Add a highlight, or change the colour, style and note of the one on the same passage. */
  save_highlight(
    c,
    a: { bookId: string; cfi: string; section: number; color: string; style: string; text: string; progress?: number | null; note?: string | null },
  ) {
    c.db.tx(() => {
      c.db.run(
        `INSERT INTO highlights (book_id, cfi, section, color, style, text, progress, created_at, updated_at, note)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?9)
         ON CONFLICT(book_id, cfi) DO UPDATE SET
             color = excluded.color, style = excluded.style, updated_at = excluded.updated_at,
             note = COALESCE(excluded.note, note)`,
        a.bookId, a.cfi, a.section, a.color, a.style, a.text, a.progress == null ? null : clamp01(a.progress), now(), a.note,
      )
      c.db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'highlight' AND cfi = ?2", a.bookId, a.cfi)
    })
  },

  /** Record where in the book a highlight is (for highlights saved before this was tracked). */
  set_highlight_progress(c, { bookId, cfi, progress }: { bookId: string; cfi: string; progress: number }) {
    c.db.run('UPDATE highlights SET progress = ?3 WHERE book_id = ?1 AND cfi = ?2', bookId, cfi, clamp01(progress))
  },

  delete_highlight(c, { bookId, cfi }: { bookId: string; cfi: string }) {
    c.db.tx(() => {
      c.db.run('DELETE FROM highlights WHERE book_id = ?1 AND cfi = ?2', bookId, cfi)
      c.db.run("INSERT OR REPLACE INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'highlight', ?2, ?3)", bookId, cfi, now())
    })
  },

  // ----- bookmarks ------------------------------------------------------------

  list_bookmarks(c, { bookId }: { bookId: string }) {
    return c.db
      .all<{ cfi: string; name: string; section: number; label: string; excerpt: string; progress: number; created_at: number }>(
        'SELECT cfi, name, section, label, excerpt, progress, created_at FROM bookmarks WHERE book_id = ?1 ORDER BY created_at',
        bookId,
      )
      .map((r) => ({ cfi: r.cfi, name: r.name, section: r.section, label: r.label, excerpt: r.excerpt, progress: r.progress, createdAt: r.created_at }))
  },

  save_bookmark(
    c,
    a: { bookId: string; cfi: string; name: string; section: number; label: string; excerpt: string; progress: number },
  ) {
    c.db.tx(() => {
      c.db.run(
        `INSERT OR REPLACE INTO bookmarks (book_id, cfi, name, section, label, excerpt, progress, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)`,
        a.bookId, a.cfi, a.name, a.section, a.label, a.excerpt, clamp01(a.progress), now(),
      )
      c.db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'bookmark' AND cfi = ?2", a.bookId, a.cfi)
    })
  },

  rename_bookmark(c, { bookId, cfi, name }: { bookId: string; cfi: string; name: string }) {
    c.db.run('UPDATE bookmarks SET name = ?3, updated_at = ?4 WHERE book_id = ?1 AND cfi = ?2', bookId, cfi, name, now())
  },

  delete_bookmark(c, { bookId, cfi }: { bookId: string; cfi: string }) {
    c.db.tx(() => {
      c.db.run('DELETE FROM bookmarks WHERE book_id = ?1 AND cfi = ?2', bookId, cfi)
      c.db.run("INSERT OR REPLACE INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'bookmark', ?2, ?3)", bookId, cfi, now())
    })
  },
}

interface HighlightRow {
  cfi: string
  section: number
  color: string
  style: string
  text: string
  progress: number | null
  created_at: number
  note: string | null
}

const highlight = (r: HighlightRow) => ({
  cfi: r.cfi,
  section: r.section,
  color: r.color,
  style: r.style,
  text: r.text,
  progress: r.progress,
  createdAt: r.created_at,
  note: r.note,
})

export default commands
