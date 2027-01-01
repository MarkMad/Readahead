// Syncing reading data between devices (src-tauri/src/sync/engine.rs): v2 layout (`version.txt`, `state.json`,
// `books/`, `covers/`, `edits/`) with crash-safe v1 -> v2 auto-migration.

import type { Ctx } from '../context'
import type { Db } from '../db'
import { leaveSync, removeBook } from '../library'
import {
  type Area,
  CURRENT_VERSION,
  LEGACY_STATE_FILE,
  STATE_FILE,
  UPGRADED_NOTICE,
  VERSION_FILE,
  bookFileName,
  coverBookId,
  editFileName,
  findBookBlob,
  formatVersion,
  idTag,
  parseBookFile,
  parseEditFile,
  parseLegacyBlob,
  parseVersion,
} from './layout'
import { syncPlugins } from './plugins'
import { syncStats } from './stats'
import {
  type BookState, type SyncState, emptyBook as emptyBookState, emptyState, hasLeft, isGone, isRemoved, merge, parseState, same, sameBook, serialize,
} from './state'

/**
 * Somewhere to keep the sync root files (`version.txt`, `state.json`), v2 area subfolders (`books/`, `covers/`,
 * `edits/`), and legacy v1 blobs for automatic migration.
 */
export interface Provider {
  readRoot(name: string): Promise<Uint8Array | null>
  writeRoot(name: string, data: Uint8Array): Promise<void>
  listArea(area: Area): Promise<string[]>
  readArea(area: Area, name: string): Promise<Uint8Array>
  writeArea(area: Area, name: string, data: Uint8Array): Promise<void>
  deleteArea(area: Area, name: string): Promise<void>
  listLegacyBlobs(): Promise<string[]>
  readLegacyBlob(name: string): Promise<Uint8Array>
  deleteLegacyBlob(name: string): Promise<void>
  moveLegacyBlob(legacyName: string, area: Area, newName: string): Promise<void>
}

export interface SyncReport {
  /** Books on this device that changed: new reading position or notes, downloaded or removed. */
  booksUpdated: number
  booksDownloaded: number
  booksUploaded: number
  booksRemoved: number
  uploaded: boolean
  at: number
}

const now = () => Date.now()
const text = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e))

// ----- settings ---------------------------------------------------------------

export const metaGet = (db: Db, key: string): string | null => db.one<{ value: string }>('SELECT value FROM meta WHERE key = ?1', key)?.value ?? null

