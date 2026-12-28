// npm test: the words on a home screen widget (src/lib/library/cardPicture.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { linesFor } from '../src/lib/library/cardPicture.ts'

const wide = (s) => s.length

test('words go to the next line when they do not fit', () => {
  assert.deepEqual(linesFor('one two three', 7, 3, wide), ['one two', 'three'])
  assert.deepEqual(linesFor('one', 7, 3, wide), ['one'])
  assert.deepEqual(linesFor('  ', 7, 3, wide), [])
})

test('what is over ends in …, and no line is too wide', () => {
  assert.deepEqual(linesFor('one two three four', 7, 1, wide), ['one tw…'])
  assert.deepEqual(linesFor('one two three four', 9, 2, wide), ['one two', 'three fo…'])
  assert.deepEqual(linesFor('incomprehensibilities', 8, 2, wide), ['incompr…'])
  for (const most of [1, 2, 3]) for (const line of linesFor('a incomprehensibilities of it all', 8, most, wide)) assert.ok(line.length <= 8, line)
})
