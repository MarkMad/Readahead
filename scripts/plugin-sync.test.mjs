// npm test: plugins between devices in the web version (src/lib/backend/web/store/sync/plugins.ts), on a real database.
// The desktop app's side is tested in src-tauri/src/sync/plugins.rs.

import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

// The app's modules leave the ending out, which Vite fills in.
registerHooks({ resolve: (name, context, next) => next(/^\.{1,2}\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) })
const { SCHEMA, migrate } = await import('../src/lib/backend/web/store/schema.ts')
const { forgetItems, listItems, noteSettings, setItem, takeSettings } = await import('../src/lib/backend/web/store/pluginItems.ts')
const { mergePlugins, parsePlugins, syncPlugins } = await import('../src/lib/backend/web/store/sync/plugins.ts')

const DAY = 24 * 60 * 60 * 1000

/** A device's library, with the calls of store/db.ts. */
function device(...plugins) {
  const raw = new DatabaseSync(':memory:')
  const run = (sql, params) => {
    const given = params.map((p) => (typeof p === 'boolean' ? Number(p) : (p ?? null)))
    return raw.prepare(sql).all(...given.slice(0, Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])))))
  }
  const db = { all: (sql, ...p) => run(sql, p), one: (sql, ...p) => run(sql, p)[0], run: (sql, ...p) => void run(sql, p), exec: (sql) => raw.exec(sql), tx: (fn) => fn() }
  migrate(db)
  db.add = (id) => (db.run('INSERT INTO plugins (id, origin, added_at) VALUES (?1, ?2, 1)', id, 'someone/store'), takeSettings(db, id))
  db.remove = (id, everywhere = false) => (db.run('DELETE FROM plugins WHERE id = ?1', id), forgetItems(db, id, everywhere))
  plugins.forEach(db.add)
  return db
}

function cloud() {
  const files = new Map()
  const place = { files, writes: 0, readRoot: async (name) => files.get(name) ?? null, writeRoot: async (name, data) => (place.writes++, void files.set(name, data)) }
  return place
}
const words = (db) => listItems(db, 'Words', 'data')
const settings = (db) => JSON.parse(db.one("SELECT settings FROM plugins WHERE id = 'Words'").settings)
const all = async (place, ...devices) => {
  for (const d of devices) await syncPlugins(d, place)
}

test('what each device saved is kept, whatever the word, and removals travel', async () => {
  const [a, b, place] = [device('Words'), device('Words'), cloud()]
  setItem(a, 'Words', 'sea', { n: 1 })
  // Names every object in JavaScript has already.
  for (const key of ['constructor', '__proto__', 'toString']) setItem(b, 'Words', key, 1)
  await all(place, a, b, a)
  for (const d of [a, b]) assert.deepEqual(Object.keys(words(d)).sort(), ['__proto__', 'constructor', 'sea', 'toString'])
  setItem(a, 'Words', 'constructor', null)
  setItem(b, 'Words', 'sea', { n: 2 })
  await all(place, a, b, a)
  for (const d of [a, b]) {
    assert.deepEqual(Object.keys(words(d)).sort(), ['__proto__', 'sea', 'toString'])
    assert.deepEqual(words(d).sea, { n: 2 })
  }
  const { writes } = place
  await all(place, a, b, a)
  assert.equal(place.writes, writes, 'nothing new is not written')
})

