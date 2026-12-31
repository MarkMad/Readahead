// npm test: books between devices in the web version (src/lib/backend/web/store/sync/engine.ts), on a real database.
// The desktop app's side is tested in src-tauri/src/sync/mod.rs.

import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

// The app's modules leave the ending out, which Vite fills in.
registerHooks({ resolve: (name, context, next) => next(/^\.{1,2}\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) })
const { migrate } = await import('../src/lib/backend/web/store/schema.ts')
const { default: commands, removeBook, startSync } = await import('../src/lib/backend/web/store/library.ts')
const { default: organizeCommands } = await import('../src/lib/backend/web/store/organize.ts')
const { run: sync } = await import('../src/lib/backend/web/store/sync/engine.ts')
const { default: syncCommands } = await import('../src/lib/backend/web/store/sync/commands.ts')
const { emptyBook, hasLeft, isRemoved, mergeBook } = await import('../src/lib/backend/web/store/sync/state.ts')

const bytes = (text) => new TextEncoder().encode(text)
const words = (data) => new TextDecoder().decode(data)

/** A device's library: the database with the calls of store/db.ts, and its files. */
function device() {
  const raw = new DatabaseSync(':memory:')
  const run = (sql, params) => {
    const given = params.map((p) => (typeof p === 'boolean' ? Number(p) : (p ?? null)))
    return raw.prepare(sql).all(...given.slice(0, Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])))))
  }
  const db = { all: (sql, ...p) => run(sql, p), one: (sql, ...p) => run(sql, p)[0], run: (sql, ...p) => void run(sql, p), exec: (sql) => raw.exec(sql), tx: (fn) => fn() }
  migrate(db)
  const files = new Map()
  const blobs = {
    read: async (area, name) => files.get(`${area}/${name}`) ?? null,
    write: async (area, name, data) => void files.set(`${area}/${name}`, data),
    exists: async (area, name) => files.has(`${area}/${name}`),
    remove: async (area, name) => void files.delete(`${area}/${name}`),
  }
  return { db, blobs, covers: { forget() {} }, files }
}

function cloud() {
  const root = new Map()
  const files = new Map()
  const names = (area) => [...files.keys()].filter((k) => k.startsWith(`${area}/`)).map((k) => k.slice(area.length + 1))
  return {
    root, files, names,
    said: () => words(root.get('state.json')),
    readRoot: async (name) => root.get(name) ?? null,
    writeRoot: async (name, data) => void root.set(name, data),
    listArea: async (area) => names(area),
    readArea: async (area, name) => files.get(`${area}/${name}`),
    writeArea: async (area, name, data) => void files.set(`${area}/${name}`, data),
    deleteArea: async (area, name) => void files.delete(`${area}/${name}`),
    listLegacyBlobs: async () => [],
  }
}

function add(c, id, title = 'T') {
  c.files.set(`books/${id}.epub`, bytes(`contents of ${id}`))
  c.db.run('INSERT INTO books (id, title, format, added_at) VALUES (?1, ?2, ?3, 1)', id, title, 'epub')
}
const mark = (c, id, cfi) =>
  c.db.run("INSERT INTO highlights (book_id, cfi, section, color, style, text, created_at, updated_at) VALUES (?1, ?2, 0, 'yellow', 'highlight', 't', ?3, ?3)", id, cfi, Date.now())
const marks = (c, id) => c.db.all('SELECT cfi FROM highlights WHERE book_id = ?1 ORDER BY cfi', id).map((r) => r.cfi)
const books = (c) => c.db.all('SELECT id FROM books ORDER BY id').map((r) => r.id)
const synced = (c, id) => c.db.one('SELECT sync_enabled FROM books WHERE id = ?1', id).sync_enabled === 1
const stop = (c, id, deleteStored) => commands.set_book_sync(c, { id, enabled: false, deleteStored }, { headers: {} })

