/** Where the widgets are in the grid at the top of the library. Each has a place of its own, so there can be gaps, and
 *  one that is moved takes the place it is let go on: only what is in its way moves aside. */

export type Spot = [column: number, row: number]
type Size = [columns: number, rows: number]
export type Spots = Record<string, Spot>
export type Sizes = Record<string, Size>

const meet = (a: Spot, [aw, ah]: Size, b: Spot, [bw, bh]: Size) => a[0] < b[0] + bw && b[0] < a[0] + aw && a[1] < b[1] + bh && b[1] < a[1] + ah
const isFree = (at: Spot, size: Size, placed: Spots, sizes: Sizes) => Object.entries(placed).every(([k, spot]) => !meet(at, size, spot, sizes[k]!))
const bottom = (placed: Spots, sizes: Sizes) => Math.max(0, ...Object.entries(placed).map(([k, [, row]]) => row + sizes[k]![1]))

/** The free place that is nearest to `from`, without adding a row unless there is no other. */
function nearest(from: Spot, size: Size, placed: Spots, sizes: Sizes, columns: number, rows: number): Spot {
  let best: Spot | null = null
  let far = Infinity
  for (let row = 0; row + size[1] <= rows; row++)
    for (let column = 0; column + size[0] <= columns; column++) {
      const away = Math.abs(column - from[0]) + Math.abs(row - from[1])
      if (away < far && isFree([column, row], size, placed, sizes)) [best, far] = [[column, row], away]
    }
  return best ?? nearest(from, size, placed, sizes, columns, Math.max(rows, bottom(placed, sizes)) + size[1])
}

/** Without the rows that nothing is on. */
export function closeRows(placed: Spots, sizes: Sizes): Spots {
  const used = new Set(Object.entries(placed).flatMap(([k, [, row]]) => Array.from({ length: sizes[k]![1] }, (_, i) => row + i)))
  const above = (row: number) => Array.from({ length: row }, (_, i) => i).filter((i) => !used.has(i)).length
  return Object.fromEntries(Object.entries(placed).map(([k, [column, row]]) => [k, [column, row - above(row)]]))
}

/** The place of each of `keys`: the one it was given, or else the first with room for it, from the top. */
export function layOut(keys: string[], sizes: Sizes, columns: number, given: Spots): Spots {
  const placed: Spots = {}
  for (const k of keys) {
    const at = given[k]
    if (at && at[0] + sizes[k]![0] <= columns && isFree(at, sizes[k]!, placed, sizes)) placed[k] = at
  }
  for (const k of keys) {
    for (let i = 0; !placed[k]; i++) {
      const at: Spot = [i % columns, Math.floor(i / columns)]
      if (at[0] + sizes[k]![0] <= columns && isFree(at, sizes[k]!, placed, sizes)) placed[k] = at
    }
  }
  return closeRows(placed, sizes)
}

/** `key` at `to`, or right beside it if it just fits there. The others stay where they are in `from`; the ones in its way
 *  go to the nearest place that is free, which may be the one it left. */
export function moveTo(key: string, to: Spot, from: Spots, sizes: Sizes, columns: number): Spots {
  const size = sizes[key]!
  const { [key]: _, ...others } = from
  const inside = (column: number) => Math.min(Math.max(column, 0), columns - size[0])
  const row = Math.min(Math.max(to[1], 0), bottom(others, sizes))
  const beside = [0, -1, 1].map((by): Spot => [inside(to[0] + by), row])
  const at = beside.find((s) => isFree(s, size, others, sizes)) ?? beside[0]!
  const placed: Spots = { [key]: at }
  const inWay = Object.keys(others).filter((k) => meet(at, size, others[k]!, sizes[k]!))
  for (const k of Object.keys(others)) if (!inWay.includes(k)) placed[k] = others[k]!
  const rows = Math.max(bottom(from, sizes), row + size[1])
  for (const k of inWay) placed[k] = nearest(others[k]!, sizes[k]!, placed, sizes, columns, rows)
  return placed
}

