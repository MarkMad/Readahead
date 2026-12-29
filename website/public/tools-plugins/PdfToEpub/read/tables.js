// Finds tables: those with lines around the cells, those with lines only above and below, and those without any.
// A table is a box with { kind: 'table', rows: [[{ lines: [runs], across, down, head }]] }.

import { around, boxOf, clustered, grown, heightOf, isIn, median, overlapX, overlapY, shareIn, widthOf } from './box.js'
import { piecesOf, rowsOf } from './pieces.js'

const NEAR = 3

/** Values that are nearly the same are one. */
function levels(values) {
  const out = []
  for (const v of [...values].sort((a, b) => a - b)) {
    const last = out.at(-1)
    if (last && v - last.at(-1) <= NEAR) last.push(v)
    else out.push([v])
  }
  return out.map((l) => l.reduce((a, b) => a + b, 0) / l.length)
}

const middleOf = (r) => [(r.x0 + r.x1) / 2, r.y - r.size * 0.3]
const isAcross = (r) => widthOf(r) >= heightOf(r)

const cellOf = (runs, more = {}) => ({ lines: rowsOf(piecesOf(runs, 100)).map((row) => row.of.flatMap((p) => p.runs)), across: 1, down: 1, ...more })

// ---- With lines around the cells

function ruled(rules, runs, body) {
  const flat = rules.filter(isAcross)
  const tall = rules.filter((r) => !isAcross(r))
  const xs = levels(tall.flatMap((r) => (r.x0 + r.x1) / 2))
  const ys = levels(flat.flatMap((r) => (r.y0 + r.y1) / 2))
  // Lines above and below may go on past the outer cells, which have no line at the side.
  const all = around(rules)
  if (xs.length && xs[0] - all.x0 > 12) xs.unshift(all.x0)
  if (xs.length && all.x1 - xs.at(-1) > 12) xs.push(all.x1)
  if (xs.length < 3 || ys.length < 2 || xs.length > 40 || ys.length > 120) return null

  const [w, h] = [xs.length - 1, ys.length - 1]
  /** Whether there is a line along most of one side of a cell. */
  const drawn = (lines, at, from, to, across) =>
    lines
      .filter((r) => Math.abs((across ? r.y0 + r.y1 : r.x0 + r.x1) / 2 - at) <= NEAR)
      .reduce((sum, r) => sum + Math.max(0, Math.min(across ? r.x1 : r.y1, to) - Math.max(across ? r.x0 : r.y0, from)), 0) >
    (to - from) * 0.6
  const owner = Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => r * w + c))
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      if (owner[r][c] !== r * w + c) continue
      let across = 1
      while (c + across < w && owner[r][c + across] === r * w + c + across && !drawn(tall, xs[c + across], ys[r], ys[r + 1])) across++
      let down = 1
      while (r + down < h && !drawn(flat, ys[r + down], xs[c], xs[c + across], true)) {
        // The row below has to be open at the same places.
        const open = Array.from({ length: across - 1 }, (_, i) => !drawn(tall, xs[c + i + 1], ys[r + down], ys[r + down + 1])).every(Boolean)
        if (!open) break
        down++
      }
      for (let i = 0; i < down; i++) for (let j = 0; j < across; j++) owner[r + i][c + j] = r * w + c
    }

  const box = { x0: xs[0], y0: ys[0], x1: xs.at(-1), y1: ys.at(-1) }
  const mine = runs.filter((r) => isIn(...middleOf(r), box))
  const inCell = new Map()
  for (const run of mine) {
    const [x, y] = middleOf(run)
    const c = Math.max(0, xs.findLastIndex((v) => v <= x))
    const r = Math.max(0, ys.findLastIndex((v) => v <= y))
    const id = owner[Math.min(r, h - 1)][Math.min(c, w - 1)]
    inCell.set(id, [...(inCell.get(id) ?? []), run])
  }
  let rows = []
  let cells = 0
  for (let r = 0; r < h; r++) {
    const row = []
    for (let c = 0; c < w; c++) {
      if (owner[r][c] !== r * w + c) continue
      const id = r * w + c
      const across = owner[r].filter((o) => o === id).length
      const down = owner.filter((line) => line[c] === id).length
      row.push(cellOf(inCell.get(id) ?? [], { across, down }))
      cells++
    }
    rows.push(row)
  }
  // The lines of a drawing or of a chart: hardly any words between them, or no rows of cells.
  if (inCell.size < 2 || inCell.size < cells * 0.35 || rows.filter((r) => r.length > 1).length < 2) {
    if (!rows.some((r) => r.length > 1 && r.every((c) => c.lines.length > 2))) return null
  }

  // One cell that holds a whole column of words between two lines: the rows in it have no lines, but are rows all the same.
  rows = rows.flatMap((row) => {
    const most = Math.max(...row.map((c) => c.lines.length))
    const full = row.filter((c) => c.lines.length === most).length
    if (most < 2 || row.some((c) => c.down > 1) || full < row.length * (most < 3 ? 1 : 0.7) || row.length < 2) return [row]
    const bases = levels(row.flatMap((c) => c.lines.map((l) => l[0].y)))
    if (bases.length > most * 1.2) return [row]
    // Sentences that go on in the next line are not rows.
    const wrapped = row.some((c) => c.lines.length > 1 && c.lines.filter((l) => widthOf(around(l)) > body * 12).length > c.lines.length / 2)
    if (wrapped) return [row]
    return bases.map((y) => row.map((c) => ({ ...c, lines: c.lines.filter((l) => Math.abs(l[0].y - y) <= NEAR) })))
  })
  if (rows.length < 2 && rows[0].every((c) => c.lines.length < 3)) return null
  return { ...box, kind: 'table', rows: withHead(rows), runs: mine }
}

