/**
 * BZZ, the compression DjVu files use for their lists: the directory of pages, the table of contents, the title. Bytes are
 * sorted by what follows them (Burrows-Wheeler), counted by how recently they were seen (move to front), and written with
 * the adaptive binary coder ZP. DjVu v3 specification: https://www.sndjvu.org/spec.html.
 *
 * Ported to TypeScript from djvu-bzz and djvu-zp, parts of djvu-rs (https://github.com/matyushkin/djvu-rs), the package
 * that draws the pages, which does not give access to them. Under the MIT License:
 *
 * Copyright (c) 2026 Lev Matyushkin
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// How the coder's 251 states work: how likely the less likely bit is, from where the state is left, and for which one.
const PROB = [
  32768, 32768, 32768, 27581, 27581, 23877, 23877, 20921, 20921, 18451, 18451, 16341, 16341, 14513, 14513, 12917, 12917, 11517, 11517, 10277, 10277,
  9131, 9131, 8071, 8071, 7099, 7099, 6213, 6213, 5411, 5411, 4691, 4691, 4047, 4047, 3477, 3477, 2973, 2973, 2531, 2531, 2145, 2145, 1809, 1809,
  1521, 1521, 1273, 1273, 1061, 1061, 881, 881, 729, 729, 601, 601, 493, 493, 403, 403, 329, 329, 267, 267, 213, 213, 165, 165, 123, 123, 87, 87, 59,
  59, 35, 35, 19, 19, 7, 7, 1, 1, 22165, 9454, 32768, 3376, 18458, 1153, 13689, 378, 9455, 123, 6520, 40, 4298, 13, 2909, 52, 1930, 160, 1295, 279,
  856, 490, 564, 324, 371, 564, 245, 851, 161, 1477, 282, 975, 426, 645, 646, 427, 979, 282, 1477, 186, 2221, 122, 3276, 491, 4866, 742, 7041, 1118,
  9455, 1680, 10341, 2526, 14727, 3528, 11417, 4298, 15199, 2909, 22165, 1930, 32768, 1295, 9454, 856, 3376, 564, 1153, 371, 378, 245, 123, 161, 40,
  282, 13, 426, 52, 646, 160, 979, 279, 1477, 490, 2221, 324, 3276, 564, 4866, 851, 7041, 1477, 9455, 975, 11124, 645, 8221, 427, 5909, 282, 4023,
  186, 2663, 491, 1767, 742, 1174, 1118, 781, 1680, 518, 2526, 341, 3528, 225, 11124, 148, 8221, 392, 5909, 594, 4023, 899, 2663, 1351, 1767, 2018,
  1174, 3008, 781, 4472, 518, 6618, 341, 9455, 225, 12814, 148, 17194, 392, 17533, 594, 24270, 899, 32768, 1351, 18458, 2018, 13689, 3008, 9455,
  4472, 6520, 6618, 10341, 9455, 14727, 12814, 11417, 17194, 15199, 17533, 22165, 24270, 32768, 32768, 22165, 18458, 18458,
]
const THRESHOLD = [
  0, 0, 0, 4261, 4261, 7976, 7976, 11219, 11219, 14051, 14051, 16524, 16524, 18685, 18685, 20573, 20573, 22224, 22224, 23665, 23665, 24923, 24923,
  26021, 26021, 26978, 26978, 27810, 27810, 28532, 28532, 29158, 29158, 29700, 29700, 30166, 30166, 30568, 30568, 30914, 30914, 31210, 31210, 31463,
  31463, 31678, 31678, 31861, 31861, 32015, 32015, 32145, 32145, 32254, 32254, 32346, 32346, 32422, 32422, 32486, 32486, 32538, 32538, 32581, 32581,
  32619, 32619, 32653, 32653, 32682, 32682, 32707, 32707, 32727, 32727, 32743, 32743, 32754, 32754, 32762, 32762, 32767, 32767,
]
const MPS_NEXT = [
  84, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39,
  40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76,
  77, 78, 79, 80, 81, 82, 81, 82, 9, 86, 5, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 82, 99, 76, 101, 70, 103, 66, 105, 106, 107, 66, 109, 60, 111,
  56, 69, 114, 65, 116, 61, 118, 57, 120, 53, 122, 49, 124, 43, 72, 39, 60, 33, 56, 29, 52, 23, 48, 23, 42, 137, 38, 21, 140, 15, 142, 9, 144, 141,
  146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 70, 157, 66, 81, 62, 75, 58, 69, 54, 65, 50, 167, 44, 65, 40, 59, 34, 55, 30, 175, 24, 177, 178,
  179, 180, 181, 182, 183, 184, 69, 186, 59, 188, 55, 190, 51, 192, 47, 194, 41, 196, 37, 198, 199, 72, 201, 62, 203, 58, 205, 54, 207, 50, 209, 46,
  211, 40, 213, 36, 215, 30, 217, 26, 219, 20, 71, 14, 61, 14, 57, 8, 53, 228, 49, 230, 45, 232, 39, 234, 35, 138, 29, 24, 25, 240, 19, 22, 13, 16,
  13, 10, 7, 244, 249, 10, 89, 230,
]
const LPS_NEXT = [
  145, 4, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73,
  74, 75, 76, 77, 78, 79, 80, 85, 226, 6, 176, 143, 138, 141, 112, 135, 104, 133, 100, 129, 98, 127, 72, 125, 102, 123, 60, 121, 110, 119, 108, 117,
  54, 115, 48, 113, 134, 59, 132, 55, 130, 51, 128, 47, 126, 41, 62, 37, 66, 31, 54, 25, 50, 131, 46, 17, 40, 15, 136, 7, 32, 139, 172, 9, 170, 85,
  168, 248, 166, 247, 164, 197, 162, 95, 160, 173, 158, 165, 156, 161, 60, 159, 56, 71, 52, 163, 48, 59, 42, 171, 38, 169, 32, 53, 26, 47, 174, 193,
  18, 191, 222, 189, 218, 187, 216, 185, 214, 61, 212, 53, 210, 49, 208, 45, 206, 39, 204, 195, 202, 31, 200, 243, 64, 239, 56, 237, 52, 235, 48,
  233, 44, 231, 38, 229, 34, 227, 28, 225, 22, 223, 16, 221, 220, 63, 8, 55, 224, 51, 2, 47, 87, 43, 246, 37, 244, 33, 238, 27, 236, 21, 16, 15, 8,
  241, 242, 7, 10, 245, 2, 1, 83, 250, 2, 143, 246,
]

/** The most one block may hold: the format's own limit. */
const MAX_BLOCK = 4 * 1024 * 1024
/** Past the end of the data the coder reads ones; needing many of them means the file is broken off. */
const SLACK = 16