test('a new device hears of a plugin, and has its things once it is added', async () => {
  const [a, b, place] = [device('Words'), device(), cloud()]
  await all(place, b)
  assert.equal(place.files.size, 0, 'no plugins, no file')
  const manifest = { settings: [{ key: 'big', type: 'toggle', default: false }, { key: 'size', type: 'number', default: 2 }, { key: 'token', type: 'text', default: '', secret: true }] }
  noteSettings(a, 'Words', manifest, {}, { big: true, size: 2, token: 'hush' })
  setItem(a, 'Words', 'sea', 1)
  a.run("INSERT INTO meta (key, value) VALUES ('sync.provider', 'gdrive')")
  await all(place, a, b)
  assert.ok(!new TextDecoder().decode(place.files.get('plugins.json')).includes('hush'))
  assert.equal(b.all('SELECT id FROM plugins').length, 0, 'it is not added by itself')
  assert.deepEqual(b.all('SELECT plugin, origin FROM plugin_devices WHERE installed = 1').map((r) => ({ ...r })), [{ plugin: 'Words', origin: 'someone/store' }])
  b.add('Words')
  assert.deepEqual(settings(b), { big: true })
  assert.deepEqual(words(b), { sea: 1 })

  a.remove('Words')
  await all(place, a, b, a)
  assert.deepEqual(words(b), { sea: 1 }, 'taken off one device, it stays on the other')
  a.add('Words')
  assert.deepEqual(words(a), { sea: 1 }, 'and is back with everything when added again')

  a.remove('Words', true)
  await all(place, a, b, a)
  for (const d of [a, b]) assert.deepEqual(words(d), {}, 'what it saved is gone from every device when asked')
  assert.equal(b.all('SELECT id FROM plugins').length, 1, 'which keep the plugin')
  assert.ok(!new TextDecoder().decode(place.files.get('plugins.json')).includes('"value":"1"'))
  a.add('Words')
  assert.deepEqual([words(a), settings(a)], [{}, {}], 'and it starts empty when added again')
})

test('without sync, a removed plugin leaves nothing', () => {
  const a = device('Words')
  setItem(a, 'Words', 'sea', 1)
  a.remove('Words')
  a.add('Words')
  assert.deepEqual(words(a), {})
})

test('a change made while the sync waits is not undone', async () => {
  const [a, b, place] = [device('Words'), device('Words'), cloud()]
  setItem(a, 'Words', 'sea', 1)
  await all(place, a, b)
  setItem(a, 'Words', 'sea', 2)
  await all(place, a)
  const { readRoot } = place
  place.readRoot = async (name) => {
    const file = await readRoot(name)
    setItem(b, 'Words', 'sea', 3)
    return file
  }
  await all(place, b)
  assert.deepEqual(words(b), { sea: 3 })
})

test('a file from a newer app, or a broken one, is left alone', async () => {
  const [a, place] = [device('Words'), cloud()]
  for (const [file, says] of [['{"version":2,"plugins":{}}', /newer version/], ['oops', /could not be read/], ['{}', /could not be read/]]) {
    place.files.set('plugins.json', new TextEncoder().encode(file))
    await assert.rejects(syncPlugins(a, place).catch((e) => Promise.reject(new Error(e))), says)
  }
  assert.equal(place.writes, 0)
})

test('devices and plugins long gone are forgotten', () => {
  const now = Date.now()
  const old = now - 180 * DAY
  const state = (devices) => parsePlugins(JSON.stringify({ version: 1, plugins: { Words: { devices, items: { sea: { value: '1', updatedAt: old }, gone: { value: null, updatedAt: old } } } } }))
  const has = (installed, updatedAt) => ({ installed, origin: null, updatedAt })
  const left = mergePlugins(state({ lost: has(true, old), here: has(true, now) }), {}, now).Words
  assert.deepEqual([Object.keys(left.devices), Object.keys(left.items)], [['here'], ['sea']])
  assert.deepEqual(mergePlugins(state({ lost: has(true, old) }), {}, now), {})
})

test('an item is held to its limits', () => {
  const a = device('Words')
  assert.throws(() => setItem(a, 'Nobody', 'x', 1))
  assert.throws(() => setItem(a, 'Words', '', 1))
  assert.throws(() => setItem(a, 'Words', 'x', 'y'.repeat(5 * 1024 * 1024)))
  assert.ok(SCHEMA.includes('plugin_items'))
})
