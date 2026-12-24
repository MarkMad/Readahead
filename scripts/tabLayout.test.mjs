// npm test: how the books on screen share it (src/lib/tabs/tabLayout.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { LAYOUTS, USUAL, axisOf, boxes, countOf, even, lines, mendSizes, moveLine, shapeOf } from '../src/lib/tabs/tabLayout.ts'

const all = Object.entries(LAYOUTS).flatMap(([n, ids]) => ids.map((id) => [Number(n), id]))
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`)
/** The books fill the screen, and none is over another. */
function whole(list) {
  near(list.reduce((sum, b) => sum + b.width * b.height, 0), 1)
  for (const [i, a] of list.entries())
    for (const b of list.slice(i + 1)) {
      const over = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
      const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
      assert.ok(over < 1e-9 || down < 1e-9)
    }
}

test('every layout has as many places as books, and fills the screen', () => {
  for (const [n, id] of all) {
    assert.equal(countOf(id), n)
    assert.equal(boxes(id, even(id)).length, n)
    whole(boxes(id, even(id)))
  }
  for (const usual of Object.values(USUAL)) for (const [n, id] of Object.entries(usual)) assert.ok(LAYOUTS[n].includes(id))
})

test('the places are in the order they are read', () => {
  assert.deepEqual(boxes('x12', [[0.6, 0.4], [1], [0.25, 0.75]]).map((b) => [b.x, b.y]), [[0, 0], [0.6, 0], [0.6, 0.25]])
  assert.deepEqual(boxes('y22', even('y22')).map((b) => [b.x, b.y]), [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]])
})

test('a line between every two, and dragging it changes only those', () => {
  for (const [n, id] of all) {
    assert.equal(lines(id, even(id)).length, n - 1)
    for (const line of lines(id, even(id)))
      for (const to of [-1, 0.1, 0.37, 0.9, 2]) {
        const moved = moveLine(even(id), line, to)
        whole(boxes(id, moved))
        assert.deepEqual(mendSizes(id, moved), moved)
      }
  }
  const sizes = moveLine(even('x111'), { list: 0, i: 0 }, 0.2)
  near(sizes[0][0], 0.2)
  near(sizes[0][1], 2 / 3 - 0.2)
  near(sizes[0][2], 1 / 3)
  // In a grid each row has its own line.
  assert.deepEqual(moveLine(even('y22'), { list: 2, i: 0 }, 0.7)[1], [0.5, 0.5])
})

test('sizes that make no sense are even again', () => {
  for (const bad of [null, 3, [], [[1]], [[0.5, 0.5], [1]], [[0.9, 0.9], [1], [1]], [[0.01, 0.99], [1], [1]], [['a', 'b'], [1], [1]]])
    assert.deepEqual(mendSizes('x11', bad), even('x11'))
  assert.deepEqual(mendSizes('x11', [[0.3, 0.7], [1], [1]]), [[0.3, 0.7], [1], [1]])
})

test('the shape of the window, and which way the next book is', () => {
  assert.deepEqual([shapeOf(1300, 800), shapeOf(800, 1200), shapeOf(360, 800), shapeOf(800, 360)], ['wide', 'tall', 'narrow', 'wide'])
  assert.deepEqual([axisOf('x11', 0), axisOf('y111', 1), axisOf('x12', 0), axisOf('x12', 2), axisOf('y22', 3), axisOf('x1', 0)], ['x', 'y', 'x', 'y', 'x', 'x'])
})