test('a book taken out of sync is deleted from the store and kept on every device', async () => {
  const [a, b, c, place] = [device(), device(), device(), cloud()]
  add(a, 'novel', 'Hidden')
  add(a, 'other')
  a.files.set('covers/novel.jpg', bytes('cover'))
  a.db.run("UPDATE books SET cover = 'novel.jpg', cover_at = 1 WHERE id = 'novel'")
  // Edited in the app.
  a.files.set('books/novel.original.epub', a.files.get('books/novel.epub'))
  a.files.set('books/novel.epub', bytes('edited'))
  a.db.run("UPDATE books SET file_at = 7 WHERE id = 'novel'")
  mark(a, 'novel', 'one')
  await sync(a, place)
  await sync(b, place)
  mark(b, 'novel', 'only on b')
  assert.equal(place.files.size, 4, 'two books, a cover and an edit')
  assert.ok(place.said().includes('Hidden'))

  stop(a, 'novel', true)
  await sync(a, place)
  assert.equal(place.files.size, 1, 'the other book stays')
  assert.ok(!place.said().includes('Hidden'), 'nor is anything told of it')

  const report = await sync(b, place)
  assert.deepEqual([report.booksUploaded, report.booksRemoved], [0, 0])
  await sync(c, place)
  assert.deepEqual([books(a), books(b), books(c)], [['novel', 'other'], ['novel', 'other'], ['other']])
  assert.equal(words(b.files.get('books/novel.epub')), 'edited')
  assert.ok(b.files.has('covers/novel.jpg'))
  assert.deepEqual([marks(a, 'novel'), marks(b, 'novel')], [['one'], ['one', 'only on b']])
  assert.deepEqual([synced(a, 'novel'), synced(b, 'novel'), synced(b, 'other')], [false, false, true])
  for (const d of [a, b, c]) assert.equal((await sync(d, place)).uploaded, false, 'nothing left to tell')
  assert.equal(place.files.size, 1)

  // Put in sync again on B: C gets it, as edited, and A keeps its own to itself.
  startSync(b.db, 'novel')
  await sync(b, place)
  await sync(a, place)
  await sync(c, place)
  assert.equal(place.names('edits').length, 1, 'the edit is stored again')
  assert.equal(words(c.files.get('books/novel.epub')), 'edited')
  assert.deepEqual([marks(c, 'novel'), marks(a, 'novel')], [['one', 'only on b'], ['one']])
  assert.equal(synced(a, 'novel'), false)
  mark(a, 'novel', 'only on a')
  startSync(a.db, 'novel')
  await sync(a, place)
  await sync(b, place)
  assert.deepEqual(marks(a, 'novel'), ['one', 'only on a', 'only on b'])
  assert.deepEqual(marks(b, 'novel'), ['one', 'only on a', 'only on b'])
  assert.equal((await sync(a, place)).uploaded, false)
})

test('stopping without deleting leaves the store and the other devices as they are', async () => {
  const [a, b, place] = [device(), device(), cloud()]
  add(a, 'novel')
  await sync(a, place)
  await sync(b, place)
  stop(a, 'novel', false)
  await sync(a, place)
  await sync(b, place)
  assert.equal(place.names('books').length, 1)
  assert.deepEqual([synced(a, 'novel'), synced(b, 'novel')], [false, true])
})

test('a book deleted here right after still leaves the store, and an older app does not keep it there', async () => {
  const [a, b, place] = [device(), device(), cloud()]
  add(a, 'novel')
  await sync(a, place)
  await sync(b, place)
  const [before, files] = [place.root.get('state.json'), new Map(place.files)]
  stop(a, 'novel', true)
  await removeBook(a, 'novel', 'this-device')
  await sync(a, place)
  await sync(b, place)
  assert.equal(place.files.size, 0)
  assert.deepEqual([books(a), books(b)], [[], ['novel']])

  // An app from before this writes the document as it knew it, and stores the book again.
  place.root.set('state.json', before)
  for (const [name, data] of files) place.files.set(name, data)
  await sync(b, place)
  assert.equal(place.files.size, 0)
  assert.deepEqual(books(b), ['novel'])
})

