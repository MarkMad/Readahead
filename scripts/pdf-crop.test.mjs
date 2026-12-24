// npm test: cropping a PDF's pages, from pictures of them (src/lib/formats/pdfCrop.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { areaFor, cleanHand, cropByHand, handOn, inkOf, inTwo, mirrored, trimFrom, WHOLE } from '../src/lib/formats/pdfCrop.ts'

const W = 600
const H = 800
/** A picture of a page, 600 by 800, drawn on with boxes [x, y, width, height, shade]. */
function picture(boxes, { paper = 255, noise = 0 } = {}) {
  const px = new Uint8ClampedArray(W * H * 4)
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < W * H; i++) px.fill(paper + (random() - 0.5) * noise, i * 4, i * 4 + 3)
  for (const [x, y, w, h, shade = 0] of boxes)
    for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) px.fill(shade, (r * W + c) * 4, (r * W + c) * 4 + 3)
  return px
}
/** Lines of words: black, with spaces between them. */
const text = (x, y, w, h) => {
  const boxes = []
  for (let line = y; line + 6 <= y + h; line += 12) for (let c = x; c + 20 <= x + w; c += 25) boxes.push([c, line, 20, 6])
  return boxes
}
const ink = (boxes, how) => inkOf(picture(boxes, how), W, H)
/** Each side within a square (4 px) of where it should be. */
function near(area, [x, y, right, bottom], slack = 5) {
  const is = [area.x * W, area.y * H, (area.x + area.width) * W, (area.y + area.height) * H]
  for (const [i, want] of [x, y, right, bottom].entries()) assert.ok(Math.abs(is[i] - want) <= slack, `${is.map(Math.round)} is not ${[x, y, right, bottom]}`)
}

test('the words of a page are found, on white, yellow and dark paper', () => {
  for (const how of [{}, { paper: 225, noise: 30 }]) near(ink(text(100, 90, 395, 600), how).box, [100, 90, 495, 688], 8)
  near(ink([[100, 100, 300, 300, 230]], { paper: 20 }).box, [100, 100, 400, 400])
  assert.equal(ink([]), null)
  assert.equal(ink([], { paper: 240, noise: 40 }), null)
})

test('a page number and a light grey header count', () => {
  near(ink([...text(100, 90, 395, 600), [298, 760, 5, 7]]).box, [100, 90, 495, 767])
  near(ink([...text(100, 90, 395, 600), [100, 40, 200, 6, 190]]).box, [100, 40, 495, 688])
})

test('dirt and the dark edges of a scan do not', () => {
  const words = text(100, 90, 395, 600)
  near(ink([...words, [20, 20, 2, 3], [570, 700, 3, 3]]).box, [100, 90, 495, 688])
  // A shadow down the left and along the top, together.
  near(ink([...words, [0, 0, 22, H, 60], [0, 0, W, 18, 60]]).box, [100, 90, 495, 688])
  // A streak a little way in from the edge.
  near(ink([...words, [30, 10, 2, 700]]).box, [100, 90, 495, 688])
})

test('the shadow at the spine of a scan is paper, a grey box and a pale sky are not', () => {
  const px = picture(text(100, 90, 395, 600), { paper: 230, noise: 20 })
  for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) px[i * 4 + c] *= 1 - 0.28 * ((i % W) / W) ** 3
  near(inkOf(px, W, H).box, [100, 90, 495, 688], 8)
  near(ink([...text(100, 90, 395, 300), [72, 480, 456, 240, 200]]).box, [72, 90, 528, 720], 8)
  const sky = picture([])
  for (let y = 0; y < 400; y++) for (let x = 0; x < W; x++) sky.set([190, 215, 250], (y * W + x) * 4)
  near(inkOf(sky, W, H).box, [0, 0, W, 400], 8)
})

test('a picture that fills the page is all of it', () => {
  near(ink([[0, 0, W, H / 2 + 50, 90], [0, H / 2 + 50, W, H / 2 - 50, 140]], {}).box, [0, 0, W, H])
  near(ink([[0, 0, W, 300, 90], ...text(100, 350, 395, 300)]).box, [0, 0, W, 650], 12)
})

/** Pages as measureTrim looks at them. */
const book = (draw, pages = [10, 11, 12, 13, 20, 21, 22, 23, 30, 31, 32, 33]) => pages.map((at) => ({ at, ink: ink(draw(at)) }))

