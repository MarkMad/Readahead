// Runs the network that reads a line of text. It does what Tesseract does (src/lstm in tesseract-ocr/tesseract, under the
// Apache License 2.0), in JavaScript written for it: a plugin has no WebAssembly.
//
// What goes from one layer to the next is a picture whose pixels have many values, all whole numbers from -127 to 127
// that stand for -1 to 1: { width, height, depth, data }, row by row.

const ONE = 127
/** Two rows of weights are kept in each number, this far apart, so that one multiplication does two. The sums stay exact:
 *  none goes over 127 · 127 · 512, which is a quarter of this, and both together are under 2^53. */
const APART = 2 ** 26

/** Tables of weights, made ready to be multiplied: eight rows at a time, with what belongs together side by side. The
 *  rows of `tables` are taken in turn: the first of each, the second of each and so on. */
function pack(tables) {
  const { rows, columns } = tables[0]
  const count = rows * tables.length
  const inputs = columns - 1
  const groups = Math.ceil(count / 8)
  const packed = new Float64Array(groups * inputs * 4)
  const bias = new Float64Array(groups * 8)
  const scale = new Float64Array(groups * 8)
  for (let i = 0; i < count; i++) {
    const { weights, scales } = tables[i % tables.length]
    const row = Math.floor(i / tables.length)
    const group = i >> 3
    const pair = (i & 7) >> 1
    const by = i & 1 ? APART : 1
    for (let j = 0; j < inputs; j++) packed[(group * inputs + j) * 4 + pair] += weights[row * columns + j] * by
    bias[i] = weights[row * columns + inputs] * ONE
    scale[i] = scales[row]
  }
  return { count, inputs, groups, packed, bias, scale, sums: new Float64Array(groups * 8) }
}

/** The weights times what is in `from`, into `table.sums`. This is where nearly all the time goes. */
function multiply({ inputs, groups, packed, bias, scale, sums }, from) {
  let k = 0
  for (let group = 0; group < groups; group++) {
    let a = 0
    let b = 0
    let c = 0
    let d = 0
    for (let j = 0; j < inputs; j++) {
      const x = from[j]
      a += packed[k] * x
      b += packed[k + 1] * x
      c += packed[k + 2] * x
      d += packed[k + 3] * x
      k += 4
    }
    const i = group * 8
    const a1 = Math.floor(a / APART + 0.5)
    const b1 = Math.floor(b / APART + 0.5)
    const c1 = Math.floor(c / APART + 0.5)
    const d1 = Math.floor(d / APART + 0.5)
    sums[i] = (a - a1 * APART + bias[i]) * scale[i]
    sums[i + 1] = (a1 + bias[i + 1]) * scale[i + 1]
    sums[i + 2] = (b - b1 * APART + bias[i + 2]) * scale[i + 2]
    sums[i + 3] = (b1 + bias[i + 3]) * scale[i + 3]
    sums[i + 4] = (c - c1 * APART + bias[i + 4]) * scale[i + 4]
    sums[i + 5] = (c1 + bias[i + 5]) * scale[i + 5]
    sums[i + 6] = (d - d1 * APART + bias[i + 6]) * scale[i + 6]
    sums[i + 7] = (d1 + bias[i + 7]) * scale[i + 7]
  }
}

// ---- Curves, from tables, as in Tesseract

const STEPS = 256
const SIZE = 4096
const curve = (f) => Float64Array.from({ length: SIZE + 1 }, (_, i) => f(i / STEPS))
const TANH = curve(Math.tanh)
const LOGISTIC = curve((x) => 1 / (1 + Math.exp(-x)))

function tanh(x) {
  const at = (x < 0 ? -x : x) * STEPS
  if (at >= SIZE - 1) return x < 0 ? -1 : 1
  const i = at | 0
  const y = TANH[i] + (TANH[i + 1] - TANH[i]) * (at - i)
  return x < 0 ? -y : y
}
function logistic(x) {
  const at = (x < 0 ? -x : x) * STEPS
  if (at >= SIZE - 1) return x < 0 ? 0 : 1
  const i = at | 0
  const y = LOGISTIC[i] + (LOGISTIC[i + 1] - LOGISTIC[i]) * (at - i)
  return x < 0 ? 1 - y : y
}
const CURVES = { Tanh: tanh, Logistic: logistic, Relu: (x) => Math.max(0, x), Linear: (x) => x }

/** From -1…1 to a whole number, halves away from zero. */
const whole = (x) => {
  const y = x * ONE
  return y >= ONE ? ONE : y <= -ONE ? -ONE : (y < 0 ? y - 0.5 : y + 0.5) | 0
}

// ---- The layers: each is made once from what model.js read, and gives a function from picture to picture

