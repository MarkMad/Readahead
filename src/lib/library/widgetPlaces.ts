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

/** Without gaps ("Close gaps automatically"): each in the first place there is room for it, in the order of `keys`. */
export const pack = (keys: string[], sizes: Sizes, columns: number) => layOut(keys, sizes, columns, {})

/** The order that packs `key` nearest to `to`, with the others in theirs. The one it has now, if none is nearer. */
export function packNear(key: string, to: Spot, keys: string[], sizes: Sizes, columns: number): string[] {
  const others = keys.filter((k) => k !== key)
  const away = (order: string[]) => {
    const [column, row] = pack(order, sizes, columns)[key]!
    return Math.hypot(column - to[0], row - to[1])
  }
  let best = keys
  let least = away(keys)
  for (let i = 0; i <= others.length; i++) {
    const order = [...others.slice(0, i), key, ...others.slice(i)]
    const far = away(order)
    if (far < least) [best, least] = [order, far]
  }
  return best
}

/** As one reads them: by rows, then across. */
export const readingOrder = (spots: Spots) => Object.keys(spots).sort((a, b) => spots[a]![1] - spots[b]![1] || spots[a]![0] - spots[b]![0])
