// npm test: whether a PDF's first page stands alone, from what is known of its pages (src/lib/formats/pdfCover.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { firstPageAlone, numbersOf, pagesToLookAt, standsAlone } from '../src/lib/formats/pdfCover.ts'

/** Pages as they are looked at. `number`: what is printed on a page, and how far across. */
const pages = (total, number, { first = {}, ...all } = {}) =>
  pagesToLookAt(total).map((at) => {
    const n = number?.(at)
    return { at, width: 400, height: 600, letters: 1500, numbers: n ? [{ value: n[0], x: n[1] }] : [], ...all, ...(at === 1 ? first : {}) }
  })
const alone = (total, looks, { layout = '', labels = null } = {}) => standsAlone(total, layout, labels, looks)
const middle = (offset) => (at) => at + offset > 0 && [at + offset, 0.5]
/** At the outer corners, as in a book. */
const corners = (offset) => (at) => at + offset > 0 && [at + offset, (at + offset) % 2 ? 0.9 : 0.1]
const COVER = { first: { letters: 40 } }

test('the numbers at the ends of a line', () => {
  const values = (line) => numbersOf(line).map((n) => n.value)
  assert.deepEqual(values('12'), [12, 12])
  assert.deepEqual(values('– 12 –'), [12, 12])
  assert.deepEqual(values('Page 12 of 30'), [12, 30])
  assert.deepEqual(values('12 THE WHALE'), [12])
  assert.deepEqual(values('Chapter 3. Cetology 135'), [135])
  assert.deepEqual(values('3.2 Results'), [])
  assert.deepEqual(values('12/05/2024'), [])
  assert.deepEqual(values('Nothing here'), [])
})

test('the first page and rows of neighbours are looked at', () => {
  assert.deepEqual(pagesToLookAt(5), [1, 2, 3, 4, 5])
  assert.deepEqual(pagesToLookAt(400), [1, 100, 101, 102, 103, 200, 201, 202, 203, 300, 301, 302, 303])
  for (let n = 1; n < 60; n++) assert.ok(pagesToLookAt(n).every((at) => at >= 1 && at <= n), `${n} pages`)
})

test('the layout the file asks for comes first', () => {
  const book = pages(200, corners(0), COVER)
  for (const layout of ['TwoPageLeft', 'TwoColumnLeft']) assert.equal(alone(200, book, { layout }), false)
  const paper = pages(12, middle(0))
  for (const layout of ['TwoPageRight', 'TwoColumnRight']) assert.equal(alone(12, paper, { layout }), true)
  for (const layout of ['SinglePage', 'OneColumn', '']) assert.equal(alone(12, paper, { layout }), false)
})

test('in a book the odd numbers are on the right', () => {
  assert.equal(alone(300, pages(300, corners(-16), COVER)), true, 'sixteen pages before page 1')
  assert.equal(alone(300, pages(300, corners(-17), COVER)), false, 'a cover put before a whole book')
  assert.equal(alone(300, pages(300, middle(-16), COVER)), true, 'numbers in the middle')
  assert.equal(alone(20, pages(20, corners(0))), true, 'an article set for facing pages')
  assert.equal(alone(12, pages(12, corners(1022))), true, 'an article cut out of a journal, from page 1023')
  assert.equal(alone(12, pages(12, corners(1023))), false, 'and from page 1024')
})

test('a paper that starts at once is read in pairs', () => {
  assert.equal(alone(12, pages(12, middle(0))), false)
  assert.equal(alone(12, pages(12, middle(0), COVER)), true, 'unless it has a title page')
})

test('numbers that are not of the page do not count', () => {
  assert.equal(alone(100, pages(100, () => [2024, 0.5])), false, 'a year')
  assert.equal(alone(100, pages(100, (at) => at % 3 && [at * 7, 0.5], COVER)), true, 'left to how the first page looks')
})

test('numbered anew in each chapter', () => {
  const from = (offsets) => (at) => [at + offsets[Math.min(2, Math.floor(at / 80))], 0.5]
  assert.equal(alone(300, pages(300, from([-20, -100, -200]), COVER)), true)
  assert.equal(alone(300, pages(300, from([-21, -101, -201]), COVER)), false)
})

test('without numbers, the look of the first page', () => {
  assert.equal(alone(50, pages(50, null)), false)
  assert.equal(alone(50, pages(50, null, COVER)), true, 'hardly any words')
  assert.equal(alone(50, pages(50, null, { first: { width: 430, height: 640 } })), true, 'another size')
  assert.equal(alone(6, pages(6, null).map((p) => (p.at % 3 ? p : { ...p, width: 300 }))), false, 'sizes of all kinds')
  assert.equal(alone(2, pages(2, null, COVER)), false, 'two pages are a pair')
  assert.equal(alone(180, pages(180, null, { letters: 0 })), true, 'a scanned book')
  assert.equal(alone(6, pages(6, null, { letters: 0 })), false, 'a few scanned sheets')
})

test('slides, and scans of two pages at once', () => {
  assert.equal(alone(60, pages(60, middle(0), { width: 800, letters: 200, first: { letters: 20 } })), false)
  assert.equal(alone(60, pages(60, null, { width: 800, letters: 0, first: { width: 400 } })), true, 'after a cover of one page')
})

test('the names a file gives its pages, when nothing is printed on them', () => {
  const labels = (before) => Array.from({ length: 200 }, (_, i) => (i < before ? `x${i}` : String(i - before + 1)))
  assert.equal(alone(200, pages(200, null, COVER), { labels: labels(12) }), true)
  assert.equal(alone(200, pages(200, null, COVER), { labels: labels(13) }), false)
  assert.equal(alone(200, pages(200, null), { labels: labels(0) }), false, '1, 2, 3 from the start says nothing')
})

test('read from a file', async () => {
  const file = (texts, layout = '') => ({
    numPages: texts.length,
    getPageLayout: async () => layout,
    getPageLabels: async () => { throw new Error('broken') },
    getPage: async (n) => ({
      getViewport: () => ({ width: 400, height: 600, convertToViewportPoint: (x, y) => [x, 600 - y] }),
      getTextContent: async () => ({ items: texts[n - 1].map(([str, x, y, width]) => ({ str, transform: [1, 0, 0, 1, x, y], width })) }),
    }),
  })
  const body = ['word '.repeat(300), 50, 300, 300]
  // The number is one piece of a line that has the title too, and a page has other numbers in its text.
  const book = Array.from({ length: 11 }, (_, i) => (i ? [body, ['7 whales', 50, 300, 40], i % 2 ? [`${i + 1}`, 40, 570, 8] : ['CETOLOGY', 150, 570, 60], i % 2 ? ['THE WHALE', 150, 570, 70] : [`${i + 1}`, 350, 571, 8]] : [['MOBY-DICK', 150, 400, 100]]))
  assert.equal(await firstPageAlone(file(book)), true)
  assert.equal(await firstPageAlone(file(book.slice(1))), false, 'the same without its first page')
  assert.equal(await firstPageAlone(file([[], [], []], 'TwoPageRight')), true)
  assert.equal(await firstPageAlone(file([[]])), false)
})