/** Outside the picture the network was taught to see noise. The same noise every time, so that a page reads the same. */
function noise() {
  let seed = 1
  return () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    return ((seed >> 12) % (2 * ONE + 1)) - ONE
  }
}

/** Every pixel with those around it: column by column, each from top to bottom. */
function convolve({ halfX, halfY, outputs }) {
  return ({ width, height, depth, data }) => {
    const out = new Int8Array(width * height * outputs)
    const outside = noise()
    let k = 0
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        for (let dx = -halfX; dx <= halfX; dx++)
          for (let dy = -halfY; dy <= halfY; dy++) {
            const [px, py] = [x + dx, y + dy]
            const inside = px >= 0 && px < width && py >= 0 && py < height
            const from = (py * width + px) * depth
            for (let d = 0; d < depth; d++) out[k++] = inside ? data[from + d] : outside()
          }
    return { width, height, depth: outputs, data: out }
  }
}

function maxpool({ scaleX, scaleY }) {
  return ({ width, height, depth, data }) => {
    const w = Math.floor(width / scaleX)
    const h = Math.floor(height / scaleY)
    const out = new Int8Array(w * h * depth).fill(-128)
    for (let y = 0; y < h * scaleY; y++)
      for (let x = 0; x < w * scaleX; x++) {
        const from = (y * width + x) * depth
        const to = (Math.floor(y / scaleY) * w + Math.floor(x / scaleX)) * depth
        for (let d = 0; d < depth; d++) if (data[from + d] > out[to + d]) out[to + d] = data[from + d]
      }
    return { width: w, height: h, depth, data: out }
  }
}

function connected({ type, weights, outputs }) {
  const table = pack([weights])
  const { sums } = table
  const f = CURVES[type]
  return ({ width, height, depth, data }) => {
    const count = width * height
    const from = new Float64Array(depth)
    // The last layer: how likely each answer is, which is not made whole.
    const out = type === 'Softmax' ? new Float32Array(count * outputs) : new Int8Array(count * outputs)
    for (let t = 0; t < count; t++) {
      for (let d = 0; d < depth; d++) from[d] = data[t * depth + d]
      multiply(table, from)
      if (f) for (let i = 0; i < outputs; i++) out[t * outputs + i] = whole(f(sums[i]))
      else {
        let most = -Infinity
        for (let i = 0; i < outputs; i++) if (sums[i] > most) most = sums[i]
        let all = 0
        for (let i = 0; i < outputs; i++) all += sums[i] = Math.exp(sums[i] - most)
        for (let i = 0; i < outputs; i++) out[t * outputs + i] = sums[i] / all
      }
    }
    return { width, height, depth: outputs, data: out }
  }
}

/** Goes along each row and remembers. `last`: only what it knows at the end of the row is wanted. */
function lstm({ inputs, outputs, gates, type }) {
  const last = type === 'SummLSTM'
  const table = pack(gates)
  const { sums } = table
  return ({ width, height, data }) => {
    const out = new Int8Array((last ? 1 : width) * height * outputs)
    const from = new Float64Array(inputs + outputs)
    const state = new Float64Array(outputs)
    let k = 0
    for (let y = 0; y < height; y++) {
      state.fill(0)
      from.fill(0)
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * inputs
        for (let d = 0; d < inputs; d++) from[d] = data[at + d]
        multiply(table, from)
        for (let i = 0, g = 0; i < outputs; i++, g += 4) {
          const s = state[i] * logistic(sums[g + 2]) + tanh(sums[g]) * logistic(sums[g + 1])
          state[i] = s > 100 ? 100 : s < -100 ? -100 : s
          from[inputs + i] = whole(tanh(state[i]) * logistic(sums[g + 3]))
        }
        if (!last || x === width - 1) for (let i = 0; i < outputs; i++) out[k++] = from[inputs + i]
      }
    }
    return { width: last ? 1 : width, height, depth: outputs, data: out }
  }
}

/** The picture with its pixels in other places: `where` says which is at (x, y) of the new one. */
function moved({ data, depth }, width, height, where) {
  const out = new Int8Array(width * height * depth)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = where(x, y) * depth
      const to = (y * width + x) * depth
      for (let d = 0; d < depth; d++) out[to + d] = data[from + d]
    }
  return { width, height, depth, data: out }
}
const TURNS = {
  RTLReversed: (p) => moved(p, p.width, p.height, (x, y) => y * p.width + (p.width - 1 - x)),
  TTBReversed: (p) => moved(p, p.width, p.height, (x, y) => (p.height - 1 - y) * p.width + x),
  XYTranspose: (p) => moved(p, p.height, p.width, (x, y) => x * p.width + y),
}

