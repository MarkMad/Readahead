// From the runs of a page to pieces of lines: the words next to each other on one line. Two columns side by side give two
// pieces, and so do two cells of a table. A piece is a box with { runs, text, y (its baseline), size, bold, ... }.

import { heaviest, median } from './box.js'

/** Wider than this, in letters’ heights, a gap is not one between words. */
const WIDE = 1.3

const topOf = (r) => r.y - r.size * 0.76
const bottomOf = (r) => r.y + r.size * 0.22

/** Whether `b` is on the line of `a`: on the same baseline, or raised or lowered and smaller. */
function onLine(a, b) {
  const [large, small] = a.size >= b.size ? [a, b] : [b, a]
  const off = small.y - large.y
  if (Math.abs(off) < large.size * 0.12) return true
  return small.size < large.size * 0.86 && off > -large.size * 0.62 && off < large.size * 0.36
}

/** The words of a piece, with spaces where there are any on the page. */
export function wordsOf(runs) {
  let text = ''
  let last = null
  for (const r of runs) {
    if (last && (r.spaced || r.x0 - last.x1 > Math.min(r.size, last.size) * 0.22) && !text.endsWith(' ')) text += ' '
    text += r.text
    last = r
  }
  return text
}

/** What a list of runs on one line is as a whole. */
export function pieceOf(runs) {
  const count = (test) => runs.reduce((sum, r) => sum + (test(r) ? r.text.length : 0), 0)
  const all = count(() => true)
  const size = heaviest(runs.map((r) => [Math.round(r.size * 10) / 10, r.text.length]))
  const main = runs.filter((r) => Math.abs(r.size - size) < 0.1)
  const y = heaviest(main.map((r) => [Math.round(r.y * 10) / 10, r.text.length]))
  return {
    kind: 'piece',
    runs,
    text: wordsOf(runs),
    x0: Math.min(...runs.map((r) => r.x0)),
    x1: Math.max(...runs.map((r) => r.x1)),
    y0: Math.min(...main.map(topOf)),
    y1: Math.max(...main.map(bottomOf)),
    y,
    size,
    bold: count((r) => r.bold) > all * 0.8,
    italic: count((r) => r.italic) > all * 0.8,
    mono: count((r) => r.mono) > all * 0.8,
    math: count((r) => r.math) / all,
  }
}

/** `wide`: how wide a gap may be within a piece, in letters’ heights. */
export function piecesOf(runs, wide = WIDE) {
  const open = []
  const rows = new Map()
  const near = (y) => [-2, -1, 0, 1, 2].flatMap((d) => [...(rows.get(Math.round(y / 8) + d) ?? [])])
  for (const r of [...runs].sort((a, b) => a.x0 - b.x0)) {
    let best = null
    let least = Infinity
    for (const list of near(r.y)) {
      const last = list.at(-1)
      const size = Math.max(last.size, r.size)
      const gap = r.x0 - last.x1
      if (gap > size * wide || gap < -size * 0.6 || r.x1 < last.x0) continue
      // Raised letters are beside what they belong to, on the line of the piece rather than of the last bit of it.
      if (!onLine(last, r) && !list.some((o) => o.size > size * 0.9 && onLine(o, r) && r.x0 - o.x1 < size * 2)) continue
      const from = Math.abs(gap) + Math.abs(last.y - r.y)
      if (from < least) [best, least] = [list, from]
    }
    if (!best) open.push((best = []))
    best.push(r)
    const row = Math.round(r.y / 8)
    if (!rows.has(row)) rows.set(row, new Set())
    rows.get(row).add(best)
  }
  return open.map(pieceOf).sort((a, b) => a.y - b.y || a.x0 - b.x0)
}

/** Pieces that stand on one baseline, as one line each, from the top. */
export function rowsOf(pieces) {
  const rows = []
  for (const p of [...pieces].sort((a, b) => a.y - b.y)) {
    const row = rows.findLast((r) => Math.abs(r.y - p.y) < Math.min(r.size, p.size) * 0.4)
    if (row) row.of.push(p)
    else rows.push({ y: p.y, size: p.size, of: [p] })
  }
  for (const r of rows) r.of.sort((a, b) => a.x0 - b.x0)
  return rows
}

/** The size most of the text has. */
export const usualSize = (pieces) => heaviest(pieces.map((p) => [Math.round(p.size * 2) / 2, p.text.length])) ?? 10
export const usualPitch = (lines) => {
  const gaps = lines.slice(1).map((l, i) => l.y - lines[i].y)
  return median(
    gaps.filter((g, i) => g > 0 && g < lines[i].size * 2.2),
    (lines[0]?.size ?? 10) * 1.25,
  )
}
