// From the picture of a page to its ink: grey pictures are { width, height, data }, one byte for each pixel, 0 for black.

/** A canvas in grey. */
export function greyOf(canvas) {
  const { width, height } = canvas
  const { data: from } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height)
  const data = new Uint8Array(width * height)
  for (let i = 0, k = 0; i < data.length; i++, k += 4) data[i] = (from[k] * 77 + from[k + 1] * 150 + from[k + 2] * 29) >> 8
  return { width, height, data }
}

const TILE = 32

/** Make the paper white all over: scans are darker at the edges and in the fold. */
export function evened({ width, height, data }) {
  const columns = Math.ceil(width / TILE)
  const rows = Math.ceil(height / TILE)
  // The paper in each tile is the lightest it has much of.
  const paper = new Float32Array(columns * rows)
  const counts = new Uint32Array(256)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      counts.fill(0)
      let all = 0
      for (let y = r * TILE; y < Math.min(height, (r + 1) * TILE); y += 2)
        for (let x = c * TILE; x < Math.min(width, (c + 1) * TILE); x += 2) {
          counts[data[y * width + x]]++
          all++
        }
      let left = all * 0.15
      let v = 255
      while (v > 0 && (left -= counts[v]) > 0) v--
      paper[r * columns + c] = v
    }
  // A dark tile is a picture, not dark paper.
  const usual = [...paper].sort((a, b) => a - b)[Math.floor(paper.length * 0.6)]
  for (let i = 0; i < paper.length; i++) if (paper[i] < usual * 0.6) paper[i] = usual
  const smooth = new Float32Array(paper.length)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      let sum = 0
      let n = 0
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++)
          if (r + dr >= 0 && r + dr < rows && c + dc >= 0 && c + dc < columns) {
            sum += paper[(r + dr) * columns + c + dc]
            n++
          }
      smooth[r * columns + c] = sum / n
    }
  const out = new Uint8Array(data.length)
  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(rows - 1, y / TILE - 0.5))
    const r = Math.min(rows - 2, Math.floor(fy))
    const [upper, lower] = rows > 1 ? [r * columns, (r + 1) * columns] : [0, 0]
    const wy = rows > 1 ? fy - r : 0
    for (let x = 0; x < width; x++) {
      const fx = Math.max(0, Math.min(columns - 1, x / TILE - 0.5))
      const c = Math.max(0, Math.min(columns - 2, fx | 0))
      const wx = fx - c
      const next = columns > 1 ? c + 1 : c
      const p = (smooth[upper + c] * (1 - wx) + smooth[upper + next] * wx) * (1 - wy) + (smooth[lower + c] * (1 - wx) + smooth[lower + next] * wx) * wy
      const v = (data[y * width + x] * 250) / Math.max(p, 1)
      out[y * width + x] = v > 255 ? 255 : v
    }
  }
  return { width, height, data: out }
}

/** The grey between ink and paper that tells them apart best (Otsu). */
export function between({ data }) {
  const counts = new Float64Array(256)
  for (let i = 0; i < data.length; i += 3) counts[data[i]]++
  let all = 0
  let sum = 0
  for (let v = 0; v < 256; v++) {
    all += counts[v]
    sum += v * counts[v]
  }
  let [below, sumBelow, best, at] = [0, 0, -1, 128]
  for (let v = 0; v < 256; v++) {
    below += counts[v]
    if (!below || below === all) continue
    sumBelow += v * counts[v]
    const apart = sumBelow / below - (sum - sumBelow) / (all - below)
    const score = below * (all - below) * apart * apart
    if (score > best) [best, at] = [score, v + 1]
  }
  return Math.max(100, Math.min(190, at))
}

/** 1 where there is ink. */
export function inkOf(grey, at = between(grey)) {
  const out = new Uint8Array(grey.data.length)
  for (let i = 0; i < out.length; i++) out[i] = grey.data[i] < at ? 1 : 0
  return out
}

/**
 * How far the page is turned, in degrees, clockwise: at the right angle the lines of text and the space between them are
 * the furthest apart. It is looked for in a small picture of the page.
 */
export function skewOf(grey) {
  const { width, height } = grey
  const ink = inkOf(evened(grey))
  const xs = []
  const ys = []
  // The edges of a scan are often black, and straight on their own.
  for (let y = Math.floor(height * 0.04); y < height * 0.96; y++)
    for (let x = Math.floor(width * 0.05); x < width * 0.95; x++)
      // The lower edge of the ink is where the lines are the sharpest.
      if (ink[y * width + x] && !ink[(y + 1) * width + x]) {
        xs.push(x - width / 2)
        ys.push(y)
      }
  if (xs.length < 200) return 0
  const every = Math.max(1, Math.floor(xs.length / 40_000))
  const rows = new Float64Array(height * 2)
  const score = (degrees) => {
    rows.fill(0)
    const slope = Math.tan((degrees * Math.PI) / 180)
    for (let i = 0; i < xs.length; i += every) rows[Math.round(ys[i] - xs[i] * slope + height / 2)]++
    let sum = 0
    for (const n of rows) sum += n * n
    return sum
  }
  let best = 0
  let most = score(0) * 1.02 // straight, unless something is better
  const look = (from, to, step) => {
    const start = best
    for (let d = from; d <= to + 1e-9; d += step) {
      const s = score(start + d)
      if (s > most) [most, best] = [s, start + d]
    }
  }
  look(-6, 6, 0.4)
  look(-0.4, 0.4, 0.1)
  look(-0.08, 0.08, 0.04)
  return Math.abs(best) > 5.9 ? 0 : best
}
