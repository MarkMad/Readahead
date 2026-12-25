// npm test: what a DjVu file says about itself (src/lib/formats/djvuFile.ts, bzz.ts), and making its pages smaller (shrink.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { FINEST, readDjvu, readOutline, textItems } from '../src/lib/formats/djvuFile.ts'
import { areaFor, shrink } from '../src/lib/formats/shrink.ts'

const bytes = (...parts) => new Uint8Array(Buffer.concat(parts.map((p) => (typeof p === 'number' ? Buffer.from([p]) : Buffer.from(p)))))
const chunk = (id, ...parts) => {
  const data = bytes(...parts)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(data.length)
  return bytes(id, size, data, ...(data.length % 2 ? [0] : []))
}
const u16 = (n) => [n >> 8, n & 255]
const info = (width, height, dpi, turned = 1) => chunk('INFO', u16(width), u16(height), 24, 0, [dpi & 255, dpi >> 8], 22, turned)

// The lists of a book of six pages and a shared part, as DjVuLibre packed them (navm_fgbz.djvu, from its tests).
const LIST = Buffer.from('gQAHAAAA2AAABIIAAAoGAAAkEAAAW2AAAMaMAAGASv//k7+KHzS+9B1z3E6cAYsdFF+sN8lvyklOndL0JMGLQ8+hbEfxR+2udrIj/fitZMeiGPHTqUvBWC6gV/5D', 'base64')
const CONTENTS = Buffer.from('//9z/ku/1KmrpchCagOj5yBcCPdU6Fqzf5///sY9lzXRkM4njG4Qa9gS/pO1CpOh8RfjjuY8BDo7ihwL6SkycDgSRDYl2Oqa++J8Hn0/RSsoi7Fky/dH718=', 'base64')

function book(bundled = true) {
  const list = Buffer.from(LIST)
  if (!bundled) list[0] &= 0x7f
  const shared = chunk('FORM', 'DJVI')
  const pages = Array.from({ length: 6 }, (_, i) => chunk('FORM', 'DJVU', info(1000 + i, 2000, 300), ...(i ? [] : [chunk('ANTa', '(background #ffffff) (metadata (title "Links \\"and\\" Stamps") (author "A. N\\303\\251"))')])))
  const before = bytes('DJVM', chunk('DIRM', list), chunk('NAVM', CONTENTS))
  let at = 12 + before.length
  ;[shared, ...pages].forEach((part, i) => {
    list.writeUInt32BE(at, 3 + i * 4)
    at += part.length
  })
  return bytes('AT&T', chunk('FORM', 'DJVM', chunk('DIRM', list), chunk('NAVM', CONTENTS), shared, ...pages))
}

test('a book: its pages, contents and title', () => {
  const file = book()
  const read = readDjvu(file)
  assert.deepEqual(read.pages.map((p) => p.width), [1000, 1001, 1002, 1003, 1004, 1005])
  assert.deepEqual(read.pages[0], { width: 1000, height: 2000, dpi: 300 })
  const brief = (items) => items.map((i) => [i.title, i.dest?.[0], ...(i.items.length ? [brief(i.items)] : [])])
  assert.deepEqual(brief(read.outline), [['Links', 0], ['Ink, Rectangles, Ellipses, Lines', 1], ['Stamps', 2, [['Stamps - Faces', 3], ['Stamps - Pointers', 4]]], ['Last Page', 5]])
  assert.equal(read.title, 'Links "and" Stamps')
  // The pages say from now on that they are very fine, so that they can be drawn at any size.
  assert.equal(readDjvu(file).pages[0].dpi, FINEST)
})

test('a book in many files is refused, and a broken one does not hang', () => {
  assert.throws(() => readDjvu(book(false)), { message: 'djvu-pieces' })
  assert.throws(() => readDjvu(bytes('%PDF-1.7 and more of it')))
  for (const share of [0.02, 0.05, 0.1, 0.3, 0.6]) {
    const file = book()
    const part = file.slice(0, file.length * share)
    try {
      assert.ok(readDjvu(part).pages.length < 6)
    } catch (e) {
      assert.ok(e instanceof Error)
    }
  }
})