/** As one reads them: by rows, then across. */
export const readingOrder = (spots: Spots) => Object.keys(spots).sort((a, b) => spots[a]![1] - spots[b]![1] || spots[a]![0] - spots[b]![0])

// ---- "Close gaps automatically"

/** Every one slid to the left and then up, as far as nothing is in its way: they close up towards the upper left corner,
 *  and the lines they were put in stay lines. */
export function settle(from: Spots, sizes: Sizes): Spots {
  const placed = { ...from }
  const slide = (key: string, across: number, down: number) => {
    const { [key]: at, ...others } = placed
    const to: Spot = [at![0] - across, at![1] - down]
    if (to[0] < 0 || to[1] < 0 || !isFree(to, sizes[key]!, others, sizes)) return false
    placed[key] = to
    return true
  }
  for (let moved = true; moved; ) {
    moved = false
    for (const key of readingOrder(placed)) while (slide(key, 1, 0) || slide(key, 0, 1)) moved = true
  }
  return placed
}

/** `key` put in at `at`: the ones there and after them move along to the right, and one the line has no room for any more
 *  goes to a free place below. Null in the middle of another. */
export function pushIn(key: string, at: Spot, from: Spots, sizes: Sizes, columns: number): Spots | null {
  const size = sizes[key]!
  const placed: Spots = { [key]: at }
  const others = Object.keys(from).filter((k) => k !== key).sort((a, b) => from[a]![0] - from[b]![0] || from[a]![1] - from[b]![1])
  if (others.some((k) => from[k]![0] < at[0] && meet(at, size, from[k]!, sizes[k]!))) return null
  const left: string[] = []
  for (const k of others) {
    let [column, row] = from[k]!
    while (column + sizes[k]![0] <= columns && !isFree([column, row], sizes[k]!, placed, sizes)) column++
    if (column + sizes[k]![0] <= columns) placed[k] = [column, row]
    else left.push(k)
  }
  for (const k of left) placed[k] = nearest([0, from[k]![1] + 1], sizes[k]!, placed, sizes, columns, bottom(placed, sizes))
  return placed
}

/** Closed up with `key` as near to `to` as it can be, first of all in that row: between two others, or at the end of a line.
 *  Of two such, the one that moves the others less. */
export function settleNear(key: string, to: Spot, from: Spots, sizes: Sizes, columns: number): Spots {
  const { [key]: _, ...rest } = from
  const others = settle(rest, sizes)
  const row = Math.min(Math.max(to[1], 0), bottom(others, sizes))
  const cost = (spots: Spots) => {
    const away = Math.abs(spots[key]![1] - row) * 100 + Math.abs(spots[key]![0] - to[0])
    const moves = Object.keys(others).reduce((n, k) => n + Math.abs(spots[k]![0] - from[k]![0]) + Math.abs(spots[k]![1] - from[k]![1]), 0)
    return away + moves / 10_000
  }
  let best = settle(from, sizes)
  let least = cost(best)
  // Where another begins or ends: from anywhere else it would slide there.
  const edges = new Set([0, ...Object.entries(others).flatMap(([k, [column]]) => [column, column + sizes[k]![0]])])
  for (let r = 0; r <= bottom(others, sizes); r++)
    for (const column of edges) {
      const put = column + sizes[key]![0] <= columns && pushIn(key, [column, r], others, sizes, columns)
      if (!put) continue
      const next = settle(put, sizes)
      const far = cost(next)
      if (far < least) [best, least] = [next, far]
    }
  return best
}

/** Closed up with `key` one place further that way, or null if there is none. */
export function settleBeside(key: string, [across, down]: Spot, from: Spots, sizes: Sizes, columns: number): Spots | null {
  const [column, row] = from[key]!
  for (let n = 1; n <= (down ? 1 : columns); n++) {
    const next = settleNear(key, [column + across * n, row + down * n], from, sizes, columns)
    const [c, r] = next[key]!
    if (down ? (r - row) * down > 0 : r === row && (c - column) * across > 0) return next
  }
  return null
}
