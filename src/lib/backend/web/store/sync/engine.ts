// Syncing reading data between devices (src-tauri/src/sync/mod.rs): "read the shared document, merge it with this
// device's data, write both sides back". The document and the merge rules are in state.ts; this moves data between the
// database and the document, and the book files and covers between the library and the provider.

import type { Ctx } from '../context'
import type { Db } from '../db'
import { removeBook } from '../library'
import {
  type BookState, type SyncState, emptyBook as emptyBookState, emptyState, isRemoved, merge, parseState, same, sameBook, serialize,
} from './state'

/** The file every provider stores. */
export const FILE_NAME = 'readahead-sync.json'

/**
 * Somewhere to keep the sync document and the book files ("blobs", named like `book-<id>.epub` and `cover-<id>.jpg`).
 * All calls are whole-file: there is no locking, so two devices syncing at the very same moment can overwrite each
 * other's document, but because merging is idempotent the next sync repairs it. Blobs are named by content hash, so they
 * never conflict.
 */
export interface Provider {
  /** The stored document, or null if nothing has been uploaded yet. */
  read(): Promise<Uint8Array | null>
  write(data: Uint8Array): Promise<void>
  /** Names of all stored blobs. */
  listBlobs(): Promise<string[]>
  readBlob(name: string): Promise<Uint8Array>
  writeBlob(name: string, data: Uint8Array): Promise<void>
  deleteBlob(name: string): Promise<void>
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
            file_stored_at, cover, cover_at
     FROM books WHERE sync_enabled = 1`,
  )
  for (const r of rows) {
    const id = r.id as string
    state.books[id] = {
      title: r.title, author: r.author, format: r.format, addedAt: r.added, removedAt: null,
      progress: r.location !== null && r.last_read_at !== null ? { location: r.location, progress: r.progress ?? 0, page: r.page, totalPages: r.total_pages, lastReadAt: r.last_read_at } : null,
      highlights: db.all<Record<string, any>>('SELECT cfi, section, color, style, text, progress, created_at, updated_at, note FROM highlights WHERE book_id = ?1 ORDER BY created_at', id)
        .map((h) => ({ cfi: h.cfi, section: h.section, color: h.color, style: h.style, text: h.text, progress: h.progress, createdAt: h.created_at, updatedAt: h.updated_at, note: h.note })),
      bookmarks: db.all<Record<string, any>>('SELECT cfi, name, section, label, excerpt, progress, created_at, updated_at FROM bookmarks WHERE book_id = ?1 ORDER BY created_at', id)
        .map((m) => ({ cfi: m.cfi, name: m.name, section: m.section, label: m.label, excerpt: m.excerpt, progress: m.progress, createdAt: m.created_at, updatedAt: m.updated_at })),
      characters: db.all<Record<string, any>>('SELECT id, name, aliases, about, quotes, cfi, progress, created_at, updated_at FROM characters WHERE book_id = ?1 ORDER BY created_at', id)
        .map((c) => ({ id: c.id, name: c.name, aliases: c.aliases, about: c.about, quotes: c.quotes, cfi: c.cfi, progress: c.progress, createdAt: c.created_at, updatedAt: c.updated_at })),
      tombstones: db.all<Record<string, any>>("SELECT kind, cfi, deleted_at FROM tombstones WHERE book_id = ?1 AND kind != 'book'", id)
        .map((t) => ({ kind: t.kind, cfi: t.cfi, deletedAt: t.deleted_at })),
      folderId: r.folder_id, folderAt: r.folder_at,
      tags: db.all<Record<string, any>>('SELECT name, removed, updated_at FROM book_tags WHERE book_id = ?1 ORDER BY key', id)
        .map((t) => ({ name: t.name, removed: t.removed !== 0, updatedAt: t.updated_at })),
      read: r.read === null ? null : r.read !== 0, readAt: r.read_at, details: r.details, metaAt: r.meta_at,
      // Only an edit that is stored for other devices to fetch: one still to upload is told after.
      fileAt: r.file_stored_at,
      cover: r.cover_at > 0 ? (r.cover ?? '') : null, coverAt: r.cover_at,
    }
  }
  // Books removed on this device, so they go from the others too.
  for (const t of db.all<{ book_id: string; deleted_at: number }>("SELECT book_id, deleted_at FROM tombstones WHERE kind = 'book'")) {
    state.books[t.book_id] ??= { ...emptyBookState(), removedAt: t.deleted_at }
  }
  for (const f of db.all<Record<string, any>>('SELECT id, name, parent_id, deleted, updated_at FROM folders')) {
    state.folders[f.id] = { name: f.name, parentId: f.parent_id, deleted: f.deleted !== 0, updatedAt: f.updated_at }
  }
  for (const c of db.all<Record<string, any>>('SELECT url, name, removed, updated_at FROM catalogs')) {
    state.catalogs[c.url] = { name: c.name, removed: c.removed !== 0, updatedAt: c.updated_at }
  }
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
        `INSERT INTO folders (id, name, parent_id, deleted, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id,
             deleted = excluded.deleted, updated_at = excluded.updated_at
         WHERE excluded.updated_at >= folders.updated_at`,
        id, f.name, f.parentId, f.deleted, f.updatedAt,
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

    for (const [id, book] of Object.entries(merged.books)) {
      const mine = local.books[id]
      if (isRemoved(book) || (mine && sameBook(mine, book))) continue
      // Only books this device has and keeps in sync.
      const enabled = db.one<{ sync_enabled: number }>('SELECT sync_enabled FROM books WHERE id = ?1', id)
      if (!enabled || enabled.sync_enabled === 0) continue
      changed++

      db.run('UPDATE books SET folder_id = ?2, folder_at = ?3 WHERE id = ?1 AND folder_at <= ?3', id, book.folderId, book.folderAt)
      db.run('UPDATE books SET read = ?2, read_at = ?3 WHERE id = ?1 AND read_at < ?3', id, book.read, book.readAt)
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
        db.run('UPDATE books SET location = ?2, progress = ?3, page = ?4, total_pages = ?5, last_read_at = ?6 WHERE id = ?1', id, p.location, p.progress, p.page, p.totalPages, p.lastReadAt)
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
      db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind != 'book'", id)
      for (const t of book.tombstones) {
        db.run('INSERT INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, ?2, ?3, ?4)', id, t.kind, t.cfi, t.deletedAt)
      }
    }
    return changed
  })
}

// ----- files -------------------------------------------------------------------

const bookBlob = (id: string, format: string) => `book-${id}.${format}`

/** The stored copy of a book's file as edited at `at`; the file as it first came when never edited. */
const editedBlob = (id: string, format: string, at: number) => (at > 0 ? `book-${id}.${at}.${format}` : bookBlob(id, format))

const text = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e))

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
async function downloadBook(c: Ctx, provider: Provider, id: string, book: BookState, blobs: string[]) {
  // The book as last edited, if it was and that is stored; else as it came.
  const edited = editedBlob(id, book.format, book.fileAt)
  const [name, at] = book.fileAt > 0 && blobs.includes(edited) ? [edited, book.fileAt] : [bookBlob(id, book.format), 0]
  await c.blobs.write('books', `${id}.${book.format}`, await provider.readBlob(name))
  const prefix = `cover-${id}.`
  let cover: string | null = null
  const coverBlob = blobs.find((n) => n.startsWith(prefix))
  if (coverBlob) {
    // A missing cover is no reason to fail the book.
    try {
      const file = coverBlob.slice('cover-'.length)
      await c.blobs.write('covers', file, await provider.readBlob(coverBlob))
      cover = file
    } catch {
      /* the book is more than its cover */
    }
  }
  c.db.run(
    'INSERT OR IGNORE INTO books (id, title, author, format, cover, added_at, synced_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
    id, book.title || 'Untitled', book.author, book.format, cover, Math.max(book.addedAt, 1), now(),
  )
  c.db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'book'", id)
  if (at > 0) c.db.run('UPDATE books SET file_at = ?2, file_stored_at = ?2 WHERE id = ?1', id, at)
}

interface LocalBook {
  format: string
  cover: string | null
  /** Kept in sync (otherwise it stays on this device and sync leaves it alone). */
  enabled: boolean
}

function localBooks(db: Db): Map<string, LocalBook> {
  return new Map(db.all<{ id: string; format: string; cover: string | null; sync_enabled: number }>('SELECT id, format, cover, sync_enabled FROM books').map((r) => [r.id, { format: r.format, cover: r.cover, enabled: r.sync_enabled !== 0 }]))
}

/**
 * One full sync through `provider`. Problems with single book files are collected and reported at the end, so one bad
 * file doesn't stop the rest from syncing.
 */
export async function run(c: Ctx, provider: Provider): Promise<SyncReport> {
  const db = c.db
  const local = readLocal(db)
  const stored = await provider.read()
  let remote: SyncState
  try {
    remote = stored ? parseState(new TextDecoder().decode(stored)) : emptyState()
  } catch (e) {
    // Never overwrite a file we can't read: it may come from a newer version of the app.
    throw `The synced file could not be read (${text(e)}). Nothing was changed.`
  }
  const at = now()
  const merged = merge(local, remote, at)
  let blobs = await provider.listBlobs()
  const report: SyncReport = { at, booksUpdated: 0, booksDownloaded: 0, booksUploaded: 0, booksRemoved: 0, uploaded: false }
  const problems: string[] = []

  // Books another device added that this one lacks (and that weren't deleted from here on purpose).
  const have = localBooks(db)
  const excluded = new Set(db.all<{ book_id: string }>('SELECT book_id FROM excluded').map((r) => r.book_id))
  for (const [id, book] of Object.entries(merged.books)) {
    if (isRemoved(book) || have.has(id) || excluded.has(id) || !book.format) continue
    if (!blobs.includes(bookBlob(id, book.format))) continue // its device hasn't uploaded it yet
    try {
      await downloadBook(c, provider, id, book, blobs)
      report.booksDownloaded++
    } catch (e) {
      problems.push(`“${book.title}”: ${text(e)}`)
    }
  }

  // Books another device removed (unless this one keeps that book to itself).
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

  // Book files edited here: stored before the sync document tells other devices about them.
  const edits = db.all<{ id: string; format: string; file_at: number }>('SELECT id, format, file_at FROM books WHERE sync_enabled = 1 AND file_at > file_stored_at')
  for (const { id, format, file_at } of edits) {
    const b = merged.books[id]
    if (!b || isRemoved(b) || b.fileAt > file_at) continue // removed, or edited later elsewhere: that edit wins below
    const bytes = await c.blobs.read('books', `${id}.${format}`)
    if (!bytes) {
      problems.push('Could not read the edited book')
      continue
    }
    try {
      await provider.writeBlob(editedBlob(id, format, file_at), bytes)
      db.run('UPDATE books SET file_stored_at = ?2 WHERE id = ?1', id, file_at)
      b.fileAt = Math.max(b.fileAt, file_at)
      report.booksUploaded++
    } catch (e) {
      problems.push(text(e))
    }
  }
  blobs = await provider.listBlobs()

  // Book files and covers another device changed later than this one did.
  for (const [id, book] of Object.entries(merged.books)) {
    if (isRemoved(book) || !have.get(id)?.enabled || (book.fileAt === 0 && book.coverAt === 0)) continue
    const row = db.one<{ file_at: number; cover_at: number }>('SELECT file_at, cover_at FROM books WHERE id = ?1', id)
    if (!row) continue
    const name = editedBlob(id, book.format, book.fileAt)
    if (book.fileAt > row.file_at && blobs.includes(name)) {
      try {
        await takeEditedFile(c, id, book.format, await provider.readBlob(name), book.fileAt)
        report.booksUpdated++
      } catch (e) {
        problems.push(text(e))
      }
    }
    if (book.coverAt > row.cover_at) {
      const cover = book.cover || null
      try {
        if (cover) {
          await c.blobs.write('covers', cover, await provider.readBlob(`cover-${cover}`))
          c.covers.forget(cover)
        }
        db.run('UPDATE books SET cover = ?2, cover_at = ?3 WHERE id = ?1', id, cover, book.coverAt)
      } catch (e) {
        // Not stored yet by the device that chose it: the next sync tries again.
        problems.push(text(e))
      }
    }
  }

  // Reading positions and notes.
  const changed = apply(db, local, merged)
  metaSet(db, 'sync.last', String(at))
  report.booksUpdated = changed + report.booksRemoved
  report.uploaded = !same(merged, remote)
  if (report.uploaded) await provider.write(new TextEncoder().encode(serialize(merged)))

  // This device's books that aren't stored yet, and stored files of removed books.
  for (const [id, b] of localBooks(db)) {
    if (!b.enabled || (merged.books[id] && isRemoved(merged.books[id]))) continue
    const name = bookBlob(id, b.format)
    let isStored = blobs.includes(name)
    if (!isStored) {
      const bytes = await c.blobs.read('books', `${id}.${b.format}`)
      if (!bytes) {
        problems.push(`Could not read ${name}`)
      } else {
        try {
          await provider.writeBlob(name, bytes)
          report.booksUploaded++
          isStored = true
        } catch (e) {
          problems.push(text(e))
        }
      }
    }
    if (isStored) db.run('UPDATE books SET synced_at = ?2 WHERE id = ?1', id, now())
    if (b.cover) {
      const coverName = `cover-${b.cover}`
      if (!blobs.includes(coverName)) {
        const bytes = await c.blobs.read('covers', b.cover)
        if (bytes) {
          try {
            await provider.writeBlob(coverName, bytes)
          } catch (e) {
            problems.push(text(e))
          }
        }
      }
    }
  }
  for (const name of blobs) {
    const id = name.includes('-') ? (name.slice(name.indexOf('-') + 1).split('.')[0] ?? '') : ''
    const book = merged.books[id]
    // An edited file older than the latest edit, once that is stored.
    const parts = name.split('.')
    if (book && name.startsWith('book-') && parts.length === 3) {
      const edit = Number.parseInt(parts[1]!, 10)
      if ((Number.isNaN(edit) ? Number.MAX_SAFE_INTEGER : edit) < book.fileAt && blobs.includes(editedBlob(id, book.format, book.fileAt))) {
        await provider.deleteBlob(name).catch((e) => problems.push(text(e)))
        continue
      }
    }
    if (book && isRemoved(book)) await provider.deleteBlob(name).catch((e) => problems.push(text(e)))
  }

  if (problems.length) {
    const more = problems.length > 1 ? ` (and ${problems.length - 1} more problems)` : ''
    throw `Synced, but: ${problems[0]}${more}`
  }
  return report
}
