/** A rectangle of dots. */
export interface Area {
  x: number
  y: number
  width: number
  height: number
}

/** How many times a picture is halved on its way to `scale`, which is quicker than doing it all in one go. */
const halvings = (scale: number) => Math.max(0, Math.floor(Math.log2(1 / scale) + 1e-9))

/** The part of a picture (of `across` by `down` dots) that `shrink` needs to make `to`, a part of it `scale` times as big. */
export function areaFor(to: Area, scale: number, across: number, down: number): Area {
  const step = 2 ** halvings(scale)
  const x = Math.max(0, Math.floor(to.x / scale / step) * step)
  const y = Math.max(0, Math.floor(to.y / scale / step) * step)
  return {
    x, y,
    width: Math.max(0, Math.min(across, Math.ceil((to.x + to.width) / scale / step) * step) - x),
    height: Math.max(0, Math.min(down, Math.ceil((to.y + to.height) / scale / step) * step) - y),
  }
}

/**
 * A picture made smaller by averaging, so that the letters of a scan stay smooth. `pixels` has four bytes to a dot, and is
 * the part `area` of the picture; the result is the part `to` of the small one. Outside the picture is white.
 */
export function shrink(pixels: Uint8ClampedArray, area: Area, scale: number, to: Area): Uint8ClampedArray<ArrayBuffer> {
  let dots = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.byteLength >> 2)
  for (let n = halvings(scale); n > 0; n--) {
    dots = halve(dots, area.width, area.height)
    area = { x: area.x / 2, y: area.y / 2, width: Math.ceil(area.width / 2), height: Math.ceil(area.height / 2) }
    scale *= 2
  }
  const { width, height } = to
  const out = new Uint8ClampedArray(width * height * 4).fill(255)

  // Each dot falls into one dot of the small picture, or across the border of two. (There is a place more at each end, for
  // those partly outside.)
  const columns = area.width
  const into = new Int32Array(columns)
  const share = new Float32Array(columns)
  const rest = new Float32Array(columns)
  for (let i = 0; i < columns; i++) {
    const at = (area.x + i) * scale - to.x
    const dot = Math.min(width, Math.max(-1, Math.floor(at)))
    into[i] = (dot + 1) * 3
    share[i] = Math.min(at + scale, dot + 1) - at
    rest[i] = scale - share[i]!
  }

  // What is added up is how far from white the dots are: most of a page is white, and those are passed over.
  const dark = new Float32Array((width + 3) * 3)
  const add = (start: number, weight: number) => {
    for (let i = 0, d = start; i < columns; i++, d++) {
      const dot = dots[d]!
      if (dot === 0xffffffff) continue
      const k = into[i]!
      const red = (255 - (dot & 255)) * weight
      const green = (255 - ((dot >>> 8) & 255)) * weight
      const blue = (255 - ((dot >>> 16) & 255)) * weight
      const a = share[i]!
      dark[k] = dark[k]! + red * a
      dark[k + 1] = dark[k + 1]! + green * a
      dark[k + 2] = dark[k + 2]! + blue * a
      const b = rest[i]!
      if (b > 0) {
        dark[k + 3] = dark[k + 3]! + red * b
        dark[k + 4] = dark[k + 4]! + green * b
        dark[k + 5] = dark[k + 5]! + blue * b
      }
    }
  }
  /** The row of the small picture being added up. */
  let line = Math.floor(area.y * scale - to.y)
  const end = () => {
    if (line >= 0 && line < height)
      for (let i = 0, k = 3, p = line * width * 4; i < width; i++, k += 3, p += 4) {
        out[p] = 255 - dark[k]!
        out[p + 1] = 255 - dark[k + 1]!
        out[p + 2] = 255 - dark[k + 2]!
      }
    dark.fill(0)
    line++
  }
  for (let r = 0, start = 0; r < area.height; r++, start += columns) {
    const at = (area.y + r) * scale - to.y
    const here = Math.min(at + scale, line + 1) - at
    add(start, here)
    if (at + scale < line + 1 - 1e-6) continue
    end()
    if (scale - here > 1e-6) add(start, scale - here)
  }
  end()
  return out
}

function halve(dots: Uint32Array<ArrayBufferLike>, columns: number, rows: number): Uint32Array<ArrayBuffer> {
  const small = new Uint32Array(Math.ceil(columns / 2) * Math.ceil(rows / 2))
  for (let r = 0, o = 0; r < rows; r += 2) {
    const above = r * columns
    const below = r + 1 < rows ? above + columns : above
    for (let c = 0; c < columns; c += 2) {
      const next = c + 1 < columns ? 1 : 0
      const a = dots[above + c]!
      const b = dots[above + c + next]!
      const e = dots[below + c]!
      const f = dots[below + c + next]!
      // The middle of two dots, all four of their bytes at once: first rounded down, then up.
      const p = (a & b) + (((a ^ b) >>> 1) & 0x7f7f7f7f)
      const q = (e & f) + (((e ^ f) >>> 1) & 0x7f7f7f7f)
      small[o++] = (p | q) - (((p ^ q) >>> 1) & 0x7f7f7f7f)
    }
  }
  return small
}
