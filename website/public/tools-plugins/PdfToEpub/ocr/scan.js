// Reads a scanned page: straightens it, finds the lines of text and the pictures, and has the network read each line.

import { breathe } from '../read/breathe.js'
import { around, heightOf, median, widthOf } from '../read/box.js'
import { evened, greyOf, inkOf, skewOf } from './ink.js'
import { linesOf } from './lines.js'
import { marksOf, takeLines } from './marks.js'

/** Pixels to a point: 300 to an inch is what the network was taught with. */
const SCALE = 300 / 72

/** A line of text as the network wants it: only its own ink, and as high as it was taught. */
function strip(line, grey, labels, own, height) {
  const { width: W, height: H, data } = grey
  const { base, small, high } = line
  const pad = Math.max(3, small * 0.2)
  // As high as its letters, and not as what runs into the lines above and below it.
  const top = Math.max(Math.min(line.y0, base - Math.max(high, small * 1.5)), base - Math.max(high * 1.4, small * 2.2)) - pad
  const bottom = Math.min(Math.max(line.y1, base + small * 0.45), base + small * 0.95) + pad
  const scale = height / (bottom - top)
  const [left, right] = [line.x0 - pad * 2, line.x1 + pad * 2]
  const width = Math.max(1, Math.round((right - left) * scale))

  // Its own ink first, at the size it is; what belongs to the lines above and below is left out.
  const [x0, y0] = [Math.floor(left), Math.floor(top)]
  const [w, h] = [Math.ceil(right) - x0 + 1, Math.ceil(bottom) - y0 + 1]
  const from = new Uint8Array(w * h).fill(250)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [px, py] = [x + x0, y + y0]
      if (px < 1 || py < 1 || px >= W - 1 || py >= H - 1) continue
      const i = py * W + px
      const label = labels[i]
      let mine = label ? own.has(label) : null
      if (mine === null) {
        // The grey edge of a letter goes with the letter.
        mine = data[i] > 235
        for (const j of [i - 1, i + 1, i - W, i + W]) if (labels[j]) mine = own.has(labels[j])
      }
      if (mine) from[y * w + x] = data[i]
    }

  // Then smaller or larger: each new pixel is the mean of those it covers.
  const out = new Uint8Array(width * height)
  const step = 1 / scale
  const reach = Math.max(1, step)
  const weights = (count, offset, size) =>
    Array.from({ length: count }, (_, i) => {
      const middle = (i + 0.5) * step + offset
      const [a, b] = [Math.max(0, Math.floor(middle - reach)), Math.min(size - 1, Math.floor(middle + reach))]
      const list = []
      let sum = 0
      for (let j = a; j <= b; j++) {
        const f = Math.max(0, 1 - Math.abs(j + 0.5 - middle) / reach)
        list.push(f)
        sum += f
      }
      return { a, list: list.map((f) => f / (sum || 1)) }
    })
  const across = weights(width, left - x0, w)
  const down = weights(height, top - y0, h)
  const rows = new Float32Array(width * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < width; x++) {
      const { a, list } = across[x]
      let v = 0
      for (let j = 0; j < list.length; j++) v += from[y * w + a + j] * list[j]
      rows[y * width + x] = v
    }
  for (let y = 0; y < height; y++) {
    const { a, list } = down[y]
    for (let x = 0; x < width; x++) {
      let v = 0
      for (let j = 0; j < list.length; j++) v += rows[(a + j) * width + x] * list[j]
      out[y * width + x] = v
    }
  }
  return { picture: { width, height, data: out }, left, scale }
}

/** The words in what the network saw: [{ text, x0, x1, sure }], in pixels of the page. */
function wordsOf(seen, left, scale) {
  const words = []
  let word = null
  for (const { text, from, to, sure } of seen) {
    if (text === ' ') {
      word = null
      continue
    }
    if (!word) words.push((word = { text: '', x0: left + from / scale, sure: 0, count: 0 }))
    word.text += text
    word.x1 = left + to / scale
    word.sure += sure
    word.count++
  }
  return words.map(({ text, x0, x1, sure, count }) => ({ text, x0, x1, sure: sure / count }))
}

const NONE = /^[^\p{L}\p{N}]*$/u
/** What a raised mark can be: the number of a footnote, or a sign. Free to choose, the network takes a small 1 for a quote. */
const FIGURES = '0123456789'
const SIGNS = '*†‡§'

/**
 * How a page is turned, in degrees, from a small picture of it.
 */
export const tiltOf = async (pdf, number, turn) => skewOf(greyOf(await pdf.draw(number, { scale: 110 / 72, turn })))

/**
 * Read a page. `read` is from network.js, made for `height`. `tilt`: how far it has to be turned to be straight. Gives
 * back { runs, pictures, rules, sure } as page.js does, in points of the straightened page; `sure` is how sure the
 * network was, up to 1. `progress` is told how much is done. `sample`: only so many lines, to see how it goes. `box`: only
 * that part of the page. Without `read` only the pictures and the lines are found, for a scan that has its words already.
 */