test('one page, lying on its side, that says nothing sensible about its dots', () => {
  const page = bytes('AT&T', chunk('FORM', 'DJVU', info(192, 256, 1, 6)))
  assert.deepEqual(readDjvu(page), { pages: [{ width: 256, height: 192, dpi: 300 }], outline: null, title: '', author: '' })
})

test('contents that lead by the name of a page, by a number, or nowhere', () => {
  const text = (s) => bytes(0, u16(Buffer.byteLength(s)), s)
  const list = bytes(u16(6), 1, text('All'), text(''), 0, text('In'), text('#5'), 0, text('One'), text('#p0003.djvu'), 0, text('Two'), text('#2'), 0, text('Out'), text('https://example.com/'), 0, text('Far'), text('#99'))
  assert.deepEqual(readOutline(list, new Map([['p0003.djvu', 2]]), 5).map((i) => i.dest?.[0] ?? null), [4, 2, 1, null, null])
})

test('words are put into lines, as high as the line, with a space up to the next', () => {
  const page = { width: 720, height: 1000, dpi: 72 }
  const items = textItems([
    { t: 'on', x: 10, y: 104, w: 20, h: 16 },
    { t: 'tall\x1f', x: 40, y: 100, w: 30, h: 20 },
    { t: 'next', x: 10, y: 130, w: 40, h: 20 },
    { t: '\x0b ', x: 60, y: 130, w: 4, h: 20 },
  ], page)
  assert.deepEqual(items.map((i) => [i.str, i.transform[4], i.width, i.height, i.hasEOL]), [['on ', 10, 30, 20, false], ['tall', 40, 30, 20, true], ['next', 10, 40, 20, true]])
  assert.equal(items[0].transform[5], items[1].transform[5])
  // Japanese has no spaces, and files that give each word the box of its line have them in one piece.
  assert.deepEqual(textItems([{ t: '日', x: 0, y: 0, w: 9, h: 9 }, { t: '本', x: 10, y: 0, w: 9, h: 9 }], page).map((i) => i.str), ['日', '本'])
  const line = { x: 0, y: 0, w: 90, h: 9 }
  assert.deepEqual(textItems([{ t: 'all', ...line }, { t: 'of it', ...line }], page).map((i) => i.str), ['all of it'])
})

test('a page made smaller: the middle of its dots, and any part of it the same as in the whole', () => {
  const [across, down] = [97, 61]
  const big = new Uint8ClampedArray(across * down * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7919) % 251))
  const cut = ({ x, y, width, height }) => {
    const out = new Uint8ClampedArray(width * height * 4)
    for (let r = 0; r < height; r++) out.set(big.subarray(((y + r) * across + x) * 4, ((y + r) * across + x + width) * 4), r * width * 4)
    return out
  }
  for (const scale of [0.9, 0.51, 0.5, 0.37, 0.2]) {
    const draw = (to) => {
      const area = areaFor(to, scale, across, down)
      return shrink(cut(area), area, scale, to)
    }
    const [width, height] = [Math.floor(across * scale), Math.floor(down * scale)]
    const whole = draw({ x: 0, y: 0, width, height })
    const mean = whole.filter((_, i) => i % 4 === 0).reduce((a, b) => a + b, 0) / (width * height)
    assert.ok(Math.abs(mean - 125) < 4, `${scale}: ${mean}`)
    const part = { x: 3, y: 5, width: 9, height: 6 }
    const alone = draw(part)
    for (let y = 0; y < part.height; y++)
      for (let x = 0; x < part.width * 4; x++) assert.ok(Math.abs(alone[y * part.width * 4 + x] - whole[(y + part.y) * width * 4 + part.x * 4 + x]) <= 1)
  }
  // Past the edge of the page is white.
  const to = { x: 40, y: 0, width: 20, height: 4 }
  const area = areaFor(to, 0.5, across, down)
  assert.deepEqual([...shrink(cut(area), area, 0.5, to).subarray(12 * 4, 12 * 4 + 4)], [255, 255, 255, 255])
})
