// npm test: picking books by dragging a box around them (src/lib/library/dragBox.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { boxBetween, pickedBy, scrollStep, touches } from '../src/lib/library/dragBox.ts'

test('a box is the same whichever corner it was begun at', () => {
  const box = { left: 10, top: 20, right: 110, bottom: 220 }
  assert.deepEqual(boxBetween({ x: 10, y: 20 }, { x: 110, y: 220 }), box)
  assert.deepEqual(boxBetween({ x: 110, y: 220 }, { x: 10, y: 20 }), box)
  assert.deepEqual(boxBetween({ x: 110, y: 20 }, { x: 10, y: 220 }), box)
})

test('a book is in it if any part of it is', () => {
  const book = { left: 100, top: 100, right: 200, bottom: 250 }
  assert.equal(touches({ left: 0, top: 0, right: 101, bottom: 101 }, book), true)
  assert.equal(touches({ left: 140, top: 140, right: 150, bottom: 150 }, book), true)
  assert.equal(touches({ left: 0, top: 0, right: 500, bottom: 500 }, book), true)
  assert.equal(touches({ left: 0, top: 0, right: 100, bottom: 500 }, book), false)
  assert.equal(touches({ left: 0, top: 250, right: 500, bottom: 500 }, book), false)
})

test('a new box starts over', () => {
  assert.deepEqual(pickedBy('only', ['a', 'b'], ['c']), ['c'])
  assert.deepEqual(pickedBy('only', ['a', 'b'], []), [])
})

test('with Ctrl what was picked stays, and what is boxed again is let go', () => {
  assert.deepEqual(pickedBy('switch', ['a', 'b'], ['c', 'd']), ['a', 'b', 'c', 'd'])
  assert.deepEqual(pickedBy('switch', ['a', 'b'], ['b', 'c']), ['a', 'c'])
  assert.deepEqual(pickedBy('switch', ['a', 'b'], []), ['a', 'b'])
})

test('with Shift they are only added', () => {
  assert.deepEqual(pickedBy('add', ['a', 'b'], ['b', 'c']), ['a', 'b', 'c'])
})

test('the library scrolls when the pointer is at its edge or past it, faster further out', () => {
  assert.equal(scrollStep(400, 40, 800), 0)
  assert.ok(scrollStep(790, 40, 800) > 0)
  assert.ok(scrollStep(50, 40, 800) < 0)
  assert.ok(scrollStep(900, 40, 800) > scrollStep(790, 40, 800))
  assert.equal(scrollStep(5000, 40, 800), 28)
})
