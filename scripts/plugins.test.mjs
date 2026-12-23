// npm test: the web version's checks of a plugin, held to the same examples as the desktop app's (manifest.rs), and how
// its files are put together.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { link } from '../src/lib/backend/web/plugins/link.ts'
import { allowsHost, isId, isPermission, readManifest } from '../src/lib/backend/web/plugins/manifest.ts'

const examples = JSON.parse(readFileSync(new URL('../src-tauri/src/plugins/manifests.json', import.meta.url), 'utf8'))
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const bytes = (text) => new TextEncoder().encode(text)

test('ids, permissions and websites', () => {
  const { ids, permissions, hosts } = examples
  for (const [{ good, bad }, is] of [[ids, isId], [permissions, isPermission], [hosts, (h) => allowsHost(hosts.granted, h)]]) {
    for (const v of good) assert.ok(is(v), v)
    for (const v of bad) assert.ok(!is(v), v)
  }
})

test('what is wrong with a manifest is said', () => {
  for (const { with: patch, says } of examples.manifests) {
    const json = JSON.stringify({ id: 'MyPlugin', name: 'My plugin', version: '1.0.0', ...patch })
    let error
    try {
      readManifest(bytes(json), version)
    } catch (e) {
      error = String(e)
    }
    if (says) assert.ok(error?.includes(says), `${json}: ${error}`)
    else assert.equal(error, undefined, json)
  }
})

const files = (all) => new Map(Object.entries(all).map(([path, text]) => [path, bytes(text)]))

test('a module comes after the ones it loads', () => {
  const { modules, assets } = link(files({
    'manifest.json': '{}',
    'main.js': `import { a } from './lib/a.js'\nexport { b } from "./b.js"\nimport './b.js'\nconst c = () => import('./lib/c.js')\nconst no = "from './d.js'" // import './d.js'\nexport default 'x'`,
    'b.js': 'export const b = 1',
    'lib/a.js': `import { b } from '../b.js'\nexport const a = b`,
    'lib/c.js': 'export default 2',
    'unused.js': `import 'nowhere'`,
    'pic.png': 'x',
  }))
  assert.deepEqual(modules.map((m) => m.path), ['b.js', 'lib/a.js', 'lib/c.js', 'main.js'])
  assert.deepEqual(modules.at(-1).pieces.filter((p) => typeof p !== 'string').map((p) => p.file), ['lib/a.js', 'b.js', 'b.js', 'lib/c.js'])
  assert.ok(modules.at(-1).pieces.at(-1).includes(`"from './d.js'"`))
  assert.deepEqual(Object.keys(assets), ['pic.png'])
})

test('a file for a thread is there too, with what it loads', () => {
  const { modules } = link(files({ 'main.js': `export default { onload: (api) => api.thread('work/thread.js') }`, 'work/thread.js': `import { a } from '../a.js'`, 'a.js': 'export const a = 1', 'other.js': '' }))
  assert.deepEqual(modules.map((m) => m.path), ['main.js', 'a.js', 'work/thread.js'])
  assert.throws(() => link(files({ 'main.js': `api.thread('none.js')` })), (e) => String(e).includes('not there'))
})

test('what cannot be loaded is said', () => {
  const says = (all, words) => assert.throws(() => link(files(all)), (e) => String(e).includes(words))
  says({ 'main.js': `import './a.js'` }, 'not there')
  says({ 'main.js': `import 'https://example.com/a.js'` }, 'not one of')
  says({ 'main.js': `import './a.js'`, 'a.js': `import './main.js'` }, 'load each other')
})