export function metaSet(db: Db, key: string, value: string | null) {
  if (value === null) db.run('DELETE FROM meta WHERE key = ?1', key)
  else db.run('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value)
}

// ----- database <-> document --------------------------------------------------

/** Everything this device has to say about its books. */
export function readLocal(db: Db): SyncState {
  const state = emptyState()
  const rows = db.all<Record<string, any>>(
    `SELECT id, title, author, format, location, progress, page, total_pages, last_read_at,
            COALESCE(sync_since, added_at) AS added, folder_id, folder_at, read, read_at, details, meta_at,
            file_stored_at, cover, cover_at, sort_order, sort_at
     FROM books WHERE sync_enabled = 1`,
  )
  for (const r of rows) {
    const id = r.id as string
    state.books[id] = {
      title: r.title, author: r.author, format: r.format, addedAt: r.added, removedAt: null, leftAt: 0,
      progress: r.location !== null && r.last_read_at !== null ? { location: r.location, progress: r.progress ?? 0, page: r.page, totalPages: r.total_pages, lastReadAt: r.last_read_at } : null,
      highlights: db.all<Record<string, any>>('SELECT cfi, section, color, style, text, progress, created_at, updated_at, note FROM highlights WHERE book_id = ?1 ORDER BY created_at', id)
        .map((h) => ({ cfi: h.cfi, section: h.section, color: h.color, style: h.style, text: h.text, progress: h.progress, createdAt: h.created_at, updatedAt: h.updated_at, note: h.note })),
      bookmarks: db.all<Record<string, any>>('SELECT cfi, name, section, label, excerpt, progress, created_at, updated_at FROM bookmarks WHERE book_id = ?1 ORDER BY created_at', id)
        .map((m) => ({ cfi: m.cfi, name: m.name, section: m.section, label: m.label, excerpt: m.excerpt, progress: m.progress, createdAt: m.created_at, updatedAt: m.updated_at })),
      characters: db.all<Record<string, any>>('SELECT id, name, aliases, about, quotes, cfi, progress, created_at, updated_at FROM characters WHERE book_id = ?1 ORDER BY created_at', id)
        .map((c) => ({ id: c.id, name: c.name, aliases: c.aliases, about: c.about, quotes: c.quotes, cfi: c.cfi, progress: c.progress, createdAt: c.created_at, updatedAt: c.updated_at })),
      tombstones: db.all<Record<string, any>>("SELECT kind, cfi, deleted_at FROM tombstones WHERE book_id = ?1 AND kind NOT IN ('book', 'left')", id)
        .map((t) => ({ kind: t.kind, cfi: t.cfi, deletedAt: t.deleted_at })),
      folderId: r.folder_id, folderAt: r.folder_at,
      tags: db.all<Record<string, any>>('SELECT name, removed, updated_at FROM book_tags WHERE book_id = ?1 ORDER BY key', id)
        .map((t) => ({ name: t.name, removed: t.removed !== 0, updatedAt: t.updated_at })),
      read: r.read === null ? null : r.read !== 0, readAt: r.read_at, details: r.details, metaAt: r.meta_at,
      // Only an edit that is stored for other devices to fetch: one still to upload is told after.
      fileAt: r.file_stored_at,
      cover: r.cover_at > 0 ? (r.cover ?? '') : null, coverAt: r.cover_at,
      sortOrder: r.sort_order ?? null, sortAt: r.sort_at ?? 0,
    }
  }
  // Books removed on this device, so they go from the others too.
  for (const t of db.all<{ book_id: string; deleted_at: number }>("SELECT book_id, deleted_at FROM tombstones WHERE kind = 'book'")) {
    state.books[t.book_id] ??= { ...emptyBookState(), removedAt: t.deleted_at }
  }
  // Books taken out of sync, here or on a device this one followed, so they stay out.
  for (const t of db.all<{ book_id: string; deleted_at: number }>("SELECT book_id, deleted_at FROM tombstones WHERE kind = 'left'")) {
    (state.books[t.book_id] ??= emptyBookState()).leftAt = t.deleted_at
  }
  for (const f of db.all<Record<string, any>>('SELECT id, name, parent_id, deleted, updated_at, sort_order, sort_at FROM folders')) {
    state.folders[f.id] = {
      name: f.name, parentId: f.parent_id, deleted: f.deleted !== 0, updatedAt: f.updated_at,
      sortOrder: f.sort_order ?? null, sortAt: f.sort_at ?? 0,
    }
  }
  for (const c of db.all<Record<string, any>>('SELECT url, name, removed, updated_at FROM catalogs')) {
    state.catalogs[c.url] = { name: c.name, removed: c.removed !== 0, updatedAt: c.updated_at }
  }
  const rulesJson = metaGet(db, 'rules.json')
  const rulesAt = Number(metaGet(db, 'rules.at') ?? 0) || 0
  if (rulesJson !== null && rulesAt > 0) state.rules = { rules: rulesJson, updatedAt: rulesAt }
  return state
}

/**
 * Write the merged state into the database. Books this device doesn't have are skipped (they stay in the document, and
 * arrive when the book is imported here). Returns how many books changed.
 */
export function apply(db: Db, local: SyncState, merged: SyncState): number {
  return db.tx(() => {
    let changed = 0
    // Folders and tags are only overwritten by something at least as new: they may have been edited here while the sync
    // was waiting for the network.
    for (const [id, f] of Object.entries(merged.folders)) {
      db.run(
        `INSERT INTO folders (id, name, parent_id, deleted, updated_at, sort_order, sort_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
             name = CASE WHEN excluded.updated_at >= folders.updated_at THEN excluded.name ELSE folders.name END,
             parent_id = CASE WHEN excluded.updated_at >= folders.updated_at THEN excluded.parent_id ELSE folders.parent_id END,
             deleted = CASE WHEN excluded.updated_at >= folders.updated_at THEN excluded.deleted ELSE folders.deleted END,
             updated_at = MAX(excluded.updated_at, folders.updated_at),
             sort_order = CASE WHEN excluded.sort_at >= folders.sort_at THEN excluded.sort_order ELSE folders.sort_order END,
             sort_at = MAX(excluded.sort_at, folders.sort_at)`,
        id, f.name, f.parentId, f.deleted, f.updatedAt, f.sortOrder, f.sortAt,
      )
    }
    for (const [url, c] of Object.entries(merged.catalogs)) {
      db.run(
        `INSERT INTO catalogs (url, name, removed, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(url) DO UPDATE SET name = excluded.name, removed = excluded.removed,
             updated_at = excluded.updated_at
         WHERE excluded.updated_at >= catalogs.updated_at`,
        url, c.name, c.removed, c.updatedAt,
      )
    }
    for (const url of Object.keys(local.catalogs).filter((u) => !(u in merged.catalogs))) db.run('DELETE FROM catalogs WHERE url = ?1 AND removed = 1', url)
    // Long-deleted folders that the merge has now forgotten.
    for (const id of Object.keys(local.folders).filter((i) => !(i in merged.folders))) db.run('DELETE FROM folders WHERE id = ?1 AND deleted = 1', id)
    if (merged.rules && merged.rules.updatedAt > 0) {
      const localAt = Number(metaGet(db, 'rules.at') ?? 0) || 0
      if (merged.rules.updatedAt >= localAt) {
        metaSet(db, 'rules.json', merged.rules.rules)
        metaSet(db, 'rules.at', String(merged.rules.updatedAt))
      }
    }

    for (const [id, book] of Object.entries(merged.books)) {
      const mine = local.books[id]
      // One that left sync has nothing in the document: what is here must not be replaced by that.
      if (isGone(book) || (mine && sameBook(mine, book))) continue
      // Only books this device has and keeps in sync.
      const enabled = db.one<{ sync_enabled: number }>('SELECT sync_enabled FROM books WHERE id = ?1', id)
      if (!enabled || enabled.sync_enabled === 0) continue
      changed++

      db.run('UPDATE books SET folder_id = ?2, folder_at = ?3 WHERE id = ?1 AND folder_at <= ?3', id, book.folderId, book.folderAt)
      db.run('UPDATE books SET read = ?2, read_at = ?3 WHERE id = ?1 AND read_at < ?3', id, book.read, book.readAt)
      db.run('UPDATE books SET sort_order = ?2, sort_at = ?3 WHERE id = ?1 AND sort_at <= ?3', id, book.sortOrder, book.sortAt)
      db.run('UPDATE books SET title = ?2, author = ?3, details = ?4, meta_at = ?5 WHERE id = ?1 AND meta_at < ?5', id, book.title, book.author, book.details, book.metaAt)
      for (const t of book.tags) {
        db.run(
          `INSERT INTO book_tags (book_id, key, name, removed, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(book_id, key) DO UPDATE SET name = excluded.name, removed = excluded.removed,
               updated_at = excluded.updated_at
           WHERE excluded.updated_at >= book_tags.updated_at`,
          id, t.name.toLowerCase(), t.name, t.removed, t.updatedAt,
        )
      }
      const p = book.progress
      if (p) {
        db.run(
          'UPDATE books SET location = ?2, progress = ?3, page = ?4, total_pages = ?5, last_read_at = ?6 WHERE id = ?1 AND (last_read_at IS NULL OR last_read_at <= ?6)',
          id, p.location, p.progress, p.page, p.totalPages, p.lastReadAt,
        )
      }

      db.run('DELETE FROM highlights WHERE book_id = ?1', id)
      for (const h of book.highlights) {
        db.run(
          `INSERT INTO highlights (book_id, cfi, section, color, style, text, progress, created_at, updated_at, note)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
          id, h.cfi, h.section, h.color, h.style, h.text, h.progress, h.createdAt, h.updatedAt, h.note,
        )
      }
      db.run('DELETE FROM bookmarks WHERE book_id = ?1', id)
      for (const m of book.bookmarks) {
        db.run(
          `INSERT INTO bookmarks (book_id, cfi, name, section, label, excerpt, progress, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
          id, m.cfi, m.name, m.section, m.label, m.excerpt, m.progress, m.createdAt, m.updatedAt,
        )
      }
      db.run('DELETE FROM characters WHERE book_id = ?1', id)
      for (const c of book.characters) {
        db.run(
          `INSERT INTO characters (book_id, id, name, aliases, about, quotes, cfi, progress, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
          id, c.id, c.name, c.aliases, c.about, c.quotes, c.cfi, c.progress, c.createdAt, c.updatedAt,
        )
      }
      db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind NOT IN ('book', 'left')", id)
      for (const t of book.tombstones) {
        db.run('INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, ?2, ?3, ?4)', id, t.kind, t.cfi, t.deletedAt)
      }
    }
    return changed
  })
}

// ----- v2 version detection & v1 -> v2 auto-migration -------------------------

function parseRemoteState(bytes: Uint8Array): SyncState {
  try {
    return parseState(new TextDecoder().decode(bytes))
  } catch (e) {
    // Never overwrite a file we can't read: it may come from a newer version of the app.
    throw `The synced file could not be read (${text(e)}). Nothing was changed.`
  }
}

async function migrateV1ToV2(
  provider: Provider,
  local: SyncState,
  legacyState: SyncState,
  legacyBytes: Uint8Array,
): Promise<void> {
  if ((await provider.readRoot(STATE_FILE)) === null) {
    await provider.writeRoot(STATE_FILE, legacyBytes)
  }

  const legacyBlobs = await provider.listLegacyBlobs()
  if (legacyBlobs.length > 0) {
    const books = await provider.listArea('books')
    const covers = await provider.listArea('covers')
    const edits = await provider.listArea('edits')

    for (const name of legacyBlobs) {
      const parsed = parseLegacyBlob(name)
      if (!parsed) continue // Unrelated user file: leave untouched.
      if (parsed.kind === 'book') {
        if (findBookBlob(books, parsed.id, parsed.format)) {
          await provider.deleteLegacyBlob(name)
        } else {
          const meta = legacyState.books[parsed.id] ?? local.books[parsed.id]
          const target = bookFileName(parsed.id, meta?.title ?? '', meta?.author ?? '', parsed.format)
          await provider.moveLegacyBlob(name, 'books', target)
          books.push(target)
        }
      } else if (parsed.kind === 'edit') {
        const target = editFileName(parsed.id, parsed.fileAt, parsed.format)
        if (edits.includes(target)) {
          await provider.deleteLegacyBlob(name)
        } else {
          await provider.moveLegacyBlob(name, 'edits', target)
          edits.push(target)
        }
      } else {
        if (covers.includes(parsed.file)) {
          await provider.deleteLegacyBlob(name)
        } else {
          await provider.moveLegacyBlob(name, 'covers', parsed.file)
          covers.push(parsed.file)
        }
      }
    }
  }

  await provider.writeRoot(VERSION_FILE, formatVersion(CURRENT_VERSION))
  await provider.writeRoot(LEGACY_STATE_FILE, new TextEncoder().encode(UPGRADED_NOTICE))
}

async function prepareV2(provider: Provider, local: SyncState): Promise<[Uint8Array | null, boolean]> {
  const [versionBytes, state] = await Promise.all([provider.readRoot(VERSION_FILE), provider.readRoot(STATE_FILE)])
  if (versionBytes) {
    const version = parseVersion(versionBytes)
    if (version > CURRENT_VERSION) {
      throw `This sync folder uses storage format v${version}. Please update Readahead to sync with it.`
    }
    if (version === CURRENT_VERSION) return [state, false]
    const legacyBytes = await provider.readRoot(LEGACY_STATE_FILE)
    if (legacyBytes) {
      const legacyState = parseRemoteState(legacyBytes)
      await migrateV1ToV2(provider, local, legacyState, legacyBytes)
      return [await provider.readRoot(STATE_FILE), false]
    }
    return [state, true]
  }

  const legacyBytes = await provider.readRoot(LEGACY_STATE_FILE)
  if (legacyBytes) {
    const legacyState = parseRemoteState(legacyBytes)
    await migrateV1ToV2(provider, local, legacyState, legacyBytes)
    return [await provider.readRoot(STATE_FILE), false]
  }

  return [state, true]
}

/** How many books are on their way at once: most of the time goes into waiting for the other side to answer. */
const AT_ONCE = 4

/** Do `job` with each of `all`, a few at a time. */
async function eachOf<T>(all: T[], job: (one: T) => Promise<void>): Promise<void> {
  const left = all.values()
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const one of left) await job(one)
    }),
  )
}

// ----- files -------------------------------------------------------------------

/** Put a file another device edited in place of this one's, keeping the file as it came the first time. */
async function takeEditedFile(c: Ctx, id: string, format: string, bytes: Uint8Array, at: number) {
  const file = `${id}.${format}`
  const original = `${id}.original.${format}`
  if (!(await c.blobs.exists('books', original))) {
    const first = await c.blobs.read('books', file)
    if (first) await c.blobs.write('books', original, first)
  }
  await c.blobs.write('books', file, bytes)
  c.db.run('UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1', id, at)
}

/** Fetch a book (and its cover) that another device added, and put it in the catalogue. */
async function downloadBook(
  c: Ctx,
  provider: Provider,
  id: string,
  book: BookState,
  origName: string,
  covers: string[],
  edits: string[],
) {
  const edited = editFileName(id, book.fileAt, book.format)
  const [bytes, at] = book.fileAt > 0 && edits.includes(edited)
    ? [await provider.readArea('edits', edited), book.fileAt]
    : [await provider.readArea('books', origName), 0]
  await c.blobs.write('books', `${id}.${book.format}`, bytes)

  const preferredCover = book.cover && covers.includes(book.cover) ? book.cover : null
  const prefix = `${id}.`
  const coverFile = preferredCover ?? covers.find((n) => n.startsWith(prefix)) ?? null
  let cover: string | null = null
  if (coverFile) {
    try {
      await c.blobs.write('covers', coverFile, await provider.readArea('covers', coverFile))
      cover = coverFile
    } catch {
      /* the book is more than its cover */
    }
  }
  c.db.run(
    'INSERT OR IGNORE INTO books (id, title, author, format, cover, added_at, synced_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
    id, book.title || 'Untitled', book.author, book.format, cover, Math.max(book.addedAt, 1), now(),
  )
  c.db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind IN ('book', 'left')", id)
  if (at > 0) c.db.run('UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1', id, at)
}

interface LocalBook {
  title: string
  author: string
  format: string
  cover: string | null
  /** Kept in sync (otherwise it stays on this device and sync leaves it alone). */
  enabled: boolean
}

function localBooks(db: Db): Map<string, LocalBook> {
  return new Map(
    db
      .all<{ id: string; title: string; author: string; format: string; cover: string | null; sync_enabled: number }>(
        'SELECT id, title, author, format, cover, sync_enabled FROM books',
      )
      .map((r) => [r.id, { title: r.title, author: r.author, format: r.format, cover: r.cover, enabled: r.sync_enabled !== 0 }]),
  )
}

/**
 * One full sync through `provider`. Problems with single book files are collected and reported at the end, so one bad
 * file doesn't stop the rest from syncing.
 */
export async function run(c: Ctx, provider: Provider): Promise<SyncReport> {
  const db = c.db
  const local = readLocal(db)
  const [stored, needsVersionFile] = await prepareV2(provider, local)
  const remote = stored ? parseRemoteState(stored) : emptyState()
  const at = now()
  const merged = merge(local, remote, at)
  const [booksBlobs, coversBlobs, editsThere] = await Promise.all([provider.listArea('books'), provider.listArea('covers'), provider.listArea('edits')])
  let editsBlobs = editsThere
  const report: SyncReport = { at, booksUpdated: 0, booksDownloaded: 0, booksUploaded: 0, booksRemoved: 0, uploaded: false }
  const problems: string[] = []

  // 1. Books another device added that this one lacks (and that weren't deleted from here on purpose).
  const have = localBooks(db)
  const excluded = new Set(db.all<{ book_id: string }>('SELECT book_id FROM excluded').map((r) => r.book_id))
  await eachOf(Object.entries(merged.books), async ([id, book]) => {
    if (isGone(book) || have.has(id) || excluded.has(id) || !book.format) return
    const origName = findBookBlob(booksBlobs, id, book.format)
    if (!origName) return // its device hasn't uploaded it yet
    try {
      await downloadBook(c, provider, id, book, origName, coversBlobs, editsBlobs)
      report.booksDownloaded++
    } catch (e) {
      problems.push(`“${book.title}”: ${text(e)}`)
    }
  })

  // 2. Books another device removed (unless this one keeps that book to itself).
  for (const [id, book] of Object.entries(merged.books)) {
    if (isRemoved(book) && have.get(id)?.enabled) {
      try {
        await removeBook(c, id, 'follow')
        report.booksRemoved++
      } catch (e) {
        problems.push(text(e))
      }
    }
  }
  // And those another device took out of sync: this one keeps its copy, for itself.
  for (const [id, book] of Object.entries(merged.books)) {
    if (hasLeft(book) && have.get(id)?.enabled && leaveSync(db, id, book.leftAt)) report.booksUpdated++
  }

  // 3. Book files edited here: stored before the sync document tells other devices about them.
  const edits = db.all<{ id: string; format: string; file_at: number }>('SELECT id, format, file_at FROM books WHERE sync_enabled = 1 AND file_at > file_stored_at')
  let uploadedEdits = false
  for (const { id, format, file_at } of edits) {
    const b = merged.books[id]
    if (!b || isGone(b) || b.fileAt > file_at) continue
    const bytes = await c.blobs.read('books', `${id}.${format}`)
    if (!bytes) {
      problems.push('Could not read the edited book')
      continue
    }
    try {
      await provider.writeArea('edits', editFileName(id, file_at, format), bytes)
      db.run('UPDATE books SET file_stored_at = ?2 WHERE id = ?1', id, file_at)
      b.fileAt = Math.max(b.fileAt, file_at)
      report.booksUploaded++
      uploadedEdits = true
    } catch (e) {
      problems.push(text(e))
    }
  }
  if (uploadedEdits) editsBlobs = await provider.listArea('edits')

  // 4. Book files and covers another device changed later than this one did.
  for (const [id, book] of Object.entries(merged.books)) {
    if (isGone(book) || !have.get(id)?.enabled || (book.fileAt === 0 && book.coverAt === 0)) continue
    const row = db.one<{ file_at: number; cover_at: number }>('SELECT file_at, cover_at FROM books WHERE id = ?1', id)
    if (!row) continue
    const editName = editFileName(id, book.fileAt, book.format)
    if (book.fileAt > row.file_at && editsBlobs.includes(editName)) {
      try {
        await takeEditedFile(c, id, book.format, await provider.readArea('edits', editName), book.fileAt)
        report.booksUpdated++
      } catch (e) {
        problems.push(text(e))
      }
    }
    if (book.coverAt > row.cover_at) {
      const cover = book.cover || null
      try {
        if (cover) {
          await c.blobs.write('covers', cover, await provider.readArea('covers', cover))
          c.covers.forget(cover)
        }
        const old = db.one<{ cover: string | null }>('SELECT cover FROM books WHERE id = ?1', id)?.cover ?? null
        db.run('UPDATE books SET cover = ?2, cover_at = ?3 WHERE id = ?1', id, cover, book.coverAt)
        if (old && old !== cover) await c.blobs.remove('covers', old).catch(() => {})
      } catch (e) {
        problems.push(text(e))
      }
    }
  }

  // 5. Reading positions, notes, and v2 version marker.
  const changed = apply(db, local, merged)
  metaSet(db, 'sync.last', String(at))
  report.booksUpdated += changed + report.booksRemoved
  report.uploaded = !same(merged, remote)
  if (needsVersionFile) await provider.writeRoot(VERSION_FILE, formatVersion(CURRENT_VERSION))
  if (report.uploaded) await provider.writeRoot(STATE_FILE, new TextEncoder().encode(serialize(merged)))

  // 6. Upload missing local books/covers and prune removed or superseded files.
  const storedBooks: string[] = []
  await eachOf([...localBooks(db)], async ([id, b]) => {
    if (!b.enabled || (merged.books[id] && isGone(merged.books[id]!))) return
    let isStored = findBookBlob(booksBlobs, id, b.format) !== null
    if (!isStored) {
      const name = bookFileName(id, b.title, b.author, b.format)
      const bytes = await c.blobs.read('books', `${id}.${b.format}`)
      if (!bytes) {
        problems.push(`Could not read ${name}`)
      } else {
        try {
          await provider.writeArea('books', name, bytes)
          report.booksUploaded++
          isStored = true
        } catch (e) {
          problems.push(text(e))
        }
      }
    }
    if (isStored) storedBooks.push(id)
    if (b.cover && !coversBlobs.includes(b.cover)) {
      const bytes = await c.blobs.read('covers', b.cover)
      if (bytes) {
        try {
          await provider.writeArea('covers', b.cover, bytes)
        } catch (e) {
          problems.push(text(e))
        }
      }
    }
  })
  // All at once: each write on its own would wait for the disk.
  db.tx(() => {
    for (const id of storedBooks) db.run('UPDATE books SET synced_at = ?2 WHERE id = ?1', id, now())
  })

  // Prune books whose IDs are marked removed, or taken out of sync.
  const mergedEntries = Object.entries(merged.books)
  for (const name of booksBlobs) {
    const parsed = parseBookFile(name)
    if (!parsed) continue
    const [tag] = parsed
    const anyActive = mergedEntries.some(([id, b]) => idTag(id) === tag && !isGone(b))
    const anyGone = mergedEntries.some(([id, b]) => idTag(id) === tag && isGone(b))
    if (!anyActive && anyGone) {
      await provider.deleteArea('books', name).catch((e) => problems.push(text(e)))
    }
  }

  // Prune covers of books that are gone and superseded covers once the newer cover is stored.
  for (const name of coversBlobs) {
    const book = merged.books[coverBookId(name)]
    if (!book) continue
    if (isGone(book)) {
      await provider.deleteArea('covers', name).catch((e) => problems.push(text(e)))
      continue
    }
    if (book.coverAt > 0 && book.cover !== name) {
      const replacementReady = !book.cover || coversBlobs.includes(book.cover)
      if (replacementReady) {
        await provider.deleteArea('covers', name).catch((e) => problems.push(text(e)))
      }
    }
  }

  // Prune edits of books that are gone and edits older than the latest stored edit.
  for (const name of editsBlobs) {
    const parsed = parseEditFile(name)
    if (!parsed) continue
    const [id, fileAt] = parsed
    const book = merged.books[id]
    if (!book) continue
    if (isGone(book) || (fileAt < book.fileAt && editsBlobs.includes(editFileName(id, book.fileAt, book.format)))) {
      await provider.deleteArea('edits', name).catch((e) => problems.push(text(e)))
    }
  }

  // 7. Plugins and reading statistics: a document each, which holds up nothing else.
  const left = (id: string) => !!merged.books[id] && hasLeft(merged.books[id])
  const wrong = (e: unknown) => void problems.push(text(e))
  await Promise.all([syncPlugins(db, provider).catch(wrong), syncStats(db, provider, left).catch(wrong)])

  if (problems.length) {
    const more = problems.length > 1 ? ` (and ${problems.length - 1} more problems)` : ''
    throw `Synced, but: ${problems[0]}${more}`
  }
  return report
}
