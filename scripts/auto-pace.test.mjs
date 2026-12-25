// npm test: how fast pages go by when they move by themselves (src/lib/reader/autoPace.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { AUTO_PACE, pageSeconds, scrollSpeed, stepPace } from '../src/lib/reader/autoPace.ts'

test('a page is up for as long as its words take', () => {
  assert.equal(pageSeconds(300, 200), 90)
  assert.equal(pageSeconds(300, 400), 45)
  // A title is not gone at once, and a picture without words is looked at.
  assert.equal(pageSeconds(2, 400), 2.5)
  assert.equal(pageSeconds(0, 120), 30)
})

test('text moves so that all of it goes by in its time, but never too fast to follow', () => {
  const [words, height, window] = [3000, 12000, 800]
  assert.equal((height / scrollSpeed(words, height, window, 250)) / 60, 12)
  assert.equal(scrollSpeed(2, 800, 800, 250), 160)
  assert.ok(scrollSpeed(1e6, 800, 800, 60) > 1)
})

test('steps up and down meet at the same paces, and stop at the ends', () => {
  const up = [AUTO_PACE.min]
  while (up.at(-1) < AUTO_PACE.max) up.push(stepPace(up.at(-1), 1))
  const down = [AUTO_PACE.max]
  while (down.at(-1) > AUTO_PACE.min) down.push(stepPace(down.at(-1), -1))
  assert.deepEqual(down.reverse(), up)
  assert.ok(up.includes(AUTO_PACE.usual) && up.length < 40)
  assert.equal(stepPace(AUTO_PACE.max, 1), AUTO_PACE.max)
  assert.equal(stepPace(AUTO_PACE.min, -1), AUTO_PACE.min)
  assert.equal(stepPace(233, 1), 240)
  assert.equal(stepPace(233, -1), 220)
})