// ---- Without lines at the sides

/** The spaces between columns: where hardly any row has a word. */
function gapsOf(rows, box, size) {
  const steps = Math.ceil(widthOf(box)) + 1
  const full = new Float32Array(steps)
  // The rows with the most cells tell best where the columns are: a shorter row may have cells over two of them.
  const widest = Math.max(...rows.map((r) => r.of.length))
  const counted = [widest, widest * 0.8, 0].map((n) => rows.filter((r) => r.of.length > 1 && r.of.length >= n)).find((list, i) => i === 2 || (list.length > 2 && list.length > rows.length * 0.3))
  for (const row of counted)
    for (const p of row.of) for (let x = Math.max(0, Math.floor(p.x0 - box.x0)); x < Math.min(steps, p.x1 - box.x0); x++) full[x]++
  const gaps = []
  let from = -1
  const most = counted.length * 0.12
  for (let x = 0; x <= steps; x++) {
    const open = x < steps && full[x] <= most
    if (open && from < 0) from = x
    if (!open && from >= 0) {
      if (from > 0 && x < steps && x - from >= size * 0.55) gaps.push(box.x0 + (from + x) / 2)
      from = -1
    }
  }
  return gaps
}

/** Rows of words that stand in columns. `flat`: the lines between the rows, if there are any. */
function aligned(runs, box, flat, size) {
  const pieces = piecesOf(runs, 0.75)
  // Two columns of sentences are not a table, whatever lines there are.
  if (pieces.filter((p) => widthOf(p) > size * 18).length > pieces.length * 0.3) return null
  const rows = rowsOf(pieces)
  const gaps = gapsOf(rows, box, size)
  if (!gaps.length) return null
  const edges = [box.x0 - 5, ...gaps, box.x1 + 5]
  const columnOf = (x) => Math.max(0, edges.findLastIndex((e) => e <= x))
  const out = []
  let last = null
  for (const row of rows) {
    const cells = Array.from({ length: edges.length - 1 }, () => null)
    for (const p of row.of) {
      const from = columnOf(p.x0 + 1)
      const to = Math.min(columnOf(p.x1 - 1), cells.length - 1)
      // It is over more than one column, as the name of a group of them is.
      if (cells[from]) cells[from].runs.push(...p.runs)
      else cells[from] = { runs: [...p.runs], across: Math.max(1, to - from + 1) }
    }
    const filled = cells.filter(Boolean)
    const between = last && flat.some((r) => r.y0 > last.y - size * 0.4 && r.y1 < row.y && widthOf(r) > widthOf(box) * 0.3)
    // The rest of a cell that did not fit: near the row above, and most of the others have nothing more to say.
    const goesOn = last && !between && row.y - last.y < size * 1.35 && !cells[0] && filled.length <= Math.max(1, (edges.length - 1) * 0.4) && filled.every((c) => c.across === 1 && c.runs.some((r) => /\p{L}{2}/u.test(r.text)))
    if (goesOn) {
      cells.forEach((c, i) => c && (last.cells[i] ? last.cells[i].runs.push(...c.runs) : (last.cells[i] = c)))
      last.y = row.y
      continue
    }
    out.push((last = { y: row.y, cells, ruleAbove: between }))
  }
  const rowsOut = out.map(({ cells }) => {
    const row = []
    for (let c = 0; c < cells.length; c++) {
      const cell = cells[c]
      // A wide cell stops where the next one starts.
      let across = cell?.across ?? 1
      for (let i = 1; i < across; i++) if (cells[c + i]) across = i
      row.push(cellOf(cell?.runs ?? [], { across }))
      c += across - 1
    }
    return row
  })
  const heads = out.findIndex((r) => r.ruleAbove)
  return { ...box, kind: 'table', rows: withHead(rowsOut, heads > 0 && heads <= 3 ? heads : 0), runs, columns: edges.length - 1, filled: out.map((r) => r.cells.filter(Boolean).length) }
}

