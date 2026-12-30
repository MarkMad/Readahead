// npm test: custom shelf ordering (src/lib/library/customOrder.ts).
import assert from 'node:assert/strict'
import test from 'node:test'
import { compareCustomOrder, reorderChanges, wouldReorder } from '../src/lib/library/customOrder.ts'

function apply(items, changes) {
  const map = new Map(changes.map((c) => [c.id, c.sortOrder]))
  return items
    .map((x) => (map.has(x.id) ? { ...x, sortOrder: map.get(x.id) } : x))
    .sort((a, b) => compareCustomOrder(a, b, (x, y) => x.id.localeCompare(y.id)))
}

test('first reorder on unordered items assigns clean positions and preserves visual order', () => {
  const items = ['a', 'b', 'c', 'd'].map((id) => ({ id, sortOrder: null }))
  const changes = reorderChanges(items, ['d'], 'b', 'before')
  assert.equal(changes.length, 4)
  const after = apply(items, changes)
  assert.deepEqual(after.map((x) => x.id), ['a', 'd', 'b', 'c'])
})

test('subsequent reorders between ordered neighbors only touch the moved items', () => {
  let items = [
    { id: 'a', sortOrder: 1000 },
    { id: 'b', sortOrder: 2000 },
    { id: 'c', sortOrder: 3000 },
    { id: 'd', sortOrder: 4000 },
  ]
  const changes = reorderChanges(items, ['d'], 'b', 'before')
  assert.deepEqual(changes, [{ id: 'd', sortOrder: 1500 }])
  items = apply(items, changes)
  assert.deepEqual(items.map((x) => x.id), ['a', 'd', 'b', 'c'])

  // Moving a pile of two books to the very start only touches those two.
  const pile = reorderChanges(items, ['b', 'c'], 'a', 'before')
  assert.deepEqual(pile.map((c) => c.id), ['b', 'c'])
  items = apply(items, pile)
  assert.deepEqual(items.map((x) => x.id), ['b', 'c', 'a', 'd'])
})

test('dragging a newly added (null) book between ordered books only updates that book', () => {
  const items = [
    { id: 'a', sortOrder: 1000 },
    { id: 'b', sortOrder: 2000 },
    { id: 'new', sortOrder: null },
  ]
  const changes = reorderChanges(items, ['new'], 'b', 'before')
  assert.deepEqual(changes, [{ id: 'new', sortOrder: 1500 }])
  assert.deepEqual(apply(items, changes).map((x) => x.id), ['a', 'new', 'b'])
})

test('dragging an ordered book after an unordered one keeps the chosen order', () => {
  const items = [
    { id: 'a', sortOrder: 1000 },
    { id: 'b', sortOrder: null },
    { id: 'c', sortOrder: null },
  ]
  const changes = reorderChanges(items, ['a'], 'b', 'after')
  assert.equal(changes.length, 3)
  assert.deepEqual(apply(items, changes).map((x) => x.id), ['b', 'a', 'c'])
})

test('no-op drops produce no changes and wouldReorder is false', () => {
  const items = [
    { id: 'a', sortOrder: 1000 },
    { id: 'b', sortOrder: 2000 },
    { id: 'c', sortOrder: 3000 },
  ]
  assert.equal(wouldReorder(items, ['a'], 'b', 'before'), false)
  assert.deepEqual(reorderChanges(items, ['a'], 'b', 'before'), [])
  assert.equal(wouldReorder(items, ['b'], 'a', 'after'), false)
  assert.deepEqual(reorderChanges(items, ['b'], 'a', 'after'), [])
  assert.equal(wouldReorder(items, ['a'], 'a', 'before'), false)
})

test('repeated insertions into the same gap rebalance cleanly when precision runs out', () => {
  let items = [
    { id: 'a', sortOrder: 1000 },
    { id: 'b', sortOrder: 1000 + 1e-7 },
    { id: 'c', sortOrder: 2000 },
  ]
  const changes = reorderChanges(items, ['c'], 'b', 'before')
  assert.equal(changes.length, 3, 'rebalances the list when gap < MIN_GAP')
  items = apply(items, changes)
  assert.deepEqual(items.map((x) => x.id), ['a', 'c', 'b'])
  assert.ok(items[1].sortOrder - items[0].sortOrder >= 100)
})
