// npm test: tabs and what is on screen (src/lib/tabs/tabList.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { NO_TABS, another, bookIn, close, copy, copyNumber, fill, fit, isGroup, join, mend, move, only, openGroup, openIn, pickBeside, show, showAlone, showBeside, split, step, tabOf, tabsOf } from '../src/lib/tabs/tabList.ts'

/** of('aBc|D', 'D'): two panes, a capital for the tab that shows in each, and the active one. */
const of = (panes, active) => ({
  panes: panes.split('|').map((p) => ({ open: [...p.toLowerCase()], shown: (p.match(/[A-Z]/)?.[0] ?? p[0]).toLowerCase() })),
  active: active.toLowerCase(),
})
const open = (...ids) => ids.reduce(show, NO_TABS)

test('a book gets one tab, beside the one that shows', () => {
  assert.deepEqual(open('a', 'b', 'c'), of('abC', 'c'))
  assert.deepEqual(show(of('abC', 'c'), 'a'), of('Abc', 'a'))
  assert.deepEqual(show(of('Abc', 'a'), 'd'), of('aDbc', 'd'))
})

test('each pane has its own tabs: a new one comes in the pane in use, an open one shows where it is', () => {
  assert.deepEqual(show(of('aB|C', 'c'), 'd'), of('aB|cD', 'd'))
  assert.deepEqual(show(of('aB|C', 'b'), 'd'), of('abD|C', 'd'))
  assert.deepEqual(show(of('aB|C', 'c'), 'a'), of('Ab|C', 'a'))
})

test('up to four side by side; a fifth shows in the pane in use', () => {
  let t = open('a')
  for (const id of 'bcd') t = showBeside(t, id)
  assert.deepEqual(t, of('A|B|C|D', 'd'))
  assert.deepEqual(showBeside(t, 'e'), of('A|B|C|dE', 'e'))
  assert.deepEqual(showBeside(t, 'a'), of('A|B|C|D', 'a'))
  assert.deepEqual(showBeside(NO_TABS, 'a'), of('A', 'a'))
  assert.deepEqual(showBeside(open('a'), 'a'), of('A', 'a'))
})

test('a tab goes beside with its book, on either side', () => {
  assert.deepEqual(split(of('abC', 'c'), 'c', 0), of('aB|C', 'c'))
  assert.deepEqual(split(of('abC', 'c'), 'a', 0, false), of('A|bC', 'a'))
  assert.deepEqual(split(of('A|bC', 'a'), 'b', 0), of('A|B|C', 'b'))
  assert.deepEqual(split(of('A|bC', 'a'), 'a', 1), of('bC|A', 'a'))
  const alone = of('A|bC', 'a')
  assert.equal(split(alone, 'a', 0), alone)
  const full = of('A|B|C|dE', 'a')
  assert.equal(split(full, 'd', 0), full)
  // The last of a pane may go: there are four again.
  assert.deepEqual(split(full, 'a', 2), of('B|C|A|dE', 'a'))
})

test('a tab goes to another place in its pane; what is on screen stays', () => {
  assert.deepEqual(move(of('abcD', 'd'), 'a', 0, 2), of('bcaD', 'd'))
  assert.deepEqual(move(of('aBcd', 'b'), 'd', 0, 0), of('daBc', 'b'))
  assert.deepEqual(move(of('aBc', 'b'), 'a', 0, 9), of('Bca', 'b'))
  assert.deepEqual(move(of('aBc', 'b'), 'a', 0, -1), of('aBc', 'b'))
  assert.deepEqual(move(of('aBc', 'b'), 'x', 0, 1), of('aBc', 'b'))
})

test('a tab goes to another pane and shows there; its last one takes the pane with it', () => {
  assert.deepEqual(move(of('aBc|dE', 'b'), 'b', 1, 1), of('aC|dBe', 'b'))
  assert.deepEqual(move(of('aBc|dE', 'e'), 'a', 1, 9), of('Bc|deA', 'a'))
  assert.deepEqual(move(of('A|bC', 'a'), 'a', 1, 0), of('Abc', 'a'))
  assert.deepEqual(move(of('A|bC', 'a'), 'a', 7, 0), of('A|bC', 'a'))
})

test('taking a pane away keeps its tabs', () => {
  assert.deepEqual(join(of('aB|Cd|E', 'c'), 1), of('aBcd|E', 'b'))
  assert.deepEqual(join(of('aB|Cd|E', 'b'), 0), of('abCd|E', 'c'))
  assert.deepEqual(join(of('aB|Cd|E', 'c'), 2), of('aB|Cde', 'c'))
  assert.deepEqual(join(of('aB', 'b'), 0), of('aB', 'b'))
  assert.deepEqual(showAlone(of('aB|Cd|E', 'e'), 'c'), of('abCde', 'c'))
})

