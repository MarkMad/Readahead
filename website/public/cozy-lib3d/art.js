// Every picture that is drawn rather than loaded: wood, spines, name plates, title pages, and covers for books without one.
import { chance } from './plan.js'
import { clamp, mix } from './math.js'

export function canvasOf(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  // Kept in ordinary memory: from there it gets to the graphics card many times faster.
  canvas.getContext('2d', { willReadFrequently: true })
  return canvas
}

// ---- Colours, as [red, green, blue] from 0 to 255

const CLOTH = [[122, 34, 38], [31, 58, 82], [42, 77, 58], [94, 63, 38], [66, 44, 88], [168, 118, 46], [38, 82, 88], [140, 72, 42], [52, 56, 66], [110, 46, 72], [84, 96, 52], [188, 176, 148]]
export const clothOf = (book) => CLOTH[Math.floor(chance(book.author || book.title, 31) * CLOTH.length)]
const css = (c, alpha = 1) => `rgb(${c.map(Math.round).join(' ')} / ${alpha})`
const light = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t))
/** As light adds up, which is how the shaders count. */
export const linear = (c) => c.map((v) => (v / 255) ** 2.2)

/** The colour that a cover is remembered by: a common one, and rather a strong one than a grey. */
export function colourOf(picture) {
  const [w, h] = [24, 36]
  const pen = canvasOf(w, h).getContext('2d')
  pen.drawImage(picture, 0, 0, w, h)
  const { data } = pen.getImageData(0, 0, w, h)
  const kinds = new Map()
  for (let i = 0; i < data.length; i += 4) {
    const c = [data[i], data[i + 1], data[i + 2]]
    const strong = (Math.max(...c) - Math.min(...c)) / 255
    const key = c.map((v) => v >> 5).join()
    const kind = kinds.get(key) ?? { weight: 0, count: 0, sum: [0, 0, 0] }
    kind.weight += 0.3 + strong
    kind.count++
    kind.sum = kind.sum.map((v, n) => v + c[n])
    kinds.set(key, kind)
  }
  const best = [...kinds.values()].sort((a, b) => b.weight - a.weight)[0]
  return best.sum.map((v) => Math.round(v / best.count))
}

// ---- Wood

/** Light and dark along a plank, as numbers. It can be laid side by side without a seam. */
export function grainOf(width, height) {
  const noise = (x, y, across, along, salt) => {
    const [u, v] = [(x / width) * across, (y / height) * along]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const soft = (t) => t * t * (3 - 2 * t)
    const at = (a, b) => {
      let n = Math.imul(((a % across) + 1) * 374761393 + ((b % along) + 1) * 668265263 + salt * 974634777, 1274126177)
      n = Math.imul(n ^ (n >>> 13), 1103515245)
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296
    }
    const [s, t] = [soft(u - i), soft(v - j)]
    return mix(mix(at(i, j), at(i + 1, j), s), mix(at(i, j + 1), at(i + 1, j + 1), s), t)
  }
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const wave = noise(x, y, 4, 3, 1) * 1.6 + noise(x, y, 9, 5, 2) * 0.5
      const rings = 0.5 + 0.5 * Math.sin((5 * x * 2 * Math.PI) / width + wave * 5)
      const streaks = noise(x, y, 70, 4, 3) * 0.6 + noise(x, y, 128, 9, 4) * 0.4
      const pores = noise(x, y, 128, 26, 5) > 0.83 ? 0.16 : 0
      const v = clamp(0.2 + rings * 0.3 + streaks * 0.5 - pores, 0, 1) * 255
      data.set([v, v, v, 255], (y * width + x) * 4)
    }
  return { width, height, data }
}

// ---- Words in a picture

const SERIF = "Georgia, 'Noto Serif', 'Times New Roman', serif"
const SANS = "'Segoe UI', Roboto, 'Helvetica Neue', system-ui, sans-serif"
const faceOf = (book) => (chance(book.id, 41) < 0.62 ? SERIF : SANS)