class Bits {
  #data: Uint8Array
  #at = 0
  #a = 0
  #c = 0
  #fence = 0
  #buffer = 0
  #count = 0

  constructor(data: Uint8Array) {
    this.#data = data
    this.#c = (this.#byte() << 8) | this.#byte()
    this.#refill()
    this.#fence = Math.min(this.#c, 0x7fff)
  }

  get spent() {
    return this.#at > this.#data.length + SLACK
  }

  #byte() {
    return this.#data[this.#at++] ?? 0xff
  }
  #refill() {
    while (this.#count <= 24) {
      this.#buffer = ((this.#buffer << 8) | this.#byte()) >>> 0
      this.#count += 8
    }
  }
  /** Take `n` bits into the code register. */
  #shift(n: number) {
    this.#count -= n
    this.#c = ((this.#c << n) | ((this.#buffer >>> this.#count) & ((1 << n) - 1))) & 0xffff
    if (this.#count < 16) this.#refill()
    this.#fence = Math.min(this.#c, 0x7fff)
  }
  #less(z: number) {
    this.#a = (this.#a + 0x10000 - z) & 0xffff
    this.#c = (this.#c + 0x10000 - z) & 0xffff
    // As many bits as the interval starts with ones.
    const n = Math.clz32(~(this.#a << 16))
    this.#a = (this.#a << n) & 0xffff
    this.#shift(n)
  }
  #more(z: number) {
    this.#a = (z << 1) & 0xffff
    this.#shift(1)
  }

  /** A bit that is as likely to be 0 as 1. */
  even(): number {
    const z = 0x8000 + (this.#a >> 1)
    if (z > this.#c) {
      this.#less(z)
      return 1
    }
    this.#more(z)
    return 0
  }

  /** A bit guessed from those before it in the same place, `states[at]`. */
  next(states: Uint8Array, at: number): number {
    const state = states[at]!
    const likely = state & 1
    let z = this.#a + PROB[state]!
    if (z <= this.#fence) {
      this.#a = z
      return likely
    }
    z = Math.min(z, 0x6000 + ((this.#a + z) >> 2))
    if (z > this.#c) {
      states[at] = LPS_NEXT[state]!
      this.#less(z)
      return 1 - likely
    }
    if (this.#a >= (THRESHOLD[state] ?? 0)) states[at] = MPS_NEXT[state]!
    this.#more(z)
    return likely
  }

  /** A number of `n` bits, each guessed from the ones above it. */
  number(states: Uint8Array, from: number, n: number): number {
    let value = 1
    while (value < 1 << n) value = (value << 1) | this.next(states, from + value - 1)
    return value - (1 << n)
  }
}

export function unpackBzz(data: Uint8Array): Uint8Array {
  const bits = new Bits(data)
  const states = new Uint8Array(300)
  const blocks: Uint8Array[] = []
  for (;;) {
    let size = 0
    for (let i = 0; i < 24; i++) size = (size << 1) | bits.even()
    if (!size) break
    if (size > MAX_BLOCK) throw new Error('A BZZ block is too large')
    blocks.push(unsort(unpackBlock(bits, states, size)))
  }
  const all = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0))
  let at = 0
  for (const block of blocks) {
    all.set(block, at)
    at += block.length
  }
  return all
}

/** The sorted bytes of a block, and where among them its end is marked. */
function unpackBlock(bits: Bits, states: Uint8Array, size: number): { sorted: Uint8Array; mark: number } {
  let slow = 0
  if (bits.even()) slow += 1 + bits.even()
  /** The bytes, those seen lately and often first. */
  const order = Uint8Array.from({ length: 256 }, (_, i) => i)
  const often = [0, 0, 0, 0]
  let weight = 4
  let last = 3
  let mark = -1
  const sorted = new Uint8Array(size)
  for (let i = 0; i < size; i++) {
    if (i % 4096 === 0 && bits.spent) throw new Error('The BZZ data ends too early')
    // Its place in the order: 0, 1, or in one of the groups 2-3, 4-7 ... 128-255; past them all is the mark.
    const guess = Math.min(last, 2)
    let place = 256
    if (bits.next(states, guess)) place = 0
    else if (bits.next(states, 3 + guess)) place = 1
    else
      for (let n = 1, from = 6; n < 8; from += 1 << n, n++)
        if (bits.next(states, from)) {
          place = (1 << n) + bits.number(states, from + 1, n)
          break
        }
    last = place
    if (place === 256) {
      mark = i
      continue
    }
    const byte = order[place]!
    sorted[i] = byte

    weight += weight >> slow
    if (weight > 0x10000000) {
      weight >>= 24
      for (let k = 0; k < 4; k++) often[k]! >>= 24
    }
    const seen = weight + (place < 4 ? often[place]! : 0)
    let to = place
    if (to >= 4) {
      order.copyWithin(4, 3, to)
      to = 3
    }
    for (; to > 0 && seen >= often[to - 1]!; to--) {
      order[to] = order[to - 1]!
      often[to] = often[to - 1]!
    }
    order[to] = byte
    often[to] = seen
  }
  if (mark < 0) throw new Error('A BZZ block has no end')
  return { sorted, mark }
}

/** The bytes in the order they were in before the sorting. */
function unsort({ sorted, mark }: { sorted: Uint8Array; mark: number }): Uint8Array {
  const counts = new Uint32Array(256)
  /** The how-manieth of its kind each byte is. */
  const rank = new Uint32Array(sorted.length)
  for (let i = 0; i < sorted.length; i++) if (i !== mark) rank[i] = counts[sorted[i]!]!++
  const starts = new Uint32Array(256)
  for (let b = 0, sum = 1; b < 256; sum += counts[b++]!) starts[b] = sum
  const out = new Uint8Array(sorted.length - 1)
  for (let i = out.length - 1, at = 0; i >= 0; i--) {
    out[i] = sorted[at]!
    at = starts[sorted[at]!]! + rank[at]!
  }
  return out
}