test('as many panes as asked for, as far as there are tabs', () => {
  assert.deepEqual(fill(of('aBcd', 'b'), 2), of('aBd|C', 'b'))
  assert.deepEqual(fill(of('aBcd', 'b'), 4), of('B|C|D|A', 'b'))
  assert.deepEqual(fill(of('A|Bc', 'a'), 3), of('A|B|C', 'a'))
  assert.deepEqual(fill(of('A|B', 'a'), 4), of('A|B', 'a'))
  assert.deepEqual(fill(of('A|bC|D|E', 'c'), 2), of('A|bCde', 'c'))
  assert.equal(fill(of('A|bC|D|E', 'e'), 2).active, 'e')
  assert.deepEqual(fill(of('A|bC|D', 'd'), 1), of('abcD', 'd'))
  assert.deepEqual(fill(NO_TABS, 3), NO_TABS)
})

test('copies of a book: which book, which copy, and the next free one', () => {
  const t = { panes: [{ open: ['a', 'b', 'a~2'], shown: 'b' }, { open: ['a~3', 'c'], shown: 'a~3' }], active: 'b' }
  assert.deepEqual(['a', 'a~2', 'a~12'].map(bookIn), ['a', 'a', 'a'])
  assert.deepEqual(['a', 'a~2', 'a~12'].map(copyNumber), [1, 2, 12])
  assert.deepEqual(tabsOf(t, 'a'), ['a', 'a~2', 'a~3'])
  assert.equal(another(t, 'a'), 'a~4')
  assert.equal(another(close(t, 'a~2'), 'a'), 'a~2')
  assert.equal(another(close(t, 'a'), 'a'), 'a')
  assert.equal(another(t, 'd'), 'd')
})

test('a book is gone to at the copy in use, or one on screen, or its first', () => {
  const t = { panes: [{ open: ['a', 'b', 'a~2'], shown: 'b' }, { open: ['a~3', 'c'], shown: 'a~3' }], active: 'b' }
  assert.equal(tabOf({ ...show(t, 'a~2') }, 'a'), 'a~2')
  assert.equal(tabOf(t, 'a'), 'a~3')
  assert.equal(tabOf(show(t, 'c'), 'a'), 'a')
  assert.equal(tabOf(t, 'd'), 'd')
})

test('a copy comes right after its tab, or beside it', () => {
  assert.deepEqual(copy(of('Abc|D', 'd'), 'b', 'b~2'), { panes: [{ open: ['a', 'b', 'b~2', 'c'], shown: 'b~2' }, { open: ['d'], shown: 'd' }], active: 'b~2' })
  assert.deepEqual(split(of('A', 'a'), 'a~2', 0), { panes: [{ open: ['a'], shown: 'a' }, { open: ['a~2'], shown: 'a~2' }], active: 'a~2' })
  assert.deepEqual(mend({ panes: [{ open: ['a', 'a~2', 'a~2'], shown: 'a~2' }], active: 'a~2' }), { panes: [{ open: ['a', 'a~2'], shown: 'a~2' }], active: 'a~2' })
})

test('picked with Alt, a tab comes beside the one in use, unless it is on screen already', () => {
  assert.deepEqual(pickBeside(of('Abc', 'a'), 'c'), of('Ab|C', 'c'))
  assert.deepEqual(pickBeside(of('Abc|D', 'a'), 'b'), of('Ac|B|D', 'b'))
  assert.deepEqual(pickBeside(of('Abc', 'a'), 'a'), of('Abc', 'a'))
  assert.deepEqual(pickBeside(of('Abc|dE', 'a'), 'e'), of('Abc|dE', 'e'))
  assert.deepEqual(pickBeside(of('A|B|C|Def', 'd'), 'f'), of('A|B|C|deF', 'f')) // no room for a fifth
})

test('only one is left of all that are open', () => {
  assert.deepEqual(only(of('aB|cD|E', 'd'), (id) => id === 'a'), of('A', 'a'))
  assert.deepEqual(only(of('aB|cD|E', 'd'), (id) => id === 'd'), of('D', 'd'))
})