/** The words in at most `lines` lines of `width`, and the size they fit in, from `large` down to `small`. */
function fitted(pen, words, width, lines, large, small, font) {
  for (let size = large; ; size *= 0.92) {
    const last = size * 0.92 < small
    pen.font = font(size)
    const out = []
    let line = ''
    for (const word of words.split(/\s+/)) {
      const longer = line ? `${line} ${word}` : word
      if (line && pen.measureText(longer).width > width) {
        out.push(line)
        line = word
      } else line = longer
    }
    out.push(line)
    if (out.length <= lines && out.every((l) => pen.measureText(l).width <= width)) return { size, lines: out }
    if (!last) continue
    // It does not fit at all: what does, and a sign that there is more.
    const kept = out.slice(0, lines)
    let end = kept[lines - 1] ?? kept.at(-1)
    if (out.length > lines) end += '…'
    while (end.length > 2 && pen.measureText(end).width > width) end = `${end.slice(0, -2).trimEnd()}…`
    kept[kept.length - 1] = end
    return { size, lines: kept.map((l) => (pen.measureText(l).width > width ? `${l.slice(0, Math.floor((l.length * width) / pen.measureText(l).width) - 1)}…` : l)) }
  }
}

/** A title without what follows it after a colon, when it is long. */
const short = (title) => (title.length > 34 ? title.split(/\s*[:;(–—]\s*/)[0] || title : title)

/**
 * A spine, lying on its side: its head is at the left, and the front cover is above it. Drawn in millimetres, then
 * stretched to the size of the picture.
 */
export function drawSpine(canvas, book, { t, h }, colour) {
  const pen = canvas.getContext('2d')
  const [long, wide] = [h * 1000, t * 1000]
  pen.setTransform(canvas.width / long, 0, 0, canvas.height / wide, 0, 0)
  pen.fillStyle = css(colour)
  pen.fillRect(0, 0, long, wide)
  const dark = light(colour) < 0.55
  const ink = dark ? [244, 234, 210] : [38, 30, 26]
  const gold = dark ? [214, 176, 96] : blend(colour, [40, 24, 16], 0.6)
  const kind = Math.floor(chance(book.id, 42) * 5)
  const bar = (x, w, c) => ((pen.fillStyle = css(c)), pen.fillRect(x, 0, w, wide))
  let [from, to] = [long * 0.07, long * 0.66]
  let titleInk = ink
  if (kind === 1) for (const x of [0.04, 0.052, 0.69, 0.702, 0.95]) bar(long * x, 0.9, gold)
  if (kind === 2) {
    const back = dark ? blend(colour, [0, 0, 0], 0.45) : blend(colour, [255, 255, 255], 0.5)
    bar(long * 0.1, long * 0.55, back)
    bar(long * 0.1, 0.8, gold)
    bar(long * 0.65 - 0.8, 0.8, gold)
    ;[from, to] = [long * 0.12, long * 0.63]
  }
  if (kind === 3) {
    const end = blend(colour, dark ? [255, 255, 255] : [0, 0, 0], 0.22)
    bar(0, long * 0.05, end)
    bar(long * 0.95, long * 0.05, end)
  }
  if (kind === 4) {
    for (const x of [0.05, 0.24, 0.68, 0.94]) {
      bar(long * x, 2.2, blend(colour, [0, 0, 0], 0.3))
      bar(long * x + 0.4, 0.7, blend(colour, [255, 255, 255], 0.35))
    }
    ;[from, to] = [long * 0.26, long * 0.67]
    titleInk = gold
  }
  const face = faceOf(book)
  pen.textBaseline = 'middle'
  pen.textAlign = 'center'
  const write = (words, x0, x1, large, weight, colour, lines) => {
    if (!words) return
    const text = fitted(pen, words, x1 - x0, lines, large, 5, (size) => `${weight} ${size}px ${face}`)
    pen.fillStyle = css(colour)
    text.lines.forEach((l, i) => pen.fillText(l, (x0 + x1) / 2, wide / 2 + (i - (text.lines.length - 1) / 2) * text.size * 1.1 + text.size * 0.04))
  }
  write(short(book.title), from, to, Math.min(wide * 0.52, 15), 600, titleInk, wide > 30 ? 2 : 1)
  const name = book.author.split(/\s*[,;&]\s*/)[0]
  write(name, long * 0.715, long * 0.935, Math.min(wide * 0.36, 9), 400, ink, 1)
}

/** A cover for a book that has none: cloth, a frame, the title and the author. */
export function drawCover(canvas, book, colour) {
  const pen = canvas.getContext('2d')
  const { width: w, height: h } = canvas
  pen.setTransform(1, 0, 0, 1, 0, 0)
  pen.fillStyle = css(colour)
  pen.fillRect(0, 0, w, h)
  const dark = light(colour) < 0.55
  const ink = dark ? [244, 234, 210] : [38, 30, 26]
  pen.strokeStyle = css(dark ? [214, 176, 96] : ink, 0.85)
  for (const [gap, line] of [[0.07, 0.009], [0.09, 0.003]]) {
    pen.lineWidth = w * line
    pen.strokeRect(w * gap, w * gap, w * (1 - 2 * gap), h - 2 * w * gap)
  }
  words(pen, book, w, h, css(ink), 0.36, 0.8)
}

/** The page that shows when the cover opens. */
export function drawTitlePage(canvas, book) {
  const pen = canvas.getContext('2d')
  const { width: w, height: h } = canvas
  pen.setTransform(1, 0, 0, 1, 0, 0)
  pen.fillStyle = '#f0e9d8'
  pen.fillRect(0, 0, w, h)
  words(pen, book, w, h, '#2b2622', 0.33, 0.9)
}

function words(pen, book, w, h, ink, middle, foot) {
  const face = faceOf(book)
  pen.fillStyle = ink
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  const title = fitted(pen, book.title, w * 0.7, 5, w * 0.115, w * 0.05, (size) => `600 ${size}px ${face}`)
  title.lines.forEach((l, i) => pen.fillText(l, w / 2, h * middle + (i - (title.lines.length - 1) / 2) * title.size * 1.22))
  const under = h * middle + title.lines.length * title.size * 0.61 + h * 0.05
  pen.fillRect(w * 0.42, under, w * 0.16, Math.max(1, h * 0.003))
  if (book.author) {
    const author = fitted(pen, book.author, w * 0.7, 2, w * 0.062, w * 0.035, (size) => `400 ${size}px ${face}`)
    author.lines.forEach((l, i) => pen.fillText(l, w / 2, Math.max(under + h * 0.06, h * (foot - 0.08)) + i * author.size * 1.2))
  }
}

/** A brass plate. Nothing is drawn around it. */
export function drawPlate(canvas, name) {
  const pen = canvas.getContext('2d')
  const { width: w, height: h } = canvas
  const brass = pen.createLinearGradient(0, 0, 0, h)
  for (const [at, colour] of [[0, '#f0d390'], [0.45, '#c79a4b'], [0.55, '#b98a3d'], [1, '#8d6526']]) brass.addColorStop(at, colour)
  pen.fillStyle = brass
  pen.beginPath()
  pen.roundRect(2, 2, w - 4, h - 4, 10)
  pen.fill()
  pen.strokeStyle = 'rgb(80 52 14 / 0.55)'
  pen.lineWidth = 2
  pen.beginPath()
  pen.roundRect(7, 7, w - 14, h - 14, 6)
  pen.stroke()
  pen.fillStyle = '#6b4a18'
  for (const x of [20, w - 20]) {
    pen.beginPath()
    pen.arc(x, h / 2, 4.5, 0, Math.PI * 2)
    pen.fill()
  }
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  const text = fitted(pen, name, w - 66, 1, 44, 24, (size) => `600 ${size}px ${SERIF}`)
  pen.fillStyle = 'rgb(255 240 200 / 0.6)'
  pen.fillText(text.lines[0], w / 2, h / 2 + 3)
  pen.fillStyle = '#3a2508'
  pen.fillText(text.lines[0], w / 2, h / 2 + 1.5)
}

// ---- Pictures on the walls, each on a square of 512

/** An evening by the water, in strokes of a brush. */
function painting(pen, S) {
  const c = (salt) => chance('painting', salt)
  const sky = pen.createLinearGradient(0, 0, 0, S * 0.6)
  for (const [at, colour] of [[0, '#27324f'], [0.45, '#7a5a6b'], [0.75, '#d08a5a'], [1, '#f1c27a']]) sky.addColorStop(at, colour)
  pen.fillStyle = sky
  pen.fillRect(0, 0, S, S)
  pen.fillStyle = '#fbe3a6'
  pen.beginPath()
  pen.ellipse(S * 0.63, S * 0.5, S * 0.035, S * 0.053, 0, 0, 7)
  pen.fill()
  const hills = (y, tall, colour, salt) => {
    pen.fillStyle = colour
    pen.beginPath()
    pen.moveTo(0, S)
    for (let x = 0; x <= S; x += 6) pen.lineTo(x, S * y - S * tall * (0.5 + 0.3 * Math.sin(x * 0.012 + salt) + 0.2 * Math.sin(x * 0.031 + salt * 2)))
    pen.lineTo(S, S)
    pen.fill()
  }
  hills(0.6, 0.2, '#5a4a63', 1)
  hills(0.61, 0.12, '#3b3a50', 4)
  const water = pen.createLinearGradient(0, S * 0.6, 0, S)
  for (const [at, colour] of [[0, '#c98a5e'], [0.4, '#5c5468'], [1, '#1f2a3d']]) water.addColorStop(at, colour)
  pen.fillStyle = water
  pen.fillRect(0, S * 0.6, S, S * 0.4)
  for (let i = 0; i < 1500; i++) {
    const [x, y] = [c(i) * S, S * (0.02 + c(i + 5000) * 0.96)]
    const under = y > S * 0.6
    const near = Math.abs(x - S * 0.63) < S * 0.05 + (y - S * 0.6) * 0.16
    pen.fillStyle = under ? (near && c(i + 9) > 0.35 ? 'rgb(250 205 130 / 0.4)' : 'rgb(20 26 44 / 0.16)') : c(i + 7) > 0.5 ? 'rgb(255 225 190 / 0.05)' : 'rgb(30 24 50 / 0.06)'
    pen.fillRect(x, y, 14 + c(i + 3) * 34, under ? 2.5 : 5)
  }
  // A boat, and firs on the near shore.
  pen.fillStyle = '#14141d'
  pen.beginPath()
  pen.moveTo(S * 0.3, S * 0.71)
  pen.quadraticCurveTo(S * 0.36, S * 0.77, S * 0.43, S * 0.71)
  pen.fill()
  pen.fillStyle = '#e6d2b0'
  pen.beginPath()
  pen.moveTo(S * 0.362, S * 0.46)
  pen.quadraticCurveTo(S * 0.43, S * 0.6, S * 0.415, S * 0.695)
  pen.lineTo(S * 0.362, S * 0.695)
  pen.fill()
  pen.fillStyle = '#0f1519'
  for (const [x, h] of [[0.03, 0.62], [0.1, 0.5], [0.16, 0.36], [0.95, 0.52], [0.89, 0.34]])
    for (let i = 0; i < 9; i++) {
      const [y, w] = [S * (1 - h * (1 - i / 9)), S * 0.012 * (i + 1) * (h + 0.35)]
      pen.beginPath()
      pen.moveTo(S * x, y - S * 0.03)
      pen.lineTo(S * x - w, y + S * h * 0.13)
      pen.lineTo(S * x + w, y + S * h * 0.13)
      pen.fill()
    }
}
function clockFace(pen, S) {
  const [m, r] = [S / 2, S / 2]
  pen.fillStyle = '#f3ead6'
  pen.fillRect(0, 0, S, S)
  pen.strokeStyle = pen.fillStyle = '#2b2119'
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.font = `600 ${S * 0.088}px ${SERIF}`
  const at = (part, far) => [m + Math.sin(part * 2 * Math.PI) * r * far, m - Math.cos(part * 2 * Math.PI) * r * far]
  for (let i = 0; i < 60; i++) {
    pen.lineWidth = i % 5 ? 2 : 6
    pen.beginPath()
    pen.moveTo(...at(i / 60, 0.93))
    pen.lineTo(...at(i / 60, i % 5 ? 0.89 : 0.86))
    pen.stroke()
  }
  ;['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => pen.fillText(n, ...at(i / 12, 0.72)))
  pen.beginPath()
  pen.arc(m, m, S * 0.022, 0, 7)
  pen.fill()
}
/** Old paper with a mount, for a drawing. */
function sheet(pen, S, name) {
  pen.fillStyle = '#e9dfc6'
  pen.fillRect(0, 0, S, S)
  pen.strokeStyle = '#8b7a58'
  pen.lineWidth = 2
  pen.strokeRect(S * 0.09, S * 0.07, S * 0.82, S * 0.86)
  pen.fillStyle = pen.strokeStyle = '#3a2d20'
  pen.textAlign = 'center'
  pen.font = `italic ${S * 0.05}px ${SERIF}`
  pen.fillText(name, S / 2, S * 0.87)
}
function moth(pen, S) {
  sheet(pen, S, 'Saturnia pavonia')
  for (const side of [-1, 1]) {
    pen.save()
    pen.translate(S / 2, S * 0.44)
    pen.scale(side, 1)
    const wing = (points, colour) => {
      pen.fillStyle = colour
      pen.beginPath()
      pen.moveTo(0, points[0])
      pen.bezierCurveTo(...points.slice(1, 7).map((v) => v * S))
      pen.bezierCurveTo(...points.slice(7).map((v) => v * S))
      pen.fill()
      pen.stroke()
    }
    pen.lineWidth = 2.5
    wing([0, 0.08, 0.1, 0.24, 0.2, 0.27, 0.08, 0.2, 0.0, 0.1, -0.02, 0, 0.0], '#b98d5b')
    wing([0, 0.1, -0.12, 0.27, -0.22, 0.35, -0.17, 0.33, -0.05, 0.14, 0.05, 0, 0.03], '#8c6a48')
    for (const [x, y, r] of [[0.2, -0.08, 0.036], [0.17, 0.07, 0.03]])
      for (const [part, colour] of [[1, '#e8d2a4'], [0.75, '#3a2d20'], [0.45, '#8e3b2c'], [0.18, '#f0e6cc']]) {
        pen.fillStyle = colour
        pen.beginPath()
        pen.arc(x * S, y * S, r * part * S, 0, 7)
        pen.fill()
      }
    pen.beginPath()
    pen.moveTo(2, -0.06 * S)
    pen.quadraticCurveTo(0.03 * S, -0.16 * S, 0.09 * S, -0.19 * S)
    pen.stroke()
    pen.restore()
  }
  pen.fillStyle = '#4a3726'
  pen.beginPath()
  pen.ellipse(S / 2, S * 0.45, S * 0.018, S * 0.075, 0, 0, 7)
  pen.fill()
}
function fern(pen, S) {
  sheet(pen, S, 'Dryopteris filix-mas')
  pen.lineCap = 'round'
  for (const [lean, tall] of [[-0.16, 0.56], [0.03, 0.68], [0.2, 0.52]])
    for (let i = 0; i <= 26; i++) {
      const t = i / 26
      const at = (u) => [S * (0.5 + lean * u * u * 1.5), S * (0.8 - tall * u)]
      const [x, y] = at(t)
      pen.strokeStyle = '#4a5a33'
      pen.lineWidth = 3
      pen.beginPath()
      pen.moveTo(...at(Math.max(0, t - 1 / 26)))
      pen.lineTo(x, y)
      pen.stroke()
      const long = S * 0.115 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) ** 0.8
      if (i > 4)
        for (const side of [-1, 1])
          for (let k = 1; k <= 7; k++) {
            const [u, v] = [x + side * long * (k / 7), y - long * 0.35 * (k / 7)]
            pen.fillStyle = k % 2 ? '#5d7040' : '#4f6236'
            pen.beginPath()
            pen.ellipse(u, v, S * 0.0085, S * 0.0145 * (1.15 - k / 9), side * 0.5, 0, 7)
            pen.fill()
          }
    }
}
/** The pictures of the room, in the order of PICTURE in room.js. */
export const drawnPictures = () =>
  [painting, clockFace, moth, fern].map((draw) => {
    const canvas = canvasOf(512, 512)
    draw(canvas.getContext('2d'), 512)
    return canvas
  })
