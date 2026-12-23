// npm test: plugins from GitHub (src/lib/plugins/github.ts), against a stand-in for its answers.

import assert from 'node:assert/strict'
import test from 'node:test'
import { unzipSync } from 'fflate'
import { download, listStore, placeOf, STORE } from '../src/lib/plugins/github.ts'

test('links', () => {
  const at = (repo, ref = 'HEAD', folder = '') => ({ repo, ref, folder })
  for (const [link, place] of [
    ['someone/my-plugin', at('someone/my-plugin')],
    [' https://github.com/someone/my.plugin/ ', at('someone/my.plugin')],
    ['https://github.com/someone/plugin.git', at('someone/plugin')],
    ['github.com/someone/plugin?tab=readme#top', at('someone/plugin')],
    ['https://github.com/a/b/tree/main/plugins/My%20Plugin', at('a/b', 'main', 'plugins/My Plugin')],
    ['https://github.com/timurcravtov/readaheadpluginstore/tree/main/plugins/X', at(STORE, 'main', 'plugins/X')],
  ]) assert.deepEqual(placeOf(link), place, link)
  for (const bad of ['', 'plugin', 'https://example.com/a/b', 'https://github.com.evil.com/a/b', 'https://github.com/a/b/blob/main/main.js', 'a/..', 'https://github.com/a/b/tree', 'a/b/tree/%'])
    assert.equal(placeOf(bad), null, bad)
})

/** Answer as GitHub would for a repository with these files. */
function github(files, status = 200) {
  const asked = []
  globalThis.fetch = async (url) => {
    asked.push(url)
    if (status !== 200) return new Response('{}', { status })
    if (url.includes('/commits/')) return Response.json({ sha: 'c0' })
    if (url.includes('/git/trees/')) return Response.json({ truncated: false, tree: Object.entries(files).map(([path, text]) => ({ path, type: 'blob', mode: text === null ? '120000' : '100644', size: text?.length ?? 1 })) })
    const path = decodeURIComponent(url.split('/c0/')[1])
    return path in files ? new Response(files[path]) : new Response('', { status: 404 })
  }
  return asked
}
const manifest = (id, version = '1.0.0') => JSON.stringify({ id, name: id, version })

test('the store lists what is whole', async () => {
  const asked = github({
    'README.md': 'x', 'examples/Sample/manifest.json': manifest('Sample'),
    'plugins/Zed/manifest.json': manifest('Zed', '2.0.0'), 'plugins/Zed/README.md': 'about', 'plugins/Zed/banner.png': 'x',
    'plugins/Abc/manifest.json': manifest('Abc'), 'plugins/Broken/manifest.json': '{',
  })
  const list = await listStore()
  assert.deepEqual(list.map((p) => [p.id, p.version, p.readme, !!p.banner]), [['Abc', '1.0.0', '', false], ['Zed', '2.0.0', 'about', true]])
  // What is shown is as of one commit, and so is what is then downloaded.
  assert.ok(list.every((p) => p.ref === 'c0' && p.repo === STORE))
  assert.ok(asked.every((u) => /^https:\/\/(api\.github|raw\.githubusercontent)\.com\//.test(u)))
})

const unzipped = async (place) => {
  const out = unzipSync(Uint8Array.from(atob(await download(place)), (c) => c.charCodeAt(0)))
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, new TextDecoder().decode(v)]))
}

test('only the plugin itself is downloaded', async () => {
  github({ 'plugins/A/manifest.json': '{}', 'plugins/A/lib/a b.js': 'code', 'plugins/A/.github/x': 'no', 'plugins/A/out': null, 'plugins/AB/main.js': 'other' })
  assert.deepEqual(await unzipped({ repo: 'a/b', ref: 'main', folder: 'plugins/A' }), { 'manifest.json': '{}', 'lib/a b.js': 'code' })
  github({ 'manifest.json': '{}', 'main.js': 'code' })
  assert.deepEqual(await unzipped({ repo: 'a/b', ref: 'HEAD', folder: '' }), { 'manifest.json': '{}', 'main.js': 'code' })
})

test('what is wrong is said', async () => {
  const place = { repo: 'a/b', ref: 'HEAD', folder: '' }
  const says = (words) => assert.rejects(download(place), (e) => String(e).includes(words))
  github({ 'plugins/A/manifest.json': '{}' }); await says('folder of one')
  github({ 'main.js': '' }); await says('no manifest.json')
  github({ 'manifest.json': '{}', 'big.bin': 'x'.repeat(10 * 1024 * 1024) }); await says('too large')
  github({}, 403); await says('requests an hour')
  github({}, 404); await says('private')
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }; await says('could not be reached')
})