test('two copies of a book that left are merged as the desktop app does it', () => {
  const full = { ...emptyBook(), title: 'Secret', addedAt: 5, highlights: [{ cfi: 'a', section: 0, color: 'yellow', style: 'highlight', text: 't', progress: null, createdAt: 5, updatedAt: 5, note: null }] }
  const left = { ...emptyBook(), leftAt: 9 }
  const gone = mergeBook(full, left, 1000)
  assert.deepEqual(gone, { ...emptyBook(), addedAt: 5, leftAt: 9 })
  assert.deepEqual(mergeBook(left, full, 1000), gone)
  assert.deepEqual(mergeBook(gone, full, 1000), gone)
  const again = mergeBook(gone, { ...full, addedAt: 12 }, 1000)
  assert.deepEqual([hasLeft(again), again.leftAt, again.highlights.length], [false, 0, 1])
  const removed = mergeBook({ ...full, removedAt: 7 }, left, 1000)
  assert.deepEqual([isRemoved(removed), hasLeft(removed)], [true, false])
})

test('new books can be left out of sync until asked', async () => {
  const [a, place] = [device(), cloud()]
  const make = (name) => commands.import_book_bytes(a, {}, { body: bytes(name), headers: { 'x-book-name': `${name}.txt` } })
  const set = (on) => syncCommands.sync_set_new(a, { on })
  set(false)
  const { book } = await make('mine')
  await sync(a, place)
  assert.equal(place.names('books').length, 0)

  startSync(a.db, book.id)
  set(true)
  await make('shared')
  await sync(a, place)
  assert.equal(place.names('books').length, 2)
})

test('custom sort order of books and folders syncs and merges independently of folder renames', async () => {
  const [a, b, place] = [device(), device(), cloud()]
  add(a, 'one', 'One')
  add(a, 'two', 'Two')
  const f1 = organizeCommands.create_folder(a, { name: 'Alpha', parentId: null })
  const f2 = organizeCommands.create_folder(a, { name: 'Beta', parentId: null })
  await sync(a, place)
  await sync(b, place)

  // Device A reorders both books and both folders, and syncs.
  organizeCommands.set_books_order(a, { entries: [{ id: 'two', sortOrder: 1000 }, { id: 'one', sortOrder: 2000 }] })
  organizeCommands.set_folders_order(a, { entries: [{ id: f2.id, sortOrder: 1000 }, { id: f1.id, sortOrder: 2000 }] })
  await sync(a, place)
  await sync(b, place)

  const bOrders = Object.fromEntries(b.db.all('SELECT id, sort_order FROM books').map((r) => [r.id, r.sort_order]))
  const fOrders = Object.fromEntries(b.db.all('SELECT id, sort_order FROM folders').map((r) => [r.id, r.sort_order]))
  assert.deepEqual(bOrders, { one: 2000, two: 1000 })
  assert.deepEqual(fOrders, { [f1.id]: 2000, [f2.id]: 1000 })

  // Concurrent offline edits: A renames f1 while B moves f1 before f2. Both changes survive merge.
  organizeCommands.rename_folder(a, { id: f1.id, name: 'Alpha Renamed' })
  organizeCommands.set_folders_order(b, { entries: [{ id: f1.id, sortOrder: 500 }] })
  await sync(a, place)
  await sync(b, place)
  await sync(a, place)

  for (const dev of [a, b]) {
    const f = organizeCommands.list_folders(dev).find((x) => x.id === f1.id)
    assert.equal(f.name, 'Alpha Renamed')
    assert.equal(f.sortOrder, 500)
  }
})

test('library organization rules sync between devices with latest edit winning', async () => {
  const [a, b, place] = [device(), device(), cloud()]
  const r1 = JSON.stringify([{ id: 'r1', name: 'Comics', enabled: true, match: 'all', conditions: [{ field: 'format', op: 'in', value: 'cbz, cbr' }], actions: { folder: 'Comics', addTags: [], removeTags: [], pin: null, read: null, sync: null } }])
  organizeCommands.save_rules(a, { rules: r1 })
  await sync(a, place)
  await sync(b, place)
  assert.equal(organizeCommands.get_rules(b).rules, r1)

  const r2 = JSON.stringify([])
  organizeCommands.save_rules(b, { rules: r2 })
  await sync(b, place)
  await sync(a, place)
  assert.equal(organizeCommands.get_rules(a).rules, r2)
})
