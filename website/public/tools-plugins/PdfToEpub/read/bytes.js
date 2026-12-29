// Bytes as text and back, and what was packed (deflate) unpacked. Browsers can unpack too, but not all that the app runs in.

export function toText(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}
export const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** How many codes there are of each length, and which they are for, in order. */
function codesOf(lengths) {
  const counts = new Uint16Array(16)
  for (const l of lengths) counts[l]++
  counts[0] = 0
  const starts = new Uint16Array(17)
  for (let i = 1; i < 16; i++) starts[i + 1] = starts[i] + counts[i]
  const symbols = new Uint16Array(lengths.length)
  for (const [symbol, l] of lengths.entries()) if (l) symbols[starts[l]++] = symbol
  return { counts, symbols }
}

const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
/** The lengths and distances of RFC 1951, 3.2.5: where each code starts, and how many bits come after it. */
const series = (first, bits) => bits.map((b) => [first, b, (first += 2 ** b)])
const LENGTHS = [...series(3, [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5]), [258, 0]]
const DISTANCES = series(1, [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13])

/** Unpack `data`, which is `size` bytes long once it is. */
export function unpacked(data, size) {
  const out = new Uint8Array(size)
  let [at, bit, to] = [0, 0, 0]
  const bits = (n) => {
    let value = 0
    for (let i = 0; i < n; i++) {
      value |= ((data[at] >> bit) & 1) << i
      if (++bit === 8) [bit, at] = [0, at + 1]
    }
    return value
  }
  const next = ({ counts, symbols }) => {
    let [code, first, index] = [0, 0, 0]
    for (let l = 1; l < 16; l++) {
      code |= (data[at] >> bit) & 1
      if (++bit === 8) {
        bit = 0
        at++
      }
      const count = counts[l]
      if (code - count < first) return symbols[index + code - first]
      index += count
      first = (first + count) << 1
      code <<= 1
    }
    throw new Error('What was packed is damaged')
  }
  for (let last = false; !last; ) {
    last = !!bits(1)
    const kind = bits(2)
    if (kind === 0) {
      if (bit) [bit, at] = [0, at + 1]
      const length = data[at] | (data[at + 1] << 8)
      out.set(data.subarray(at + 4, at + 4 + length), to)
      at += 4 + length
      to += length
      continue
    }
    let letters
    let distances
    if (kind === 1) {
      letters = codesOf(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)))
      distances = codesOf(new Array(30).fill(5))
    } else {
      const [a, b, c] = [bits(5) + 257, bits(5) + 1, bits(4) + 4]
      const short = new Array(19).fill(0)
      for (let i = 0; i < c; i++) short[ORDER[i]] = bits(3)
      const codes = codesOf(short)
      const all = []
      while (all.length < a + b) {
        const s = next(codes)
        if (s < 16) all.push(s)
        else {
          const [value, times] = s === 16 ? [all.at(-1), 3 + bits(2)] : s === 17 ? [0, 3 + bits(3)] : [0, 11 + bits(7)]
          for (let i = 0; i < times; i++) all.push(value)
        }
      }
      letters = codesOf(all.slice(0, a))
      distances = codesOf(all.slice(a))
    }
    for (let s = next(letters); s !== 256; s = next(letters)) {
      if (s < 256) {
        out[to++] = s
        continue
      }
      const [least, more] = LENGTHS[s - 257]
      const length = least + bits(more)
      const [near, further] = DISTANCES[next(distances)]
      const back = near + bits(further)
      for (let i = 0; i < length; i++, to++) out[to] = out[to - back]
    }
  }
  if (to !== size) throw new Error('What was packed is damaged')
  return out
}

/** What a module such as ocr/trained/eng.js has: the parts one after the other, `sizes` being how long each is. */
export function partsIn({ sizes, packed }) {
  const lengths = sizes.map((s) => (Array.isArray(s) ? s[1] : s))
  const all = unpacked(toBytes(packed), lengths.reduce((a, b) => a + b, 0))
  let at = 0
  return lengths.map((l) => all.subarray(at, (at += l)))
}
