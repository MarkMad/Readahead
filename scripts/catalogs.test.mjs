// npm test: signing in to online catalogs in the web version (src/lib/backend/web/store/catalogs.ts), on a real
// database. The desktop app's side is tested in src-tauri/src/opds.rs.

import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

// The app's modules leave the ending out, which Vite fills in.
registerHooks({ resolve: (name, context, next) => next(/^\.{1,2}\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) })
const { migrate } = await import('../src/lib/backend/web/store/schema.ts')
const { default: commands } = await import('../src/lib/backend/web/store/catalogs.ts')
const { basic, covers } = await import('../src/lib/backend/web/catalogSignIn.ts')

const HOME = 'https://books.example/opds'

function library() {
  const raw = new DatabaseSync(':memory:')
  const run = (sql, params) => {
    const given = params.map((p) => (typeof p === 'boolean' ? Number(p) : (p ?? null)))
    return raw.prepare(sql).all(...given.slice(0, Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])))))
  }
  const db = { all: (sql, ...p) => run(sql, p), one: (sql, ...p) => run(sql, p)[0], run: (sql, ...p) => void run(sql, p), exec: (sql) => raw.exec(sql), tx: (fn) => fn() }
  migrate(db)
  return { db, call: (name, args = {}) => commands[name]({ db }, args, { headers: {} }) }
}

const kept = (l) => l.db.all("SELECT key FROM meta WHERE key LIKE '%catalog%'").length

test('a catalog keeps its password, told to the list by name only', () => {
  const l = library()
  l.call('add_catalog', { url: HOME, name: 'Home' })
  assert.equal(l.call('list_catalogs')[0].user, null)
  l.call('set_catalog_sign_in', { url: HOME, user: 'me', password: 'secret', from: null })
  assert.deepEqual({ ...l.call('list_catalogs')[0] }, { url: HOME, name: 'Home', user: 'me' })
  assert.deepEqual(l.call('catalog_sign_in', { url: HOME }), { user: 'me', password: 'secret' })
  assert.ok(!JSON.stringify(l.db.all('SELECT * FROM catalogs')).includes('secret'), 'what syncs has no password')
})

test('a password not typed again stays, also under a new address', () => {
  const l = library()
  l.call('add_catalog', { url: HOME, name: 'Home' })
  l.call('set_catalog_sign_in', { url: HOME, user: 'me', password: 'secret', from: null })
  l.call('set_catalog_sign_in', { url: HOME, user: 'me', password: null, from: HOME })
  assert.equal(l.call('catalog_sign_in', { url: HOME }).password, 'secret')
  // One written in the address, as Jellyfin's instructions have it.
  const written = 'https://ann:p%40ss@nas.example/opds'
  l.call('add_catalog', { url: written, name: 'NAS' })
  assert.equal(l.call('list_catalogs')[1].user, 'ann')
  l.call('set_catalog_sign_in', { url: 'https://nas.example/opds', user: 'ann', password: null, from: written })
  assert.equal(l.call('catalog_sign_in', { url: 'https://nas.example/opds' }).password, 'p@ss')
})

test('the password goes with the catalog, wherever it was removed', () => {
  const l = library()
  for (const remove of [() => l.call('remove_catalog', { url: HOME }), () => l.db.run('UPDATE catalogs SET removed = 1')]) {
    l.call('add_catalog', { url: HOME, name: 'Home' })
    l.call('set_catalog_sign_in', { url: HOME, user: 'me', password: 'secret', from: null })
    assert.equal(kept(l), 2)
    remove()
    assert.deepEqual(l.call('list_catalogs'), [])
    assert.equal(kept(l), 0)
  }
})

test('the password goes to the catalog’s own server only', () => {
  assert.ok(covers(HOME, 'https://books.example/opds/download/1'))
  assert.ok(covers('http://books.example/opds', 'https://books.example/x'))
  for (const url of ['http://books.example/x', 'https://books.example:8443/x', 'https://cdn.books.example/x', 'https://books.example.evil.example/x']) {
    assert.ok(!covers(HOME, url), url)
  }
  assert.ok(!covers('http://books.example:8096/', 'https://books.example:8096/'))
  assert.equal(basic({ user: 'me', password: 'pa:ss' }), 'Basic bWU6cGE6c3M=')
  assert.equal(Buffer.from(basic({ user: 'Аня', password: 'пароль' }).slice(6), 'base64').toString(), 'Аня:пароль')
})
