import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layOut, moveTo, pack, packNear, readingOrder } from '../src/lib/library/widgetPlaces.ts'

const usual = (...keys) => Object.fromEntries(keys.map((k) => [k, [4, 1]]))
/** No two in one place, and none past the edge. */
function sound(spots, sizes, columns) {
  const taken = new Set()
  for (const [k, [column, row]] of Object.entries(spots)) {
    assert.ok(column >= 0 && row >= 0 && column + sizes[k][0] <= columns, `${k} at ${column},${row}`)
    for (let x = 0; x < sizes[k][0]; x++) for (let y = 0; y < sizes[k][1]; y++) {
      const cell = `${column + x},${row + y}`
      assert.ok(!taken.has(cell), `${k} is on another at ${cell}`)
      taken.add(cell)
    }
  }
}

test('without places of their own they fill the rows', () => {
  const sizes = { a: [4, 2], b: [4, 1], c: [4, 1], d: [4, 1] }
  assert.deepEqual(layOut(['a', 'b', 'c', 'd'], sizes, 12, {}), { a: [0, 0], b: [4, 0], c: [8, 0], d: [4, 1] })
})

test('one can be put in a gap under a small one, and the others stay', () => {
  // As the user's were: the last one is in a row of its own, and there is room under `quote`.
  const sizes = { year: [4, 2], streak: [4, 1], reading: [4, 1], today: [10, 2], quote: [4, 1], next: [4, 1] }
  const was = { year: [0, 0], streak: [4, 0], reading: [8, 0], today: [12, 0], quote: [22, 0], next: [4, 1] }
  const now = moveTo('next', [22, 1], was, sizes, 28)
  assert.deepEqual(now, { ...was, next: [22, 1] })
  // A little off, it goes to the gap rather than pushing the others.
  assert.deepEqual(moveTo('next', [21, 1], was, sizes, 28).next, [22, 1])
  assert.deepEqual(layOut(Object.keys(was), sizes, 28, now), now)
})

test('two of one size change places', () => {
  const sizes = usual('a', 'b', 'c')
  assert.deepEqual(moveTo('a', [4, 0], { a: [0, 0], b: [4, 0], c: [8, 0] }, sizes, 12), { a: [4, 0], b: [0, 0], c: [8, 0] })
})

test('it can go under the rest, and an empty row closes', () => {
  const sizes = usual('a', 'b')
  const now = moveTo('a', [0, 9], { a: [0, 0], b: [0, 1] }, sizes, 4)
  assert.deepEqual(now.a, [0, 2])
  assert.deepEqual(layOut(['a', 'b'], sizes, 4, now), { b: [0, 0], a: [0, 1] })
  assert.deepEqual(readingOrder(now), ['b', 'a'])
})

test('places that no longer fit are given anew', () => {
  const sizes = { a: [8, 1], b: [4, 1] }
  const now = layOut(['a', 'b'], sizes, 8, { a: [4, 0], b: [0, 0] })
  sound(now, sizes, 8)
  assert.deepEqual(now, { b: [0, 0], a: [0, 1] })
})

test('wherever one goes, none is ever on another', () => {
  const sizes = { a: [4, 2], b: [2, 1], c: [8, 2], d: [3, 3], e: [4, 1], f: [5, 1] }
  let spots = layOut(Object.keys(sizes), sizes, 12, {})
  sound(spots, sizes, 12)
  let seed = 7
  const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let i = 0; i < 2000; i++) {
    const key = Object.keys(sizes)[next(6)]
    sizes[key] = [2 + next(7), 1 + next(3)]
    spots = moveTo(key, [next(16) - 2, next(9) - 1], spots, sizes, 12)
    sound(spots, sizes, 12)
    spots = layOut(Object.keys(sizes), sizes, 12, spots)
    sound(spots, sizes, 12)
  }
})

test('packed, the small ones go into the gaps', () => {
  const sizes = { today: [4, 2], reading: [4, 2], next: [2, 1], quote: [4, 1], year: [5, 1], streak: [3, 1] }
  assert.deepEqual(pack(Object.keys(sizes), sizes, 16), { today: [0, 0], reading: [4, 0], next: [8, 0], quote: [10, 0], year: [8, 1], streak: [13, 1] })
})

test('packed, one goes where it is dragged and the others keep their order', () => {
  const sizes = usual('a', 'b', 'c', 'd')
  assert.deepEqual(packNear('a', [8, 0], ['a', 'b', 'c', 'd'], sizes, 12), ['b', 'c', 'a', 'd'])
  assert.deepEqual(packNear('d', [0, 0], ['a', 'b', 'c', 'd'], sizes, 12), ['d', 'a', 'b', 'c'])
  // Not moved, or let go far below: nothing changes, or it is the last.
  const keys = ['a', 'b', 'c', 'd']
  assert.equal(packNear('b', [4, 0], keys, sizes, 12), keys)
  assert.deepEqual(packNear('a', [0, 9], keys, sizes, 12), ['b', 'c', 'd', 'a'])
})
