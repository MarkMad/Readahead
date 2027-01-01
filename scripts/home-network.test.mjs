// npm test: asking for Android 17's permission before connecting to the home network (src/lib/platform/homeNetwork.ts).
// Which addresses are at home is tested in src-tauri/src/home_network.rs.

import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const fake = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true })
registerHooks({
  resolve(name, context, next) {
    if (name === '@tauri-apps/api/core') return fake('export const invoke = (...a) => globalThis.invoked(...a)')
    if (name === '../i18n') return fake('export const t = (key) => key')
    return next(name, context)
  },
})
const events = new EventTarget()
globalThis.addEventListener = events.addEventListener.bind(events)
const { HomeBlocked, mayReach, reaching } = await import('../src/lib/platform/homeNetwork.ts')

const HOME = 'http://192.168.1.5:8080/opds'
/** Android, where the reader answers `says` to its question. */
function android({ allowed = false, says = false } = {}) {
  const on = { asked: 0, allowed: () => allowed }
  on.ask = () => {
    on.asked++
    setTimeout(() => {
      allowed = says
      events.dispatchEvent(new CustomEvent('readahead-home-network', { detail: says }))
    })
  }
  globalThis.ReadaheadHomeNetwork = on
  globalThis.invoked = async (command, { url }) => (assert.equal(command, 'at_home'), url === HOME)
  return on
}
const timedOut = async () => {
  throw 'Could not reach the catalog: operation timed out'
}

test('nothing is asked anywhere but on Android, nor once it is allowed', async () => {
  delete globalThis.ReadaheadHomeNetwork
  globalThis.invoked = () => assert.fail('not looked up')
  assert.equal(await reaching(HOME, async () => 'feed'), 'feed')
  const on = android({ allowed: true })
  globalThis.invoked = () => assert.fail('not looked up')
  assert.equal(await reaching(HOME, async () => 'feed'), 'feed')
  assert.equal(on.asked, 0)
})

test('a catalog on the internet is not asked about, and keeps its own error', async () => {
  const on = android()
  assert.equal(await reaching('https://www.gutenberg.org/', async () => 'feed'), 'feed')
  await assert.rejects(reaching('https://www.gutenberg.org/', timedOut), (e) => /timed out/.test(e))
  assert.equal(on.asked, 0)
})

test('one at home is connected to only after the answer', async () => {
  const on = android({ says: true })
  assert.equal(await reaching(HOME, async () => on.allowed()), true)
  assert.equal(on.asked, 1)
})

test('two at once share one question', async () => {
  const on = android({ says: true })
  await Promise.all([reaching(HOME, async () => 1), reaching(HOME, async () => 2)])
  assert.equal(on.asked, 1)
})

test('refused, it is tried still: a VPN may lead there', async () => {
  android()
  assert.equal(await reaching(HOME, async () => 'feed'), 'feed')
  await assert.rejects(reaching(HOME, timedOut), HomeBlocked)
  await assert.rejects(reaching(HOME, async () => { throw 'catalog-needs-sign-in' }), (e) => e === 'catalog-needs-sign-in')
})

test('a sync by itself asks nothing', async () => {
  const on = android({ says: true })
  assert.equal(await mayReach(HOME, false), false)
  assert.equal(on.asked, 0)
})
