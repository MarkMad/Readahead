// npm test: tabs and what is on screen (src/lib/tabs/tabList.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { NO_TABS, close, fit, hide, isGroup, mend, move, only, openGroup, places, show, showAlone, showBeside, step, swap } from '../src/lib/tabs/tabList.ts'

const of = (open, panes, active) => ({ open: [...open], panes: [...panes], active })
const open = (...ids) => ids.reduce(show, NO_TABS)

test('a book gets one tab, beside the active one', () => {
  assert.deepEqual(open('a', 'b', 'c'), of('abc', 'c', 'c'))
  assert.deepEqual(show(open('a', 'b', 'c'), 'a'), of('abc', 'a', 'a'))
  assert.deepEqual(show(of('abc', 'a', 'a'), 'd'), of('adbc', 'd', 'd'))
})

test('up to four side by side; a fifth takes the active place', () => {
  let t = open('a')
  for (const id of 'bcd') t = showBeside(t, id)
  assert.deepEqual(t, of('abcd', 'abcd', 'd'))
  assert.deepEqual(showBeside(t, 'e'), of('abcde', 'abce', 'e'))
  assert.deepEqual(showBeside(t, 'a'), of('abcd', 'abcd', 'a'))
  assert.deepEqual(showBeside(NO_TABS, 'a'), of('a', 'a', 'a'))
})

test('a tab picked in split view goes where the active book is', () => {
  assert.deepEqual(show(of('abcd', 'ab', 'a'), 'c'), of('abcd', 'cb', 'c'))
  assert.deepEqual(show(of('abcd', 'ab', 'a'), 'b'), of('abcd', 'ab', 'b'))
})

test('a place can be given another book, or trade with another place', () => {
  assert.deepEqual(swap(of('abcd', 'ab', 'a'), 'b', 'd'), of('abcd', 'ad', 'd'))
  assert.deepEqual(swap(of('abcd', 'abc', 'a'), 'a', 'c'), of('abcd', 'cba', 'c'))
  assert.deepEqual(swap(of('ab', 'a', 'a'), 'b', 'a'), of('ab', 'a', 'a'))
})

test('taking a book off the screen keeps its tab; the last one stays', () => {
  assert.deepEqual(hide(of('abc', 'abc', 'b'), 'b'), of('abc', 'ac', 'c'))
  assert.deepEqual(hide(of('abc', 'abc', 'c'), 'c'), of('abc', 'ab', 'b'))
  assert.deepEqual(hide(of('abc', 'abc', 'a'), 'c'), of('abc', 'ab', 'a'))
  assert.deepEqual(hide(of('ab', 'a', 'a'), 'a'), of('ab', 'a', 'a'))
  assert.deepEqual(showAlone(of('abc', 'abc', 'a'), 'b'), of('abc', 'b', 'b'))
})

test('closing a tab', () => {
  assert.deepEqual(close(of('abc', 'b', 'b'), 'b'), of('ac', 'c', 'c'))
  assert.deepEqual(close(of('abc', 'c', 'c'), 'c'), of('ab', 'b', 'b'))
  assert.deepEqual(close(of('abc', 'b', 'b'), 'a'), of('bc', 'b', 'b'))
  assert.deepEqual(close(of('abc', 'ab', 'a'), 'a'), of('bc', 'b', 'b'))
  assert.deepEqual(close(open('a'), 'a'), NO_TABS)
  assert.deepEqual(close(open('a'), 'x'), open('a'))
  assert.deepEqual(only(of('abcd', 'ac', 'a'), (id) => id !== 'a' && id !== 'd'), of('bc', 'c', 'c'))
})

test('going round the tabs', () => {
  assert.deepEqual(step(of('abc', 'c', 'c'), 1), of('abc', 'a', 'a'))
  assert.deepEqual(step(of('abc', 'a', 'a'), -1), of('abc', 'c', 'c'))
  assert.deepEqual(step(open('a'), 1), open('a'))
})

test('a tab goes to another place in the order; what is on screen stays', () => {
  assert.deepEqual(move(of('abcd', 'bd', 'd'), 'a', 2), of('bcad', 'bd', 'd'))
  assert.deepEqual(move(of('abcd', 'b', 'b'), 'd', 0), of('dabc', 'b', 'b'))
  assert.deepEqual(move(of('abc', 'b', 'b'), 'a', 9), of('bca', 'b', 'b'))
  assert.deepEqual(move(of('abc', 'b', 'b'), 'a', -1), of('abc', 'b', 'b'))
  assert.deepEqual(move(of('abc', 'b', 'b'), 'x', 1), of('abc', 'b', 'b'))
})

test('what was saved is made whole', () => {
  for (const bad of [null, 1, 'x', {}, { open: 5 }, { open: [], panes: ['a'] }]) assert.deepEqual(mend(bad), NO_TABS)
  assert.deepEqual(mend({ open: ['a', 'a', 3, 'b'], panes: ['x', 'b'], active: 'x' }), of('ab', 'b', 'b'))
  assert.deepEqual(mend({ open: ['a', 'b'], panes: [], active: 'b' }), of('ab', 'a', 'a'))
  assert.deepEqual(mend(of('abcdef', 'abcdef', 'f')), of('abcdef', 'abcd', 'a'))
})

test('the tabs there is room for: the active one always, then those on screen, in their order', () => {
  assert.deepEqual(fit(of('abc', 'a', 'a'), 3), { shown: [...'abc'], rest: [] })
  assert.deepEqual(fit(of('abcdef', 'e', 'e'), 3), { shown: [...'abe'], rest: [...'cdf'] })
  assert.deepEqual(fit(of('abcdef', 'cf', 'f'), 3), { shown: [...'acf'], rest: [...'bde'] })
  assert.deepEqual(fit(of('abcdef', 'cf', 'f'), 1), { shown: ['f'], rest: [...'abcde'] })
  assert.deepEqual(fit(of('ab', 'b', 'b'), 0), { shown: ['b'], rest: ['a'] })
})

test('a group brings its books back as they were, without those that are gone', () => {
  const g = { id: '1', name: 'Law', books: [...'abcd'], panes: [...'bd'] }
  assert.deepEqual(openGroup(g, () => true), of('abcd', 'bd', 'b'))
  assert.deepEqual(openGroup(g, (id) => id !== 'b'), of('acd', 'd', 'd'))
  assert.deepEqual(openGroup(g, () => false), NO_TABS)
  assert.ok(isGroup(of('abcd', 'bd', 'd'), g))
  assert.ok(!isGroup(of('abcd', 'db', 'd'), g))
  assert.ok(!isGroup(of('abc', 'b', 'b'), g))
})

test('where the books go on screen', () => {
  assert.equal(places(1, false).length, 1)
  assert.deepEqual(places(2, false).map((p) => p.column), ['1', '2'])
  assert.deepEqual(places(3, false)[0], { row: '1 / span 2', column: '1' })
  assert.deepEqual(places(4, true).map((p) => p.row), ['1', '2', '3', '4'])
})