/** The first rows are the head if a line says so, or if they are bold and the rest is not. */
function withHead(rows, known = 0) {
  const isBold = (row) => row.some((c) => c.lines.length) && row.every((c) => c.lines.every((l) => l.every((r) => r.bold)))
  let count = known
  if (!count && rows.length > 1) while (count < 3 && isBold(rows[count])) count++
  if (count >= rows.length) count = 0
  return rows.map((row, i) => row.map((c) => ({ ...c, head: i < count })))
}

/** Lines above and below of the same width, with words in columns between them. */
function betweenRules(rules, runs) {
  const flat = rules.filter((r) => isAcross(r) && widthOf(r) > 60)
  const tables = []
  const used = new Set()
  for (const top of flat.sort((a, b) => a.y0 - b.y0)) {
    if (used.has(top)) continue
    const same = flat.filter((r) => r.y0 >= top.y0 && Math.abs(r.x0 - top.x0) < 5 && Math.abs(r.x1 - top.x1) < 5)
    if (same.length < 2) continue
    // Two tables one after the other have words between them that go across.
    const group = [same[0]]
    for (const r of same.slice(1)) {
      const part = { x0: top.x0 - 3, x1: top.x1 + 3, y0: group.at(-1).y1, y1: r.y0 }
      const inside = runs.filter((run) => isIn(...middleOf(run), part))
      if (heightOf(part) > 4 && !inside.length) break
      const lines = rowsOf(piecesOf(inside, 0.75))
      if (lines.length > 2 && lines.filter((l) => l.of.length === 1 && widthOf(l.of[0]) > widthOf(part) * 0.7).length > lines.length * 0.5) break
      group.push(r)
    }
    if (group.length < 2) continue
    const box = { x0: top.x0, x1: top.x1, y0: top.y0, y1: group.at(-1).y1 }
    const mine = runs.filter((run) => isIn(...middleOf(run), grown(box, 3)))
    if (mine.length < 4) continue
    const between = flat.filter((r) => isIn((r.x0 + r.x1) / 2, r.y0, box))
    const table = aligned(mine, box, between, median(mine.map((r) => r.size)))
    if (!table || table.rows.length < 2) continue
    for (const r of between) used.add(r)
    tables.push(table)
  }
  return tables
}