export async function readScan(pdf, number, { read, height, turn = 0, tilt = 0, sample = 0, box, progress = () => {}, stopped = () => false }) {
  const canvas = await pdf.draw(number, { scale: SCALE, box, turn, tilt })
  const part = box ?? { x0: 0, y0: 0, x1: (await pdf.view(number, turn)).width }
  const scale = canvas.width / (part.x1 - part.x0)
  const grey = evened(greyOf(canvas))
  await breathe()
  const ink = inkOf(grey)
  const straight = takeLines(ink, grey.width, grey.height, Math.round(0.32 * 72 * scale))
  await breathe()
  const { marks, labels } = marksOf(ink, grey.width, grey.height)
  marks.forEach((m, i) => (m.label = i + 1))
  await breathe()
  const found = linesOf(marks, grey, straight)
  await breathe()

  let lines = read ? found.lines : []
  if (sample) lines = [...lines].sort((a, b) => widthOf(b) - widthOf(a)).slice(0, sample)
  // How thick the strokes are, for the size of the letters: bold ones stand out from the rest of the page.
  for (const l of lines) {
    const real = l.marks.filter((m) => heightOf(m) > found.letter * 0.55)
    l.thick = median(real.map((m) => m.ink / m.runs)) / l.small
  }
  const usual = median(lines.flatMap((l) => Array(Math.ceil(widthOf(l) / 50)).fill(l.thick)))

  const pt = (v) => v / scale
  const [ptX, ptY] = [(v) => part.x0 + pt(v), (v) => part.y0 + pt(v)]
  const inPoints = (b) => ({ x0: ptX(b.x0), y0: ptY(b.y0), x1: ptX(b.x1), y1: ptY(b.y1) })
  const written = []
  let [all, count] = [0, 0]
  for (const [i, line] of lines.entries()) {
    if (stopped()) return null
    const raised = new Set(line.raised.flat())
    const letters = line.marks.filter((m) => !raised.has(m) && m !== line.bullet)
    const { x0, x1 } = letters.length ? around(letters) : line
    const { picture, left, scale: by } = strip({ ...line, x0, x1 }, grey, labels, new Set(letters.map((m) => m.label)), height)
    if (picture.width >= 8) {
      const words = wordsOf(read(picture), left, by)
      for (const marks of line.raised) {
        const box = around(marks)
        const high = heightOf(box)
        const small = strip({ ...box, base: box.y1, high, small: high * 0.68 }, grey, labels, new Set(marks.map((m) => m.label)), height)
        const [sign] = read(small.picture, SIGNS)
        const figures = read(small.picture, FIGURES)
        const text = sign?.sure > 0.8 && sign.sure > figures[0]?.sure ? sign.text : figures.map((c) => c.text).join('')
        const at = words.findLastIndex((w) => w.x0 < box.x0) + 1
        if (text) words.splice(at, 0, { text, x0: box.x0, x1: box.x1, sure: 1, raised: true })
      }
      if (line.bullet) words.unshift({ text: '•', x0: line.bullet.x0, x1: line.bullet.x1, sure: 1 })
      for (const w of words) {
        all += w.sure * w.text.length
        count += w.text.length
      }
      const text = words.map((w) => w.text).join(' ')
      const sure = words.reduce((sum, w) => sum + w.sure * w.text.length, 0) / Math.max(1, text.length)
      // Dirt reads as dashes and dots.
      // Few letters are easily seen in it, too, but not as many as there are marks, all as high as letters are.
      const isWord = /[\p{L}\p{N}]{2}/u.test(text) && letters.filter((m) => heightOf(m) > line.small * 0.8 && heightOf(m) < line.small * 2.2).length > 2
      if (words.length && !(NONE.test(text) && (text.length < 3 || sure < 0.8)) && sure > (text.length > 5 ? 0.5 : isWord ? 0.6 : 0.85)) {
        // A small letter is a little under half as high as the type is said to be.
        const size = pt(line.small) / 0.46
        written.push({ size, bold: line.thick > usual * 1.35, y: ptY(line.base), words: words.map((w) => ({ ...w, x0: ptX(w.x0), x1: ptX(w.x1) })) })
      }
    }
    progress((i + 1) / lines.length)
    await breathe()
  }
  return { runs: runsOf(written), pictures: found.pictures.map(inPoints), rules: straight.map(inPoints), sure: count ? all / count : 0 }
}

/** The words as page.js gives them, each a run of its own. */
function runsOf(lines) {
  // Measured heights differ a little from line to line. Lines of nearly the usual size are of the usual size.
  const usual = median(lines.flatMap((l) => Array(l.words.length).fill(l.size)))
  return lines.flatMap(({ size: measured, bold, y, words }) => {
    const size = Math.abs(measured / usual - 1) < 0.13 ? usual : measured
    return words
      .filter((w) => !/^[|_]+$/.test(w.text))
      .map((w) => ({
        // A thin 1, as in "Figure 1."
        text: w.text.replace(/^\|(?=[.:]$)/, '1'),
        x0: w.x0,
        x1: w.x1,
        y: w.raised ? y - size * 0.35 : y,
        size: w.raised ? size * 0.65 : size,
        font: '',
        bold,
        italic: false,
        mono: false,
        math: false,
        rtl: false,
        spaced: !w.raised,
        sure: w.sure,
      }))
  })
}