test('closing a tab', () => {
  assert.deepEqual(close(of('aBc', 'b'), 'b'), of('aC', 'c'))
  assert.deepEqual(close(of('abC', 'c'), 'c'), of('aB', 'b'))
  assert.deepEqual(close(of('aBc', 'b'), 'a'), of('Bc', 'b'))
  assert.deepEqual(close(of('A|B|C', 'b'), 'b'), of('A|C', 'c'))
  assert.deepEqual(close(of('A|B|C', 'c'), 'c'), of('A|B', 'b'))
  assert.deepEqual(close(of('A|bC', 'a'), 'c'), of('A|B', 'a'))
  assert.deepEqual(close(open('a'), 'a'), NO_TABS)
  assert.deepEqual(close(open('a'), 'x'), open('a'))
  assert.deepEqual(only(of('Ad|bC', 'a'), (id) => id !== 'a' && id !== 'd'), of('bC', 'c'))
})

test('going round the tabs of a pane, or the panes', () => {
  assert.deepEqual(step(of('abC|D', 'c'), 1), of('Abc|D', 'a'))
  assert.deepEqual(step(of('Abc|D', 'a'), -1), of('abC|D', 'c'))
  assert.deepEqual(step(of('Abc|D', 'd'), 1), of('Abc|D', 'a'))
  assert.deepEqual(step(open('a'), 1), open('a'))
  assert.deepEqual(step(NO_TABS, 1), NO_TABS)
})

test('what was saved is made whole', () => {
  for (const bad of [null, 1, 'x', {}, { panes: 5 }, { panes: [null, 3, {}] }, { panes: [{ open: [] }] }]) assert.deepEqual(mend(bad), NO_TABS)
  assert.deepEqual(mend({ panes: [{ open: ['a', 'a', 3, 'b'], shown: 'x' }, { open: ['b', 'c'], shown: 'b' }], active: 'x' }), of('Ab|C', 'a'))
  assert.deepEqual(mend(of('aB|C', 'c')), of('aB|C', 'c'))
  assert.deepEqual(mend(of('A|B|C|D|eF', 'f')), of('A|B|C|Def', 'a'))
})

test('what was saved before each pane had its own tabs', () => {
  assert.deepEqual(mend({ open: ['a', 'b', 'c'], panes: ['b'], active: 'b' }), of('aBc', 'b'))
  assert.deepEqual(mend({ open: ['a', 'b', 'c', 'd'], panes: ['b', 'd'], active: 'd' }), of('aBc|D', 'd'))
  assert.deepEqual(mend({ open: ['a', 'b'], panes: [], active: 'b' }), of('Ab', 'a'))
})

test('the tabs there is room for: the one that shows always, in their order', () => {
  assert.deepEqual(fit([...'abcdef'], 'f', 3), { shown: [...'abf'], rest: [...'cde'] })
  assert.deepEqual(fit([...'ab'], 'b', 7), { shown: [...'ab'], rest: [] })
  assert.deepEqual(fit([...'ab'], 'b', 0), { shown: ['b'], rest: ['a'] })
  assert.deepEqual(fit([...'abc'], null, 2), { shown: [...'ab'], rest: ['c'] })
})

test('a group brings its books back as they were, without those that are gone', () => {
  const g = { id: '1', name: 'Law', panes: of('aB|cD', 'b').panes }
  assert.deepEqual(openGroup(g, () => true), of('aB|cD', 'b'))
  assert.deepEqual(openGroup(g, (id) => id !== 'b'), of('A|cD', 'a'))
  assert.deepEqual(openGroup(g, () => false), NO_TABS)
  assert.ok(isGroup(of('aB|cD', 'd'), g))
  assert.ok(!isGroup(of('aB|Cd', 'b'), g))
  assert.ok(!isGroup(of('aBcd', 'b'), g))
})

test('no tab is ever lost or doubled, whatever is done', () => {
  let seed = 7
  const any = (n) => (seed = (seed * 48271) % 2147483647) % n
  let t = of('abC|dE|F', 'c')
  for (let i = 0; i < 4000; i++) {
    const id = 'abcdef'[any(6)]
    t = [() => show(t, id), () => showBeside(t, id), () => split(t, id, any(4), !any(2)), () => move(t, id, any(4), any(5)), () => join(t, any(4)), () => fill(t, 1 + any(4)), () => step(t, any(2) ? 1 : -1), () => (any(9) ? t : showAlone(t, id))][any(8)]()
    assert.deepEqual([...openIn(t)].sort(), [...'abcdef'])
    assert.ok(t.panes.length >= 1 && t.panes.length <= 4 && t.panes.every((p) => p.open.includes(p.shown)) && t.panes.some((p) => p.shown === t.active))
  }
})
