// A backup of everything, and taking one in: the same files as the desktop app's, with the same SQL. What is in them is
// described in src-tauri/src/backup/mod.rs.

import type { Database, Sqlite3Static } from '@sqlite.org/sqlite-wasm'
import CLEAN from '../../../../../src-tauri/src/backup/clean.sql?raw'
import MERGE from '../../../../../src-tauri/src/backup/merge.sql?raw'
import type { Ctx, Handler } from './context'
import { Db } from './db'
import { SUPPORTED } from './format'
import { bookFile, originalFile, readVersionList, versionFile, writeVersionList } from './library'
import { takeSettings } from './pluginItems'
import { migrate } from './schema'
import { bookFileName, findBookBlob } from './sync/layout'
import { ZipReader, ZipWriter } from './zipFile'

const DATABASE = 'library.sqlite'
const VERSION = 1
const NOT_ONE = 'not-a-backup'
const NEWER = 'newer-backup'

type Settings = Record<string, string>
interface BookRow {
  id: string
  title: string
  author: string
  format: string
  cover: string | null
  file_at: number
  cover_at: number
}

const isBookId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{32}$/i.test(id)
const isCoverOf = (name: unknown, id: string): name is string =>
  typeof name === 'string' && name.startsWith(`${id}.`) && name.length <= id.length + 40 && !name.includes('..') && /^[a-z0-9.]+$/i.test(name)

/** Have the bytes of a database as `schema` of an open one. */
function load({ capi, wasm }: Sqlite3Static, db: Database, schema: string, bytes: Uint8Array) {
  // A database that was in WAL mode says so, and could not be opened without the file that goes with it.
  if (bytes[18] === 2) bytes[18] = bytes[19] = 1
  const flags = capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE
  db.checkRc(capi.sqlite3_deserialize(db.pointer!, schema, wasm.allocFromTypedArray(bytes), bytes.length, bytes.length, flags))
}

function openCopy(sqlite3: Sqlite3Static, bytes: Uint8Array): Database {
  const db = new sqlite3.oo1.DB(':memory:')
  try {
    load(sqlite3, db, 'main', bytes)
    return db
  } catch (e) {
    db.close()
    throw e
  }
}

/** The database of a backup. */
function copyForBackup({ sqlite3, raw }: Ctx, settings: Settings): Uint8Array {
  const copy = openCopy(sqlite3, sqlite3.capi.sqlite3_js_db_export(raw.pointer!))
  try {
    // Deleted passwords must be gone from the file too, not only from its tables.
    copy.exec('PRAGMA secure_delete = ON')
    const db = new Db(copy)
    db.tx(() => {
      db.exec(CLEAN)
      db.exec('DROP TABLE plugin_files')
      for (const [key, value] of Object.entries(settings)) db.run('INSERT INTO settings (key, value) VALUES (?1, ?2)', key, value)
    })
    db.exec('VACUUM')
    return sqlite3.capi.sqlite3_js_db_export(copy.pointer!)
  } finally {
    copy.close()
  }
}

async function makeBackup(c: Ctx, whole: boolean, settings: Settings): Promise<Blob> {
  const database = copyForBackup(c, settings)
  if (!whole) return new Blob([database as BlobPart], { type: 'application/vnd.sqlite3' })
  const zip = new ZipWriter()
  zip.add(DATABASE, database, true)
  const add = async (name: string, folder: 'books' | 'covers', file: string) => {
    const bytes = await c.blobs.read(folder, file)
    if (bytes) zip.add(name, bytes)
  }
  for (const { id, title, author, format, cover } of c.db.all<BookRow>('SELECT id, title, author, format, cover FROM books ORDER BY id')) {
    await add(`books/${bookFileName(id, title, author, format)}`, 'books', bookFile(id, format))
    await add(`originals/${id}.${format}`, 'books', originalFile(id, format))
    if (cover) await add(`covers/${cover}`, 'covers', cover)
    const versions = await readVersionList(c, id)
    if (versions.length) zip.add(`versions/${id}/index.json`, new TextEncoder().encode(JSON.stringify(versions)))
    for (const v of versions) await add(`versions/${id}/${v.id}.${format}`, 'books', versionFile(id, v.id, format))
  }
  return zip.finish()
}

