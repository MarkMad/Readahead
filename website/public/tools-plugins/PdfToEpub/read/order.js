// In which order the things on a page are read: down one column, then down the next, and across where something goes
// across both.

import { around, heightOf, median, overlapY, widthOf } from './box.js'

const isText = (b) => b.kind === 'piece'

/** The empty space between two columns, as an x, or null when the text goes all the way across. */
function gutterOf(items, body) {
  const texts = items.filter(isText)
  if (texts.length < 6) return null
  const whole = around(items)
  let best = null
  // It is right behind the end of a line. The ends are nearly the same in a column, so a few of them are enough.
  const ends = [...new Set(items.map((i) => Math.round(i.x1)))]
  for (const end of ends) {
    const x = end + 2
    if (x < whole.x0 + widthOf(whole) * 0.15 || x > whole.x1 - widthOf(whole) * 0.15) continue
    const left = items.filter((i) => i.x1 <= x)
    const right = items.filter((i) => i.x0 >= x)
    const over = items.filter((i) => i.x0 < x && i.x1 > x)
    const [leftText, rightText] = [left.filter(isText), right.filter(isText)]
    if (leftText.length < 3 && !left.some((i) => heightOf(i) > body * 6)) continue
    if (rightText.length < 3 && !right.some((i) => heightOf(i) > body * 6)) continue
    const [l, r] = [around(left), around(right)]
    const space = r.x0 - l.x1
    if (space < Math.max(7, body * 0.75)) continue
    // They have to stand side by side for a good part.
    const beside = overlapY(l, r)
    if (beside < Math.min(heightOf(l), heightOf(r)) * 0.4 || beside < body * 3) continue
    const across = over.filter((o) => overlapY(o, l) > 0 && overlapY(o, r) > 0)
    const height = (list) => list.reduce((sum, i) => sum + heightOf(i), 0)
    if (height(across) > Math.min(height(left), height(right)) * 0.7) continue
    if (!isColumn(leftText, l, rightText) || !isColumn(rightText, r, leftText)) continue
    // A few short lines at either side, such as names under a letter, are no columns.
    const isFull = (texts, box) => texts.length > 5 || texts.length < 3 || median(texts.map(widthOf)) > widthOf(box) * 0.6
    if (!isFull(leftText, l) || !isFull(rightText, r)) continue
    const score = space - over.length * body * 0.5
    if (!best || score > best.score) best = { x, score, over: new Set(over) }
  }
  // The last line of a paragraph across both columns may be short, but still goes with it.
  if (best) {
    const over = [...best.over].filter(isText)
    for (const o of over) {
      // What is on the same line belongs to it, such as the names of those who wrote it.
      for (const t of texts) if (Math.abs(t.y - o.y) < Math.min(t.size, o.size) * 0.3) best.over.add(t)
      const next = texts.find((t) => !best.over.has(t) && Math.abs(t.x0 - o.x0) < 2 && t.y > o.y && t.y - o.y < o.size * 1.45 && Math.abs(t.size - o.size) < 0.3)
      if (next && !texts.some((t) => t !== next && Math.abs(t.y - next.y) < next.size * 0.5)) best.over.add(next)
    }
  }
  return best
}

/** Lines that fill a column, rather than short ones that each stand beside a line of the other: that is a list or a table. */
function isColumn(texts, box, others) {
  if (texts.length < 3) return true
  const fill = median(texts.map(widthOf)) / widthOf(box)
  const paired = texts.filter((t) => others.some((o) => Math.abs(o.y - t.y) < 1.5)).length / texts.length
  return widthOf(box) > 60 && (fill > 0.55 || paired < 0.5)
}

/** From the top down, and from the left where things are on one line: names side by side are never quite as high. */
function downward(items) {
  const y = (i) => (isText(i) ? i.y : i.y0)
  const rows = []
  for (const i of [...items].sort((a, b) => y(a) - y(b) || a.x0 - b.x0)) {
    const row = rows.at(-1)
    if (row && isText(i) && isText(row[0]) && i.y - row[0].y < Math.min(i.size, row[0].size) * 0.3) row.push(i)
    else rows.push([i])
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x0 - b.x0))
}

/** Parts of the page in the order they are read, each a list of things one below the other. */
export function ordered(items, body, depth = 0) {
  const down = downward(items)
  const gutter = depth < 4 ? gutterOf(items, body) : null
  if (!gutter) return down.length ? [down] : []
  const parts = []
  let columns = []
  let across = []
  const endColumns = () => {
    if (!columns.length) return
    const left = columns.filter((i) => i.x1 <= gutter.x)
    const right = columns.filter((i) => i.x0 >= gutter.x)
    // Only the short last lines of paragraphs, or a small picture: nothing is beside it here.
    if (!left.length || !right.length) {
      across.push(...columns)
      columns = []
      return
    }
    endAcross()
    parts.push(...ordered(left, body, depth + 1), ...ordered(right, body, depth + 1))
    columns = []
  }
  const endAcross = () => {
    if (across.length) parts.push(across)
    across = []
  }
  // A thing across both columns ends what is above it, and what is below it starts after it.
  const lines = down.filter((i) => gutter.over.has(i))
  let rest = down.filter((i) => !gutter.over.has(i))
  for (const line of lines) {
    const middle = (line.y0 + line.y1) / 2
    const above = rest.filter((i) => (i.y0 + i.y1) / 2 < middle)
    if (above.length) {
      rest = rest.filter((i) => !above.includes(i))
      columns = above
      endColumns()
    }
    across.push(line)
  }
  columns = rest
  endColumns()
  endAcross()
  return parts
}
