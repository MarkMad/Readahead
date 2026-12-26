// Where everything stands: the room, the bookcases along its long wall, and each book's place on their shelves. Only
// numbers, in metres. x runs along that wall, y up from the floor, and z out of the wall into the room.
import { clamp } from './math.js'

/** A bookcase. `inner`: from side to side within it. `row`: the room over a shelf. */
export const CASE = { inner: 1.12, side: 0.034, depth: 0.28, rows: 5, row: 0.33, board: 0.036, base: 0.1, crown: 0.07 }
export const WIDE = CASE.inner + 2 * CASE.side
/** From one shelf to the next. */
export const PITCH = CASE.row + CASE.board
export const TALL = CASE.base + CASE.rows * PITCH + CASE.board + CASE.crown
export const ROOM = { high: 2.72, deep: 5.2, edge: 0.35 }
/** How wide the fireplace and a window are, with the wall beside them. */
export const FIRE = 2.1
export const WINDOW = 1.56

/** The top of a shelf's board: row 0 is the highest. */
export const shelfY = (row) => CASE.base + CASE.board + (CASE.rows - 1 - row) * PITCH

/** A number from 0 to 1 that is always the same for the same words. */
export function chance(words, salt = 0) {
  let h = 2166136261 ^ salt
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

/** The long wall, from left to right: bookcases, the fireplace between them, and a window after every few. */
export function wallOf(howMany) {
  const wall = { cases: [], windows: [], fire: 0, from: 0, to: 0 }
  let x = ROOM.edge
  const put = (wide) => ((x += wide), x - wide / 2)
  const before = Math.min(2, Math.ceil(howMany / 2))
  for (let i = 0; i < before; i++) wall.cases.push(put(WIDE))
  wall.fire = put(FIRE)
  for (let i = before; i < howMany; i++) {
    if (i > before && (i - before) % 3 === 0) wall.windows.push(put(WINDOW))
    wall.cases.push(put(WIDE))
  }
  wall.windows.push(put(WINDOW))
  wall.to = x + ROOM.edge
  return wall
}

/**
 * How big a book is: thick with many pages, and shaped as its cover (`shape`: its width by its height). t: from cover to
 * cover, h: from foot to head, d: from the spine to the edge of the pages.
 */
export function sizeOf(book, shape = 0.67) {
  const pages = book.totalPages
  const t = pages ? clamp(0.012 + Math.sqrt(pages) * 0.00135, 0.017, 0.06) : 0.022 + chance(book.id, 1) * 0.02
  let h = 0.235 + chance(book.id, 2) * 0.05
  let d = h * clamp(shape, 0.5, 1.6)
  if (d > 0.225) {
    h *= 0.225 / d
    d = 0.225
  }
  return { t, h, d }
}

/** Room between two groups on a shelf, and around a book that shows its cover. */
const APART = 0.055
const AROUND = 0.014
const MARGIN = 0.01
/** A name plate: its width and its height. */
export const PLATE = [0.2, 0.03]

const widthOf = (b, front) => (front ? b.size.d + AROUND : b.size.t + 0.0007)

/** Fill shelves with the groups, one after the other. `fronts`: the books that show their cover. */
function fill(groups, fronts) {
  const rows = []
  let row
  const next = () => rows.push((row = { items: [], width: MARGIN, plates: [] }))
  const put = (book, front, before = 0) => {
    row.items.push({ book, front, at: row.width + before })
    row.width += before + widthOf(book, front)
  }
  for (const group of groups) {
    if (!group.books.length) continue
    const whole = group.books.reduce((sum, b) => sum + widthOf(b, fronts.has(b.id)), 0)
    // A small group shares a shelf with the one before it. A larger one begins a shelf of its own.
    const shares = row?.items.length && row.width + APART + Math.max(whole, PLATE[0]) <= CASE.inner - MARGIN
    if (!shares) next()
    let before = shares ? APART : 0
    row.plates.push({ name: group.name, at: row.items.length, group })
    for (const book of group.books) {
      const front = fronts.has(book.id)
      if (row.items.length && row.width + before + widthOf(book, front) > CASE.inner - MARGIN) {
        next()
        before = 0
      }
      put(book, front, before)
      before = 0
    }
    // No narrower than its plate, or the next one would be over it.
    if (row.plates.at(-1)?.group === group) row.width = Math.max(row.width, row.items[row.plates.at(-1).at].at + PLATE[0])
  }
  return rows
}

/**
 * Put the groups on shelves. A group is { name, books: [{ id, size, rank }] }: the lower a book's `rank`, the sooner it is
 * one of those that show their cover. As many do as there is room for: a few books make a display over two or more cases,
 * and many stand spine by spine. `onTable`: the id of a book that lies beside the armchair instead.
 */
export function plan(groups, onTable) {
  const all = groups.flatMap((g) => g.books)
  groups = groups.map((g) => ({ ...g, books: g.books.filter((b) => b.id !== onTable) }))
  const byRank = all.filter((b) => b.id !== onTable).sort((a, b) => a.rank - b.rank).map((b) => b.id)
  const casesFor = (fronts) => Math.max(2, Math.ceil(fill(groups, fronts).length / CASE.rows))
  const cases = Math.max(casesFor(new Set()), Math.min(3, casesFor(new Set(byRank))))
  let [least, most] = [0, byRank.length]
  while (least < most) {
    const middle = Math.ceil((least + most) / 2)
    if (fill(groups, new Set(byRank.slice(0, middle))).length <= cases * CASE.rows) least = middle
    else most = middle - 1
  }
  const rows = fill(groups, new Set(byRank.slice(0, least)))
  const wall = wallOf(cases)

  const places = new Map()
  const plates = []
  const props = []
  const starts = new Map()
  // The shelves are shared out evenly over the cases, from the top down.
  let used = 0
  for (let c = 0; c < cases; c++) {
    const here = Math.floor(rows.length / cases) + (c < rows.length % cases ? 1 : 0)
    for (let r = 0; r < CASE.rows; r++) {
      const [middle, y, n] = [wall.cases[c], shelfY(r), c * CASE.rows + r]
      const left = middle - CASE.inner / 2
      if (r >= here) props.push(...emptyShelf(n, left, y, r).map((p) => ({ ...p, case: c })))
      else shelve(rows[used++], { c, r, n, middle, left, y })
    }
  }
  return { cases, wall, places, plates, props, starts }

  function shelve(row, { c, r, n, middle, left, y }) {
    const fronts = row.items.filter((i) => i.front).length
    const spare = CASE.inner - MARGIN - row.width
    // What room is left goes around the covers.
    const pad = fronts ? Math.min(0.034, spare / (fronts * 2)) : 0
    let moved = fronts === row.items.length ? Math.max(0, (spare - pad * fronts * 2) / 2) : 0
    row.items.forEach((item, i) => {
      const { book, front, at } = item
      const { t, h, d } = book.size
      if (front) moved += pad
      let x = left + at + moved + (front ? (d + AROUND) / 2 : t / 2)
      let lean = 0
      // The last of a row of spines leans on the others when nothing holds it.
      const before = row.items[i - 1]
      if (!front && i === row.items.length - 1 && i > 1 && !before.front && before.book.size.h > h * 0.97 && spare - pad * fronts * 2 > h * 0.2 + 0.03) {
        lean = 0.12 + chance(book.id, 3) * 0.07
        x += h * Math.sin(lean) * 0.5 + (t * Math.cos(lean) - t) / 2
      }
      const back = front ? 0.12 : 0
      places.set(book.id, {
        x,
        y: y + (front ? (h * Math.cos(back)) / 2 : (h * Math.cos(lean)) / 2 + (t * Math.sin(lean)) / 2) + 0.0006,
        z: front ? 0.17 : CASE.depth - 0.024 - chance(book.id, 4) * 0.008 - d / 2,
        lean,
        back,
        front,
        row: r,
        case: c,
        middle,
      })
      if (front) moved += pad
      item.x = x
    })
    for (const { name, at, group } of row.plates) {
      const first = row.items[at]
      const start = first.x - (first.front ? first.book.size.d : first.book.size.t) / 2
      plates.push({ name, x: Math.min(start, left + CASE.inner - PLATE[0]) + PLATE[0] / 2, y: y - CASE.board / 2, middle })
      starts.set(group.name, { case: c, row: r, x: middle, y })
    }
    const end = row.width + moved + pad
    if (CASE.inner - end > 0.2 && chance(`${n}`, 7) < 0.75) props.push({ ...propAt(n, left + (end + CASE.inner) / 2 + 0.02, y), case: c })
  }
}

const KINDS = ['plant', 'vase', 'globe', 'pots', 'pile']
const propAt = (n, x, y) => ({ kind: KINDS[Math.floor(chance(`${n}`, 11) * KINDS.length)], x, y, seed: n * 7 })
/** What stands on a shelf without books: baskets on the low ones, and a few things on the others. */
function emptyShelf(n, left, y, row) {
  if (row >= 3) return [0.27, 0.73].map((part, i) => ({ kind: 'basket', x: left + CASE.inner * part, y, seed: n * 7 + i }))
  const first = Math.floor(chance(`${n}`, 5) * KINDS.length)
  return [0.22, 0.74].map((part, i) => ({ kind: KINDS[(first + i * 2) % KINDS.length], x: left + CASE.inner * (part + chance(`${n}`, 20 + i) * 0.08), y, seed: n * 7 + i }))
}
