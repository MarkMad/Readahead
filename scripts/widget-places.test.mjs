import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layOut, moveTo, pushIn, readingOrder, settle, settleBeside, settleNear } from '../src/lib/library/widgetPlaces.ts'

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

test('closed up, they go to the upper left corner and keep their lines', () => {
  const sizes = usual('a', 'b', 'c', 'd', 'e', 'f')
  const was = { a: [4, 0], b: [8, 0], c: [12, 0], d: [0, 1], e: [5, 2], f: [12, 2] }
  assert.deepEqual(settle(was, sizes), { a: [0, 0], b: [4, 0], c: [8, 0], d: [0, 1], e: [0, 2], f: [4, 1] })
  // Two lines stay two, though all would fit in one.
  assert.deepEqual(settle({ a: [0, 0], b: [6, 0], c: [3, 1], d: [9, 1] }, usual('a', 'b', 'c', 'd')), { a: [0, 0], b: [4, 0], c: [0, 1], d: [4, 1] })
})

test('closed up, one is dragged to another line or place', () => {
  const sizes = usual('a', 'b', 'c')
  const row = { a: [0, 0], b: [4, 0], c: [8, 0] }
  assert.deepEqual(settleNear('c', [8, 1], row, sizes, 16), { a: [0, 0], b: [4, 0], c: [0, 1] })
  assert.deepEqual(settleNear('a', [0, 1], row, sizes, 16), { a: [0, 1], b: [0, 0], c: [4, 0] })
  assert.deepEqual(settleNear('a', [3, 0], row, sizes, 16), { a: [4, 0], b: [0, 0], c: [8, 0] })
  assert.deepEqual(settleNear('a', [1, 0], row, sizes, 16), row)
  // With the keyboard.
  assert.deepEqual(settleBeside('a', [1, 0], row, sizes, 16), { a: [4, 0], b: [0, 0], c: [8, 0] })
  assert.deepEqual(settleBeside('c', [0, 1], row, sizes, 16), { a: [0, 0], b: [4, 0], c: [0, 1] })
  assert.equal(settleBeside('c', [1, 0], row, sizes, 16), null)
})

test('closed up, one goes in between two others, which move along', () => {
  // As the user's were: `next` alone on the second line, and just enough room for it on the first.
  const sizes = { quote: [3, 1], reading: [3, 1], streak: [3, 1], year: [5, 1], today: [4, 1], next: [2, 1] }
  const was = { quote: [0, 0], reading: [3, 0], streak: [6, 0], year: [9, 0], today: [14, 0], next: [0, 1] }
  const now = settleNear('next', [9, 0], was, sizes, 20)
  assert.deepEqual(now, { quote: [0, 0], reading: [3, 0], streak: [6, 0], next: [9, 0], year: [11, 0], today: [16, 0] })
  assert.deepEqual(settleNear('next', [0, 0], was, sizes, 20), { next: [0, 0], quote: [2, 0], reading: [5, 0], streak: [8, 0], year: [11, 0], today: [16, 0] })
  // And back down.
  assert.deepEqual(settleNear('next', [9, 1], now, sizes, 20), was)
  // With no room for all, the last one goes to the next line.
  assert.deepEqual(settleNear('next', [9, 0], was, sizes, 18), { quote: [0, 0], reading: [3, 0], streak: [6, 0], next: [9, 0], year: [11, 0], today: [0, 1] })
  // One that grows keeps the order too.
  assert.deepEqual(pushIn('reading', [3, 0], was, { ...sizes, reading: [4, 1] }, 20), { quote: [0, 0], reading: [3, 0], streak: [7, 0], year: [10, 0], today: [15, 0], next: [0, 1] })
})

test('closed up, none is ever on another, and none can go further', () => {
  const sizes = { a: [4, 2], b: [2, 1], c: [8, 2], d: [3, 3], e: [4, 1], f: [5, 1], g: [4, 1] }
  let spots = settle(layOut(Object.keys(sizes), sizes, 28, {}), sizes)
  let seed = 11
  const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let i = 0; i < 150; i++) {
    const key = Object.keys(sizes)[next(7)]
    sizes[key] = [2 + next(7), 1 + next(3)]
    spots = settle(moveTo(key, spots[key], spots, sizes, 28), sizes)
    spots = settleNear(key, [next(28), next(7)], spots, sizes, 28)
    sound(spots, sizes, 28)
    assert.deepEqual(settle(spots, sizes), spots)
  }
})
