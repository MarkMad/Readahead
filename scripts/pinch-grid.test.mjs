// npm test: how large the covers get as the library is pinched (src/lib/library/pinchGrid.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

// Only its sums are tested: what it animates with needs the app.
registerHooks({
  resolve: (name, context, next) => (name === '../ui/motion' ? { url: 'data:text/javascript,export const animDuration = (ms) => ms', shortCircuit: true } : next(name, context)),
})
const { columnsOf, coverFor, stepFor, COVER_MIN, COVER_MAX } = await import('../src/lib/library/pinchGrid.ts')

test('every step is one column, there and back, on a screen of any width', () => {
  for (let room = 280; room <= 2000; room += 7) {
    let cover = 112
    let columns = columnsOf(room, 16, cover)
    for (const by of [1, -1]) {
      for (let next; (next = coverFor(room, 16, cover, by)) !== null; cover = next) {
        assert.equal(columnsOf(room, 16, next), columns + by, `${room}: ${cover} to ${next}`)
        assert.ok(next >= COVER_MIN && next <= COVER_MAX)
        columns += by
      }
    }
  }
})

test('a phone goes from two columns to four', () => {
  const seen = new Set()
  for (const by of [1, -1]) for (let cover = 112; cover !== null; cover = coverFor(353, 16, cover, by)) seen.add(columnsOf(353, 16, cover))
  assert.deepEqual([...seen].sort(), [2, 3, 4])
})

test('fingers go half way to the new size, and never too little to be meant', () => {
  assert.deepEqual([1.4, 1.42, 0.83, 0.81].map((r) => stepFor(r, 2)), [null, -1, null, 1])
  assert.deepEqual([1.09, 1.11, 0.92, 0.9].map((r) => stepFor(r, 20)), [null, -1, null, 1])
})
