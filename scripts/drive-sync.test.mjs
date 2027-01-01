// npm test: what the web version asks of Google Drive (src/lib/backend/web/store/sync/drive.ts), on a stand-in for it.
// The desktop app's side is tested in src-tauri/src/sync/gdrive/tests.rs.

import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test, { beforeEach } from 'node:test'

// The app's modules leave the ending out, which Vite fills in.
registerHooks({ resolve: (name, context, next) => next(/^\.{1,2}\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) })
const { Drive } = await import('../src/lib/backend/web/store/sync/drive.ts')

const FOLDER = 'application/vnd.google-apps.folder'
const bytes = (text) => new TextEncoder().encode(text)
const words = (data) => new TextDecoder().decode(data)

let files, log, next, busy, token, sessions
beforeEach(() => {
  ;[files, log, next, busy, token, sessions] = [new Map(), [], 0, 0, 1, new Map()]
})

function put(id, about, data) {
  id ??= `id${next++}`
  files.set(id, { name: about.name, mimeType: about.mimeType ?? '', parents: about.parents ?? [], ...files.get(id), data })
  return Response.json({ id })
}

globalThis.fetch = async (url, { method = 'GET', headers, body } = {}) => {
  const { pathname: path, searchParams: query } = new URL(url, 'http://app')
  log.push(`${method} ${path}`)
  await new Promise((done) => setTimeout(done, 1))
  if (path === '/auth/token') return Response.json({ access_token: `t${token}`, expires_in: 3600 })
  if (new Headers(headers).get('authorization') !== `Bearer t${token}`) return new Response('{}', { status: 401 })
  if (busy-- > 0) return Response.json({ error: { message: 'Slow down', errors: [{ reason: 'userRateLimitExceeded' }] } }, { status: 403 })
  const id = /\/files\/(\w+)$/.exec(path)?.[1]
  if (path.startsWith('/session/')) return put(...sessions.get(path), new Uint8Array(body))
  if (path.startsWith('/upload/')) {
    if (query.get('uploadType') === 'resumable') {
      const session = `/session/${next++}`
      sessions.set(session, [id, JSON.parse(body)])
      return new Response('', { headers: { location: `https://x${session}` } })
    }
    const mark = new Headers(headers).get('content-type').split('boundary=')[1]
    const [, about, data] = Buffer.from(await body.arrayBuffer()).toString('latin1').split(`--${mark}`)
    const part = (p) => Buffer.from(p.slice(p.indexOf('\r\n\r\n') + 4, -2), 'latin1')
    return put(id, JSON.parse(part(about).toString()), new Uint8Array(part(data)))
  }
  if (method === 'POST') return put(null, JSON.parse(body), bytes(''))
  if (method === 'DELETE') return new Response(null, { status: files.delete(id) ? 204 : 404 })
  if (id) return new Response(files.get(id).data)
  const [from, size] = [Number(query.get('pageToken')), Number(query.get('pageSize'))]
  const all = [...files].map(([id, { data, ...f }]) => ({ id, ...f }))
  return Response.json({ files: all.slice(from, from + size), nextPageToken: from + size < all.length ? String(from + size) : undefined })
}

test('files go up and come back, and uploads that go on together share their folders', async () => {
  const drive = new Drive()
  const large = new Uint8Array(5 * 1024 * 1024 + 9).map((_, i) => i % 251)
  await Promise.all([
    drive.writeArea('books', 'Война [1].epub', bytes('one\r\n--two')),
    drive.writeArea('books', 'large.pdf', large),
    drive.writeArea('covers', '1.jpg', bytes('cover')),
    drive.writeRoot('state.json', bytes('{}')),
  ])
  assert.equal([...files.values()].filter((f) => f.mimeType === FOLDER).length, 3)
  await drive.writeRoot('state.json', bytes('{"a":1}'))

  const other = new Drive()
  assert.deepEqual((await other.listArea('books')).sort(), ['large.pdf', 'Война [1].epub'])
  assert.equal(words(await other.readArea('books', 'Война [1].epub')), 'one\r\n--two')
  assert.ok(Buffer.from(await other.readArea('books', 'large.pdf')).equals(Buffer.from(large)))
  assert.equal(words(await other.readRoot('state.json')), '{"a":1}')
  await other.deleteArea('covers', '1.jpg')
  assert.deepEqual(await other.listArea('covers'), [])
  assert.equal(await other.readRoot('version.txt'), null)
  assert.equal(log.filter((l) => l === 'GET /drive/v3/files').length, 2, 'one list each')
})

test('a file of another folder is not taken for one of these, and of two the older one is', async () => {
  const drive = new Drive()
  await drive.writeRoot('state.json', bytes('mine'))
  put(null, { name: 'state.json', parents: ['elsewhere'] }, bytes('not mine'))
  put(null, { name: 'state.json', parents: ['id0'] }, bytes('newer'))
  assert.equal(words(await new Drive().readRoot('state.json')), 'mine')
})

test('a long list is read to the end', async () => {
  await new Drive().writeArea('books', 'first.epub', bytes('1'))
  const books = [...files].find(([, f]) => f.name === 'books')[0]
  for (let i = 0; i < 1500; i++) put(null, { name: `${i}.epub`, parents: [books] }, bytes('x'))
  assert.equal((await new Drive().listArea('books')).length, 1501)
})

test('a busy Google is waited for, and an old sign-in renewed', async () => {
  const drive = new Drive()
  await drive.writeRoot('state.json', bytes('1'))
  busy = 1
  token = 2
  await drive.writeRoot('state.json', bytes('2'))
  assert.equal(words(await drive.readRoot('state.json')), '2')
})
