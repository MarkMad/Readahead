// Finds the lines of text in the marks on a scanned page, and what is a picture.

import { around, clustered, heightOf, median, overlapX, overlapY, shareIn, widthOf } from '../read/box.js'

/** The height of a small letter, such as x: most marks on a page of text are one. */
function letterHeight(marks) {
  const heights = marks.filter((m) => heightOf(m) >= 7 && heightOf(m) <= 120 && widthOf(m) >= 3 && widthOf(m) < heightOf(m) * 4 && m.ink > 20).map(heightOf)
  if (heights.length < 5) return 0
  // The height most of them share, rather than the middle one: capitals and pictures have their own.
  const counts = new Float64Array(130)
  for (const h of heights) counts[h]++
  let [best, most] = [0, 0]
  for (let h = 7; h <= 120; h++) {
    const around3 = counts[h - 1] + counts[h] + counts[h + 1]
    if (around3 > most) [best, most] = [h, around3]
  }
  return best
}

/** Grey that is neither ink nor paper: photographs are full of it, and letters have it only at their edges. */
function photoTiles(grey, size) {
  const { width, height, data } = grey
  const tiles = []
  for (let y0 = 0; y0 + size <= height; y0 += size)
    for (let x0 = 0; x0 + size <= width; x0 += size) {
      let some = 0
      let dark = 0
      let n = 0
      for (let y = y0; y < y0 + size; y += 2)
        for (let x = x0; x < x0 + size; x += 2) {
          const v = data[y * width + x]
          if (v < 215) {
            some++
            if (v < 60) dark++
          }
          n++
        }
      if (some > n * 0.6 || dark > n * 0.75) tiles.push({ x0, y0, x1: x0 + size, y1: y0 + size })
    }
  return tiles
}