test('a book is cut the same on every page, whatever one of them has', () => {
  const trim = trimFrom(book((at) => (at === 21 ? [[0, 200, W, 300, 90]] : text(100, 90, 395, at === 30 ? 100 : 600))))
  assert.deepEqual(trim.odd, trim.even)
  near(trim.odd, [93, 80, 502, 698], 8)
  assert.equal(trim.gutter, null)
})

test('mirrored margins: another place on odd and even pages, the same size', () => {
  const { odd, even } = trimFrom(book((at) => text(at % 2 ? 130 : 70, 90, 395, 600)))
  near(odd, [123, 80, 532, 698], 8)
  near(even, [63, 80, 472, 698], 8)
  assert.ok(Math.abs(odd.width - even.width) < 1e-9 && odd.y === even.y && odd.height === even.height)
})

test('nothing printed is cut off: a page with something further out gets room for it', () => {
  const usual = trimFrom(book(() => text(100, 90, 395, 600))).odd
  assert.equal(areaFor(usual, ink(text(100, 90, 395, 200))), usual)
  assert.equal(areaFor(usual, null), usual)
  const wide = areaFor(usual, ink([...text(100, 90, 395, 200), [40, 300, 520, 200, 80]]))
  assert.ok(wide.x * W <= 40 && (wide.x + wide.width) * W >= 560)
  assert.equal(areaFor(usual, ink([[0, 0, W, H / 2, 90], [0, H / 2, W, H / 2, 140]])), WHOLE)
})

test('empty pages tell nothing', () => {
  assert.equal(trimFrom(book(() => [])), null)
  assert.ok(trimFrom([{ at: 1, ink: ink(text(100, 90, 395, 600)) }]))
})

test('two columns: the empty strip between them', () => {
  const draw = (at) => [...text(60, 90, 235, 620), ...text(315, 90, 235, 620), [60, 40, 480, 6], ...(at === 12 ? [[80, 200, 440, 200, 90]] : [])]
  const trim = trimFrom(book(draw))
  assert.ok(trim.gutter, 'found')
  assert.ok(Math.abs(trim.gutter[0] * W - 280) < 8 && Math.abs(trim.gutter[1] * W - 315) < 8, trim.gutter.map((n) => n * W).join())
  const [left, right] = inTwo(trim.odd, trim.gutter)
  assert.ok((left.x + left.width) * W >= 280 && (left.x + left.width) * W < 315)
  assert.ok(right.x * W > 280 && right.x * W <= 315)
  assert.equal(trimFrom(book(() => text(60, 90, 480, 620))).gutter, null, 'one column')
})

test('an area without columns is halved', () => {
  const [left, right] = inTwo({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 }, null)
  assert.ok(Math.abs(left.width - 0.4) < 1e-9 && Math.abs(right.x - 0.5) < 1e-9 && Math.abs(right.width - 0.4) < 1e-9)
})

const HAND = { areas: [{ x: 0.1, y: 0.1, width: 0.35, height: 0.8 }, { x: 0.48, y: 0.1, width: 0.35, height: 0.8 }], mirror: true, whole: [1] }

test('by hand: the columns move together on facing pages, and stay in order', () => {
  assert.deepEqual(handOn(HAND, 1), [WHOLE])
  assert.equal(handOn(HAND, 3), HAND.areas)
  const even = handOn(HAND, 2)
  assert.ok(Math.abs(even[0].x - 0.17) < 1e-9 && Math.abs(even[1].x - 0.55) < 1e-9)
  for (const [i, a] of mirrored(even).entries()) assert.ok(Math.abs(a.x - HAND.areas[i].x) < 1e-9, 'twice undoes it')
  const crop = cropByHand(HAND)
  assert.deepEqual([crop.parts(0), crop.parts(1), crop.parts(2)], [1, 2, 2])
  assert.notEqual(crop.key, cropByHand({ ...HAND, whole: [] }).key)
})

test('what was kept is checked', () => {
  assert.deepEqual(cleanHand(HAND), HAND)
  assert.equal(cleanHand(undefined), undefined)
  assert.equal(cleanHand({ areas: [] }), undefined)
  assert.equal(cleanHand({ areas: [{ x: 0, y: 0, width: 5, height: 1 }] }), undefined)
})
