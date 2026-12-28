import assert from 'node:assert/strict'
import test from 'node:test'
import { stripPages } from '../src/lib/reader/pageStrip.ts'

const right = (s, big) => s.x + big * s.scale

test('the page at the finger is the biggest, and stands over it', () => {
  const pages = stripPages(50, 100, 340, 170, 80)
  const here = pages.find((p) => p.page === 50)
  assert.equal(here.scale, 1)
  assert.equal(here.x + 40, 170)
  assert.ok(pages.every((p) => p === here || p.scale < 1))
})

test('the pages are in order, beside each other and inside the line', () => {
  for (const at of [0, 1, 7, 50, 98, 99]) {
    const pages = stripPages(at, 100, 340, (at / 99) * 340, 80)
    assert.equal(pages.find((p) => p.page === at).scale, 1)
    for (const [i, p] of pages.entries()) {
      assert.ok(p.x >= 0 && right(p, 80) <= 340, `page ${p.page} at ${at}`)
      if (i) {
        assert.equal(p.page, pages[i - 1].page + 1)
        assert.ok(Math.abs(p.x - right(pages[i - 1], 80) - 2) < 0.01)
      }
    }
  }
})

test('the first and the last page are there whole', () => {
  assert.deepEqual(stripPages(0, 100, 340, 0, 80)[0], { page: 0, x: 0, scale: 1 })
  assert.equal(right(stripPages(99, 100, 340, 340, 80).at(-1), 80), 340)
})

test('one page, or none', () => {
  assert.deepEqual(stripPages(0, 1, 340, 0, 80), [{ page: 0, x: 0, scale: 1 }])
  assert.deepEqual(stripPages(0, 0, 340, 0, 80), [])
})