/** Many tiny marks close together, as a printed photograph is made of. */
function dottedTiles(marks, size, letter) {
  const counts = new Map()
  for (const m of marks) {
    if (heightOf(m) > letter * 0.5 || widthOf(m) > letter * 0.5) continue
    const key = `${Math.floor(m.x0 / size)},${Math.floor(m.y0 / size)}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts]
    .filter(([, n]) => n > 14)
    .map(([key]) => {
      const [c, r] = key.split(',').map(Number)
      return { x0: c * size, y0: r * size, x1: (c + 1) * size, y1: (r + 1) * size }
    })
}

/**
 * `marks` from marks.js, `grey` the evened picture, `rules` the straight lines. Gives back
 * { letter, lines: [{ x0, y0, x1, y1, marks }], pictures }: a line is one piece of text from left to right, so two columns
 * have lines of their own.
 */
export function linesOf(found, grey, rules = []) {
  const { width, height } = grey
  const page = { x0: 0, y0: 0, x1: width, y1: height }
  const letter = letterHeight(found)
  // The finest dust is smaller than any dot of this type.
  const marks = found.filter((m) => m.ink > letter * letter * 0.013)
  if (!letter) return { letter: 0, lines: [], pictures: picturesOf(marks, photoTiles(grey, 40), [], 20, page) }

  const tile = Math.round(letter * 2.2)
  const texty = (m) => heightOf(m) >= letter * 0.6 && heightOf(m) <= letter * 3.4 && widthOf(m) <= letter * 9 && widthOf(m) > letter * 0.12
  const huge = titleMarks(marks, letter)
  const drawn = huge.size ? marks.filter((m) => !huge.has(m)) : marks
  const tiles = [...photoTiles(grey, tile), ...dottedTiles(found, tile, letter)].filter((t) => ![...huge].some((m) => shareIn(t, m) > 0.3))
  const pictures = picturesOf(drawn, tiles, marks.filter(texty), letter, page)
  const free = marks.filter((m) => !pictures.some((p) => shareIn(m, p) > 0.5))
  // Nothing goes on past the line between two cells of a table.
  const walls = rules.filter((r) => heightOf(r) > widthOf(r))

  // Letters side by side are a line. Those as high as two lines are left for later: they would tie the lines together.
  const rows = rowsOf(free.filter((m) => texty(m) && heightOf(m) <= letter * 2.4), letter, walls)
  // The letters of a title can be much larger: they are looked at again, by their own size, and its small ones with them.
  const isLarge = (l) => l.marks.length <= 25 && (l.small >= letter * 1.45 || median(l.marks.map(heightOf)) > letter * 1.75)
  const lines = rows.filter((l) => !isLarge(l))
  const used = new Set(lines.flatMap((l) => l.marks))
  const large = free.filter((m) => !used.has(m) && heightOf(m) > letter * 1.2 && heightOf(m) < letter * 9 && widthOf(m) < heightOf(m) * 2 && m.ink < widthOf(m) * heightOf(m) * 0.8)
  const titles = rowsOf(large, median(large.map(heightOf)) * 0.75, walls).filter((l) => l.marks.length > 2 && l.high > letter * 1.6 && widthOf(l) > heightOf(l) * 1.8)
  // A few letters that run into the next line are as high as a title, but have the rest of their line beside them.
  const real = titles.filter((t) => !lines.some((l) => overlapY(l, t) > heightOf(l) * 0.6 && overlapX(l, t) > -letter * 2 && l.marks.length > t.marks.length))
  for (const l of real) l.title = true
  lines.push(...real)
  for (const l of real) for (const m of l.marks) used.add(m)
  // What did not become part of a title stays as it was.
  for (const l of rows.filter(isLarge))
    if (!l.marks.some((m) => used.has(m))) {
      lines.push(l)
      for (const m of l.marks) used.add(m)
    }

  // Dots, commas and accents go to the line they are at.
  for (const m of free) {
    if (used.has(m) || heightOf(m) > letter * 6 || widthOf(m) > letter * 14) continue
    let best = null
    let nearest = Infinity
    for (const l of lines) {
      const size = l.title ? l.small : letter
      const small = heightOf(m) < size * 0.6
      if (overlapX(m, l) < -size * 1.2) continue
      const middle = (m.y0 + m.y1) / 2
      const above = l.base - l.high - size * 0.55
      const below = l.base + size * (small ? 0.9 : 0.55)
      const away = middle < above ? above - middle : middle > below ? middle - below : 0
      if (small ? away > 0 : overlapY(m, { y0: above, y1: below }) < heightOf(m) * 0.45) continue
      const from = away + Math.max(0, -overlapX(m, l))
      if (from < Math.min(nearest, size * 1.2)) [best, nearest] = [l, from]
    }
    if (best) best.marks.push(m)
  }
  for (const l of lines) {
    // No line starts with a dot: a small one there is dirt, and would be read as a dash.
    const start = Math.min(...l.marks.filter((m) => heightOf(m) > letter * 0.5).map((m) => m.x0))
    const clean = l.marks.filter((m) => m.x1 > start || m.ink > letter * letter * 0.045)
    if (clean.length) l.marks = clean
    Object.assign(l, around(l.marks))
  }

  // A few specks in a row are not text.
  const whole = mended(
    lines.filter((l) => l.marks.length > 1 || (heightOf(l) > letter * 0.8 && l.marks[0].ink > letter * 2)),
    letter,
    walls,
  )
  for (const l of whole) {
    l.raised = raisedIn(l, letter)
    l.bullet = bulletOf(l)
  }
  return { letter, lines: raisedAlone(whole, letter).sort((a, b) => a.y0 - b.y0), pictures }
}

/** The letters of a very large title, which are as high as a small drawing: a row of them that stand on one line. */
function titleMarks(marks, letter) {
  const tall = marks.filter((m) => heightOf(m) > letter * 2.6 && heightOf(m) < letter * 9 && widthOf(m) < heightOf(m) * 1.8 && m.ink < widthOf(m) * heightOf(m) * 0.8)
  const letters = new Set()
  if (tall.length < 4) return letters
  for (const row of rowsOf(tall, median(tall.map(heightOf)) * 0.75, [])) {
    const high = median(row.marks.map(heightOf))
    const standing = row.marks.filter((m) => Math.abs(m.y1 - row.base) < high * 0.07)
    if (row.marks.length < 4 || standing.length < row.marks.length * 0.75 || widthOf(row) < high * 3) continue
    // The parts of a drawing have others in between them; a title has nothing but its letters.
    const others = marks.filter((m) => heightOf(m) > letter * 0.3 && !row.marks.includes(m) && shareIn(m, row) > 0.5)
    if (others.length <= row.marks.length * 0.5) for (const m of [...row.marks, ...others]) letters.add(m)
  }
  return letters
}

const isBetween = (wall, a, b) => wall.x0 >= a.x1 - 3 && wall.x1 <= b.x0 + 3 && overlapY(wall, b) > heightOf(b) * 0.5

/** Marks side by side, each row of them with where it stands (`fitted`). */
function rowsOf(marks, letter, walls) {
  const lines = []
  // The lines that pass each strip of the page, to look only at those near a letter.
  const strips = new Map()
  const STRIP = letter * 2
  const stripsOf = (b) => {
    const out = []
    for (let s = Math.floor(b.y0 / STRIP); s <= Math.floor(b.y1 / STRIP); s++) out.push(s)
    return out
  }
  for (const m of [...marks].sort((a, b) => a.x0 - b.x0)) {
    let best = null
    let least = letter * 1.9 // a wider gap is one between columns
    /** The line this is a comma or a quote of: lower or higher than its letters, and right behind one. */
    let beside = null
    for (const s of stripsOf(m))
      for (const l of strips.get(s) ?? []) {
        const last = l.end
        const over = overlapY(m, last)
        const gap = m.x0 - last.x1
        if (gap >= least || (gap > 0 && walls.some((w) => isBetween(w, last, m)))) continue
        if (gap < letter * 0.8 && over > -letter * 0.1 && heightOf(m) < heightOf(last) * 0.8 && (!beside || last.x1 > beside.end.x1)) beside = l
        if (over >= Math.min(heightOf(m), heightOf(last)) * 0.45) [best, least] = [l, gap]
      }
    const isTall = heightOf(m) >= letter * 0.75
    if (best) {
      best.marks.push(m)
      if (isTall) best.tall.push(m)
      // What the next letter has to be beside: the last few, as the last alone may be a capital.
      best.end = around(best.tall.length ? best.tall.slice(-3) : best.marks.slice(-3))
      best.end.x1 = Math.max(best.end.x1, m.x1)
    } else if (beside) {
      best = beside
      best.marks.push(m)
      best.end = { ...best.end, x1: Math.max(best.end.x1, m.x1) }
    } else lines.push((best = { marks: [m], tall: isTall ? [m] : [], end: { ...m } }))
    for (const s of stripsOf(best.end)) strips.set(s, (strips.get(s) ?? new Set()).add(best))
  }
  for (const l of lines) Object.assign(l, around(l.marks), fitted(l.marks, letter))
  return lines
}

/** The dot of a list, which the network does not know: round, full, and halfway up in front of the first word. */
function bulletOf(line) {
  const [first, second] = [...line.marks].sort((a, b) => a.x0 - b.x0)
  if (!second || second.x0 - first.x1 < line.small * 0.35) return null
  const [w, h] = [widthOf(first), heightOf(first)]
  const middle = (line.base - (first.y0 + first.y1) / 2) / line.small
  return h > line.small * 0.25 && h < line.small * 0.95 && Math.abs(w / h - 1) < 0.25 && first.ink > w * h * 0.7 && middle > 0.3 && middle < 0.85 ? first : null
}

/** A crease in the paper, or a letter that hangs together with one in the next line, may have cut a line in two. */
function mended(lines, letter, walls) {
  const out = []
  for (const l of [...lines].sort((a, b) => a.x0 - b.x0)) {
    const before = out.find(
      (o) => Math.abs(o.base - l.base) < letter * 0.3 && l.x0 - o.x1 < letter * 1.9 && l.x0 - o.x1 > -letter * 1.5 && Math.max(o.small, l.small) < Math.min(o.small, l.small) * 1.5 && !walls.some((w) => isBetween(w, o, l)),
    )
    if (!before) out.push(l)
    else {
      before.marks.push(...l.marks)
      Object.assign(before, around(before.marks), fitted(before.marks, letter))
    }
  }
  return out
}

/** Small and high up in the line, but larger than a quote: the number of a footnote. */
const isRaised = (m, l) => {
  const h = heightOf(m)
  return h > l.high * 0.52 && h < l.high * 0.85 && m.y1 < l.base - l.small * 0.28 && m.y0 < l.base - l.high * 0.8 && m.y0 > l.base - l.high * 1.7 && widthOf(m) > h * 0.2 && widthOf(m) < h * 1.3
}

/** The raised numbers in a line, each a list of marks. They are read on their own: among the letters they read as a quote. */
function raisedIn(line, letter) {
  // In a short line, old figures of different heights look the same.
  if (line.marks.length < 8) return []
  const groups = []
  for (const m of line.marks.filter((m) => isRaised(m, line)).sort((a, b) => a.x0 - b.x0)) {
    // The upper part of a broken letter has the rest of it below.
    if (line.marks.some((o) => o !== m && overlapX(m, o) > widthOf(m) * 0.4 && heightOf(o) > letter * 0.2)) continue
    const last = groups.at(-1)
    if (last && m.x0 - last.at(-1).x1 < letter * 0.35) {
      last.push(m)
      continue
    }
    // It stands right behind a word, or starts the line, as in the footnote itself. Dirt is anywhere.
    const before = Math.max(-Infinity, ...line.marks.filter((o) => o !== m && o.x1 <= m.x0 + 2 && heightOf(o) > letter * 0.5).map((o) => o.x1))
    if (m.x0 - before < letter * 0.55 || before === -Infinity) groups.push([m])
  }
  // More than a few of them is another kind of line than was thought.
  if (groups.length > 4 || groups.some((g) => g.length > 3)) return []
  // Inside a word it is the bowl of a P whose stem stands apart. A number has a space behind it, unless it starts the line.
  const tall = line.marks.filter((m) => heightOf(m) > line.small * 0.8)
  return groups.filter((g) => {
    const box = around(g)
    const others = tall.filter((m) => !g.includes(m))
    return !others.some((m) => m.x0 < box.x0) || !others.some((m) => m.x0 >= box.x0 && m.x0 - box.x1 < letter * 0.4)
  })
}

/** A raised number may have become a line of its own, in the space between two letters. */
function raisedAlone(lines, letter) {
  const alone = new Set()
  for (const l of lines) {
    if (l.marks.length > 3) continue
    const host = lines.find((h) => h !== l && h.marks.length > 3 && l.x0 > h.x0 && l.x0 < h.x1 + letter * 1.5 && l.marks.every((m) => isRaised(m, h)))
    if (!host || host.raised.length > 4) continue
    host.raised.push(l.marks)
    host.marks.push(...l.marks)
    Object.assign(host, around(host.marks))
    alone.add(l)
  }
  return lines.filter((l) => !alone.has(l))
}

/**
 * Where a line of letters stands: `base` is what most of them stand on, `small` the height of its small letters, `high`
 * that of its capitals.
 */
export function fitted(marks, letter) {
  const real = marks.filter((m) => heightOf(m) > letter * 0.55)
  const some = real.length ? real : marks
  const base = median(some.map((m) => m.y1))
  const heights = some.map((m) => base - m.y0).filter((h) => h > 0)
  const high = heights.length ? [...heights].sort((a, b) => a - b)[Math.floor(heights.length * 0.92)] : letter
  // Small letters are the lower ones, if there are two heights at all.
  const low = heights.filter((h) => h < high * 0.82)
  if (low.length > heights.length * 0.25) return { base, high, small: median(low) }
  // All of one height: small letters if that is what small letters are here, or else capitals.
  const same = median(heights, letter)
  return Math.abs(same / letter - 1) < 0.2 ? { base, high: Math.max(high, same * 1.45), small: same } : { base, high, small: same * 0.7 }
}

function picturesOf(marks, tiles, letters, letter, page) {
  const large = marks.filter((m) => {
    const [w, h] = [widthOf(m), heightOf(m)]
    if (h < letter * 4 || w < letter * 1.5) return false
    // A frame around text, or the black edge of the scan, is no picture.
    const holds = letters.reduce((n, l) => n + (shareIn(l, m) === 1 ? 1 : 0), 0)
    if (holds > 40 && m.ink < w * h * 0.12) return false
    return !(w > (page.x1 - page.x0) * 0.97 && h > (page.y1 - page.y0) * 0.97)
  })
  const groups = clustered([...large, ...tiles], letter * 1.5)
  return groups
    .filter(({ box, of }) => {
      const [w, h] = [widthOf(box), heightOf(box)]
      if (w < letter * 5 || h < letter * 4) return false
      // Dirt at the very edge of the paper.
      if ((box.x0 < 3 || box.x1 > page.x1 - 3) && w < (page.x1 - page.x0) * 0.08) return false
      if ((box.y0 < 3 || box.y1 > page.y1 - 3) && h < (page.y1 - page.y0) * 0.05) return false
      const covered = of.reduce((sum, b) => sum + widthOf(b) * heightOf(b), 0)
      return covered > w * h * 0.25
    })
    .map(({ box }) => box)
}