function made(layer) {
  const inside = layer.inside?.map(made)
  const series = (picture) => inside.reduce((p, run) => run(p), picture)
  switch (layer.type) {
    case 'Input':
      return (picture) => picture
    case 'Series':
      return series
    case 'Parallel':
      return (picture) => {
        const all = inside.map((run) => run(picture))
        const depth = all.reduce((sum, p) => sum + p.depth, 0)
        const { width, height } = all[0]
        const data = new Int8Array(width * height * depth)
        for (let t = 0, k = 0; t < width * height; t++) for (const p of all) for (let d = 0; d < p.depth; d++) data[k++] = p.data[t * p.depth + d]
        return { width, height, depth, data }
      }
    case 'RTLReversed':
    case 'TTBReversed':
    case 'XYTranspose': {
      const turn = TURNS[layer.type]
      return (picture) => turn(series(turn(picture)))
    }
    case 'Convolve':
      return convolve(layer)
    case 'Maxpool':
      return maxpool(layer)
    case 'LSTM':
    case 'SummLSTM':
      return lstm(layer)
    default:
      return connected(layer)
  }
}

// ---- A line of text

/** The grey of ink and of paper along the middle of the line, as Tesseract takes them. */
function inkAndPaper({ width, height, data }) {
  const row = Math.floor(height / 2) * width
  const dark = []
  const light = []
  for (let x = 1; x + 1 < width; x++) {
    const [before, here, after] = [data[row + x - 1], data[row + x], data[row + x + 1]]
    if ((here < before && here <= after) || (here <= before && here < after)) dark.push(here)
    if ((here > before && here >= after) || (here >= before && here > after)) light.push(here)
  }
  const share = (list, part, otherwise) => (list.length ? list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] : otherwise)
  return [share(dark, 0.25, 0), share(light, 0.75, 255)]
}

/**
 * What reads lines with the model from model.js. A line is grey, 0 for black, and as high as `model.height`:
 * { width, height, data }. It gives back [{ text, from, to, sure }]: a character, the pixels it was seen at, and how sure
 * the network is of it, up to 1.
 */
export function readerOf(model) {
  const run = made(model.network)
  const limits = new Map()
  /** The codes of some characters, given as a text of them. */
  const codesOf = (among) => {
    if (!limits.has(among)) limits.set(among, [...model.byCode].filter(([key, text]) => !key.includes(',') && among.includes(text)).map(([key]) => Number(key)))
    return limits.get(among)
  }
  return (line, among) => {
    const only = among && codesOf(among)
    const [ink, paper] = inkAndPaper(line)
    const half = Math.max(1, (paper - ink) / 2)
    const input = new Int8Array(line.data.length)
    for (let i = 0; i < input.length; i++) input[i] = Math.max(-ONE, Math.min(ONE, Math.round((ONE + 1) * ((line.data[i] - ink) / half - 1))))
    const { width, depth, data } = run({ width: line.width, height: line.height, depth: 1, data: input })
    const step = width ? line.width / width : 1

    // The likeliest answer at each step; the same one again is still the same character.
    const codes = []
    let before = model.nothing
    for (let t = 0; t < width; t++) {
      let best = only ? model.nothing : 0
      if (only) {
        for (const i of only) if (data[t * depth + i] > data[t * depth + best]) best = i
      } else for (let i = 1; i < depth; i++) if (data[t * depth + i] > data[t * depth + best]) best = i
      const sure = data[t * depth + best]
      if (best !== model.nothing) {
        if (best === before) {
          const c = codes.at(-1)
          c.to = (t + 1) * step
          c.sure = Math.max(c.sure, sure)
        } else codes.push({ code: best, from: t * step, to: (t + 1) * step, sure })
      }
      before = best
    }
    // It has to be one of them, so it is the likeliest, however unlikely.
    if (only?.length && !codes.length && width) {
      let [best, sure] = [only[0], -1]
      for (let t = 0; t < width; t++) for (const i of only) if (data[t * depth + i] > sure) [best, sure] = [i, data[t * depth + i]]
      codes.push({ code: best, from: 0, to: width * step, sure })
    }

    const out = []
    for (let i = 0; i < codes.length; ) {
      let length = Math.min(model.longest, codes.length - i)
      let text
      for (; length > 0; length--) {
        text = model.byCode.get(codes.slice(i, i + length).map((c) => c.code).join())
        if (text !== undefined) break
      }
      if (length > 0) out.push({ text, from: codes[i].from, to: codes[i + length - 1].to, sure: Math.min(...codes.slice(i, i + length).map((c) => c.sure)) })
      i += Math.max(1, length)
    }
    return out
  }
}
