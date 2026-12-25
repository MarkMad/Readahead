// npm test: what a tap on the page does, by where it is (src/lib/reader/tapZones.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { MIDDLE, TAP_ACTIONS, TAP_PRESETS, USUAL_ZONES, cleanZones, presetOf, zoneAt } from '../src/lib/reader/tapZones.ts'

test('the usual zones: a quarter at each side turns the page, at any height', () => {
  for (const y of [0, 0.4, 1])
    assert.deepEqual([0, 0.24, 0.26, 0.74, 0.76, 1].map((x) => USUAL_ZONES[zoneAt(x, y)]), ['previous', 'previous', 'controls', 'controls', 'next', 'next'])
})

test('nine zones, mirrored in a book read from right to left', () => {
  const places = [0.1, 0.5, 0.9]
  assert.deepEqual(places.flatMap((y) => places.map((x) => zoneAt(x, y))), [0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual(places.flatMap((y) => places.map((x) => zoneAt(x, y, true))), [2, 1, 0, 5, 4, 3, 8, 7, 6])
})

test('every preset is whole, and is recognised', () => {
  for (const { id, zones } of TAP_PRESETS) {
    assert.deepEqual(cleanZones(zones), zones)
    assert.equal(presetOf(zones), id)
  }
  assert.equal(presetOf(USUAL_ZONES.with(0, 'search')), undefined)
})

test('zones that cannot be right are the usual ones, and the middle keeps the controls', () => {
  for (const bad of [undefined, null, 'sides', [], USUAL_ZONES.slice(1), USUAL_ZONES.with(3, 'explode')]) assert.deepEqual(cleanZones(bad), USUAL_ZONES)
  assert.deepEqual(cleanZones(Array(9).fill('next')), Array(9).fill('next').with(MIDDLE, 'controls'))
  assert.ok(TAP_ACTIONS.includes('controls'))
})