/** The backup's database: tables, and nothing that would do something by itself. */
function openBackup(sqlite3: Sqlite3Static, bytes: Uint8Array): { copy: Database; settings: Settings } {
  let copy: Database
  try {
    copy = openCopy(sqlite3, bytes)
  } catch {
    throw NOT_ONE
  }
  try {
    const db = new Db(copy)
    const count = (what: string) => {
      try {
        return db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM sqlite_master WHERE ${what}`)!.n
      } catch {
        throw NOT_ONE
      }
    }
    if (count("type IN ('view', 'trigger') OR sql LIKE '%VIRTUAL%TABLE%'") || count("name IN ('books', 'settings')") !== 2) throw NOT_ONE
    db.exec('PRAGMA trusted_schema = OFF')
    migrate(db)
    const settings = Object.fromEntries(db.all<{ key: string; value: string }>('SELECT key, value FROM settings').map((r) => [r.key, r.value]))
    const version = parseInt(settings['backup.version'] ?? '')
    if (Number.isNaN(version)) throw NOT_ONE
    if (version > VERSION) throw NEWER
    return { copy, settings }
  } catch (e) {
    copy.close()
    throw e
  }
}

/** A book's file, if it is not here or was edited later, with the original and the versions that go with it. */
async function takeBookFiles(c: Ctx, zip: ZipReader, names: string[], book: BookRow, here: BookRow | undefined): Promise<boolean> {
  const { id, format: theirs } = book
  // The same bytes can go by two endings (md, markdown): here they keep the one they have.
  const format = here?.format ?? theirs
  const extract = async (name: string, file: string) => {
    const bytes = await zip.read(name)
    if (bytes) await c.blobs.write('books', file, bytes)
    return !!bytes
  }
  let taken = false
  if (!here || book.file_at > here.file_at) {
    const name = findBookBlob(names, id, theirs)
    if (!name) return false
    const original = originalFile(id, format)
    if (!(await c.blobs.exists('books', original)) && !(await extract(`originals/${id}.${theirs}`, original)) && here) {
      const first = await c.blobs.read('books', bookFile(id, format))
      if (first) await c.blobs.write('books', original, first)
    }
    taken = await extract(`books/${name}`, bookFile(id, format))
  }
  const index = await zip.read(`versions/${id}/index.json`)
  if (index) {
    const all = await readVersionList(c, id)
    let list: typeof all = []
    try {
      list = JSON.parse(new TextDecoder().decode(index))
    } catch {
      // The book without its older versions.
    }
    for (const v of Array.isArray(list) ? list : []) {
      if (!/^[\w-]{1,80}$/.test(v?.id) || all.some((mine) => mine.id === v.id)) continue
      if (await extract(`versions/${id}/${v.id}.${theirs}`, versionFile(id, v.id, format))) all.push({ id: v.id, label: String(v.label), savedAt: Number(v.savedAt), size: Number(v.size) })
    }
    await writeVersionList(c, id, all.sort((a, b) => b.savedAt - a.savedAt))
  }
  return taken
}

/**
 * Put the backup's files where they belong, and leave in its database only what may be merged: see merge.sql. Returns
 * how many books have no file anywhere, and the covers that are no longer used.
 */
async function takeFiles(c: Ctx, src: Db, zip: ZipReader | null) {
  const names = zip?.names().filter((n) => n.startsWith('books/')).map((n) => n.slice(6)) ?? []
  const columns = 'id, title, author, format, cover, file_at, cover_at'
  let missing = 0
  const replaced: string[] = []
  for (const book of src.all<BookRow>(`SELECT ${columns} FROM books`)) {
    const { id, cover } = book
    const here = c.db.one<BookRow>(`SELECT ${columns} FROM books WHERE id = ?1`, id)
    const usable = isBookId(id) && SUPPORTED.includes(book.format)
    const taken = !!zip && usable && (await takeBookFiles(c, zip, names, book, here))
    if (!usable || (!here && !taken)) {
      missing++
      src.run('DELETE FROM books WHERE id = ?1', id)
      continue
    }
    if (!taken) src.run('UPDATE books SET file_at = 0 WHERE id = ?1', id)
    const wanted = !here || !here.cover || book.cover_at > here.cover_at
    const picture = zip && wanted && isCoverOf(cover, id) ? await zip.read(`covers/${cover}`) : null
    if (picture) {
      c.covers.forget(cover!)
      await c.blobs.write('covers', cover!, picture)
      if (here?.cover && here.cover !== cover) replaced.push(here.cover)
    } else src.run('UPDATE books SET cover = NULL, cover_at = 0 WHERE id = ?1', id)
  }
  return { missing, replaced }
}

/** Put the backup's database together with the library's. All of it or nothing. Returns how many books are new. */
function merge(c: Ctx, bytes: Uint8Array): number {
  c.db.exec("ATTACH ':memory:' AS src")
  try {
    load(c.sqlite3, c.raw, 'src', bytes)
    return c.db.tx(() => {
      const count = () => c.db.one<{ n: number }>('SELECT COUNT(*) AS n FROM main.books')!.n
      const before = count()
      c.db.exec(MERGE)
      for (const { id } of c.db.all<{ id: string }>('SELECT id FROM main.plugins')) takeSettings(c.db, id)
      return count() - before
    })
  } finally {
    c.db.exec('DETACH src')
  }
}

async function takeBackup(c: Ctx, file: Blob) {
  const start = new TextDecoder('latin1').decode(await file.slice(0, 16).arrayBuffer())
  let zip: ZipReader | null = null
  let bytes: Uint8Array | null = null
  if (start.startsWith('PK')) {
    zip = await ZipReader.open(file)
    bytes = (await zip?.read(DATABASE)) ?? null
  } else if (start === 'SQLite format 3\0') bytes = new Uint8Array(await file.arrayBuffer())
  if (!bytes) throw NOT_ONE

  const { copy, settings } = openBackup(c.sqlite3, bytes)
  try {
    const { missing, replaced } = await takeFiles(c, new Db(copy), zip)
    const books = merge(c, c.sqlite3.capi.sqlite3_js_db_export(copy.pointer!))
    for (const cover of replaced) {
      c.covers.forget(cover)
      await c.blobs.remove('covers', cover).catch(() => {})
    }
    return { books, missing, settings }
  } finally {
    copy.close()
  }
}

const commands: Record<string, Handler> = {
  make_backup: (c, { whole, settings }) => makeBackup(c, whole, settings),
  take_backup: (c, { file }) => takeBackup(c, file),
}
export default commands
