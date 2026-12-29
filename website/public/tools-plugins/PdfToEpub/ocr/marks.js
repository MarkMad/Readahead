// The marks on a page: every piece of ink that hangs together, and the straight lines.

/**
 * Take the straight lines out of the ink: letters touch the lines of a table, and would be one mark with it. `least` is
 * how long one is at least, in pixels. Gives back their boxes.
 */
export function takeLines(ink, width, height, least) {
  const THICK = Math.max(6, Math.round(least / 12))
  const found = []
  const scan = (across) => {
    const [length, count] = across ? [width, height] : [height, width]
    const at = across ? (i, j) => i * width + j : (i, j) => j * width + i
    let open = []
    for (let i = 0; i < count; i++) {
      const here = []
      for (let j = 0; j < length; j++) {
        if (!ink[at(i, j)]) continue
        const from = j
        // A pixel or two missing does not end it.
        let gap = 0
        let to = j
        for (; j < length && gap <= 2; j++)
          if (ink[at(i, j)]) {
            to = j
            gap = 0
          } else gap++
        if (to - from + 1 >= least) here.push({ from, to, first: i, last: i })
      }
      const still = []
      for (const run of here) {
        const same = open.find((o) => o.from <= run.to && o.to >= run.from)
        if (same) {
          same.from = Math.min(same.from, run.from)
          same.to = Math.max(same.to, run.to)
          same.last = i
          if (!still.includes(same)) still.push(same)
        } else {
          still.push(run)
          found.push(Object.assign(run, { across }))
        }
      }
      open = still
    }
  }
  scan(true)
  scan(false)
  const lines = found.filter((l) => l.last - l.first < THICK)
  for (const l of lines)
    // Its edges are rough: what is left of them would be read as dashes.
    for (let i = l.first - 1; i <= l.last + 1; i++)
      for (let j = l.from - 2; j <= l.to + 2; j++) {
        const [x, y] = l.across ? [j, i] : [i, j]
        if (x < 0 || y < 0 || x >= width || y >= height) continue
        // Where a letter crosses it, the letter stays whole.
        const [before, after] = l.across ? [(l.first - 3) * width + x, (l.last + 3) * width + x] : [y * width + l.first - 3, y * width + l.last + 3]
        if (!(ink[before] && ink[after])) ink[y * width + x] = 0
      }
  return lines.map((l) => (l.across ? { x0: l.from, x1: l.to + 1, y0: l.first, y1: l.last + 1 } : { x0: l.first, x1: l.last + 1, y0: l.from, y1: l.to + 1 }))
}

/**
 * Every piece of ink that hangs together: { x0, y0, x1, y1, ink (its pixels), runs (its stretches from left to right) }.
 * `labels` has the number of the mark each pixel is of, from 1.
 */
export function marksOf(ink, width, height) {
  const labels = new Int32Array(width * height)
  const parent = [0]
  const root = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]]
    return a
  }
  for (let y = 0; y < height; y++) {
    let before = 0
    for (let x = 0, i = y * width; x < width; x++, i++) {
      if (!ink[i]) {
        before = 0
        continue
      }
      if (y) {
        for (let dx = x ? -1 : 0; dx <= (x < width - 1 ? 1 : 0); dx++) {
          const above = labels[i - width + dx]
          if (!above) continue
          if (!before) before = root(above)
          else {
            const [a, b] = [root(before), root(above)]
            if (a !== b) parent[Math.max(a, b)] = Math.min(a, b)
            before = Math.min(a, b)
          }
        }
      }
      if (!before) parent.push((before = parent.length))
      labels[i] = before
    }
  }
  const numbers = new Int32Array(parent.length)
  const marks = []
  for (let y = 0; y < height; y++)
    for (let x = 0, i = y * width, last = 0; x < width; x++, i++) {
      if (!labels[i]) {
        last = 0
        continue
      }
      const r = root(labels[i])
      if (!numbers[r]) numbers[r] = marks.push({ x0: x, y0: y, x1: x + 1, y1: y + 1, ink: 0, runs: 0 })
      const n = (labels[i] = numbers[r])
      const m = marks[n - 1]
      if (x < m.x0) m.x0 = x
      if (x >= m.x1) m.x1 = x + 1
      m.y1 = y + 1
      m.ink++
      if (last !== n) m.runs++
      last = n
    }
  return { marks, labels }
}