/** No lines at all: at least three rows one below the other with the same columns, each of them short. */
function withoutRules(runs, body) {
  const rows = rowsOf(piecesOf(runs, 1.1))
  const found = []
  let open = []
  const close = () => {
    const list = open
    open = []
    // The first rows and the last may be only text beside it.
    while (list.length && list.at(-1).of.length < 2) list.pop()
    if (list.length < 3) return
    const mine = list.flatMap((r) => r.of.flatMap((p) => p.runs))
    const box = around(list.flatMap((r) => r.of))
    const table = aligned(mine, box, [], body)
    if (!table) return
    const pieces = list.flatMap((r) => r.of)
    const long = pieces.filter((p) => widthOf(p) > body * 16).length
    const full = table.filled.filter((n) => n >= Math.max(2, table.columns * 0.6)).length
    // Two columns of text, a list, or the contents of the book look like it from afar.
    const isNumbers = pieces.filter((p) => /^[\s\d.,%$€£+–−-]+$/.test(p.text)).length
    if (long > pieces.length * 0.15 || full < table.rows.length * 0.7) return
    if (table.columns < 3 && (list.length < 4 || !isNumbers || isNumbers < list.length * 0.7)) return
    found.push(table)
  }
  for (const row of rows) {
    const last = open.at(-1)
    const far = last && row.y - last.y > Math.max(last.size, row.size) * 2.4
    if (far) close()
    if (row.of.length >= 2) open.push(row)
    else if (open.length && widthOf(row.of[0]) < body * 12) open.push(row)
    else close()
  }
  close()
  return found
}

const PAGE_NUMBER = /^[~\s.]*([ivxlc]+|[\dlIiO]{1,4})[\s°.]*$/
const isDotted = (r) => /(\.\s?){4,}|…{2,}/.test(r.of.map((p) => p.text).join(' '))
const isEntry = (r) => isDotted(r) || (r.of.length > 1 && r.of.length < 4 && PAGE_NUMBER.test(r.of.at(-1).text))

/** Where the contents of the book start on a page, names with numbers at the right that go up; -1 if there are none. */
export function contentsAt(rows) {
  const from = rows.findIndex(isEntry)
  if (from < 0) return -1
  const list = rows.slice(from)
  const entries = list.filter(isEntry)
  if (entries.length < 3 || entries.length < list.length * 0.6) return -1
  const numbers = entries.map((r) => Number(/([\dlIiO]+)[\s°.]*$/.exec(r.of.at(-1).text)?.[1].replace(/[lIi]/g, '1').replace(/O/g, '0'))).filter((n) => n)
  const up = numbers.slice(1).filter((n, i) => n >= numbers[i]).length
  return up >= (numbers.length - 1) * 0.8 && (entries.some(isDotted) || numbers.length > entries.length * 0.7) ? from : -1
}

/** Every table on a page. `figures`: what is a picture for sure, where no table is looked for. */
export function tablesOf(page, body) {
  const outside = (b) => !page.pictures.some((p) => shareIn(grown(b, 0.5), grown(p, 2)) > 0.7)
  const rules = page.rules.filter(outside)
  const tables = []
  const isFree = (b) => !tables.some((t) => overlapX(t, b) > 2 && overlapY(t, b) > 2)
  for (const { of } of clustered(rules, NEAR)) {
    if (of.length < 4) continue
    const box = around(of)
    // Curves and many shapes among the lines are a drawing.
    const shapes = page.drawings.filter((d) => !d.plain && shareIn(d, box) > 0.6)
    if (shapes.length > 6 || shapes.some((d) => widthOf(d) > widthOf(box) * 0.15 && heightOf(d) > 3)) continue
    const table = ruled(of, page.runs, body)
    if (!table) continue
    // One or two lines between groups of columns, which have none between them.
    const wide = Math.max(...table.rows.map((r) => r.length))
    const fine = wide < 5 && table.runs.length > 8 && aligned(table.runs, boxOf(table), of.filter(isAcross), median(table.runs.map((r) => r.size)))
    tables.push(fine && (fine.columns >= wide * 1.8 || (fine.columns > wide && fine.filled.filter((n) => n >= fine.columns * 0.7).length > fine.filled.length * 0.5)) ? fine : table)
  }
  for (const t of betweenRules(rules, page.runs)) if (isFree(t)) tables.push(t)
  const left = page.runs.filter((r) => !tables.some((t) => isIn(...middleOf(r), t)))
  const rows = rowsOf(piecesOf(left, 1.1))
  if (contentsAt(rows) < 0) for (const t of withoutRules(left, body)) if (isFree(t)) tables.push(t)
  return tables
}
