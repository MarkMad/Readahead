// npm test: the length put into a recording (src/lib/plugins/webm.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { withLength } from '../src/lib/plugins/webm.ts'

const HEAD = [0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01]
const SEGMENT = [0x18, 0x53, 0x80, 0x67]
const OPEN = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
/** The ticks are 1 ms. */
const SCALE = [0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]
const INFO = [0x15, 0x49, 0xa9, 0x66]
const SOUND = [0x1f, 0x43, 0xb6, 0x75, 0x82, 1, 2]
const file = (...parts) => Uint8Array.from(parts.flat())

test('a recording is told its length', () => {
  const made = withLength(file(HEAD, SEGMENT, OPEN, INFO, 0x80 | SCALE.length, SCALE, SOUND), 12.5)
  const length = [0x44, 0x89, 0x88, ...new Uint8Array(new Float64Array([12_500]).buffer).reverse()]
  assert.deepEqual([...made], [...file(HEAD, SEGMENT, OPEN, INFO, [1, 0, 0, 0, 0, 0, 0, SCALE.length + 11], SCALE, length, SOUND)])
  assert.equal(withLength(made, 99), made, 'one that has it keeps it')
})

test('what is not such a recording stays as it is', () => {
  const closed = file(HEAD, SEGMENT, 0x80 | 12, INFO, 0x80 | SCALE.length, SCALE)
  const mp4 = file([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])
  for (const bytes of [closed, mp4, new Uint8Array(), file(HEAD, SEGMENT, OPEN), file(HEAD, SEGMENT, OPEN, INFO)]) assert.equal(withLength(bytes, 3), bytes)
})
