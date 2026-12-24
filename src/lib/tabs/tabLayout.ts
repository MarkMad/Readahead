/**
 * How the books on screen share it. A layout is named for what it is: 'x12' is two columns, the first whole and the second
 * with two books one above the other; 'y12' is the same in rows. The sizes are parts of the whole, from 0 to 1.
 */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}
/** The columns (or rows), then for each of them the books in it. */
export type Sizes = number[][]

/** The layouts there are for so many books. */
export const LAYOUTS: Record<number, readonly string[]> = {
  1: ['x1'],
  2: ['x11', 'y11'],
  3: ['x12', 'x21', 'y12', 'y21', 'x111', 'y111'],
  4: ['y22', 'x13', 'x31', 'y13', 'x1111', 'y1111'],
}

export type Shape = 'wide' | 'tall' | 'narrow'
/** Side by side, a book is at least 340 wide; with less room they go one under another, unless another layout is picked. */
export const shapeOf = (width: number, height: number): Shape => (width < 680 ? 'narrow' : width < height ? 'tall' : 'wide')
/** The layouts until others are picked. */
export const USUAL: Record<Shape, Record<number, string>> = {
  wide: { 2: 'x11', 3: 'x12', 4: 'y22' },
  tall: { 2: 'y11', 3: 'x12', 4: 'y22' },
  narrow: { 2: 'y11', 3: 'y111', 4: 'y1111' },
}

const groupsOf = (id: string) => [...id.slice(1)].map(Number)
export const countOf = (id: string) => groupsOf(id).reduce((sum, n) => sum + n, 0)
const dirOf = (id: string) => id[0] as 'x' | 'y'
const other = (dir: 'x' | 'y') => (dir === 'x' ? 'y' : 'x')

/** Everything as large as the next. */
export const even = (id: string): Sizes => [groupsOf(id).length, ...groupsOf(id)].map((n) => Array.from({ length: n }, () => 1 / n))

/** The least a book gets, of the width or the height. */
const LEAST = 0.15

/** What was saved, if it is sizes for this layout. */
export function mendSizes(id: string, saved: unknown): Sizes {
  const usual = even(id)
  const good =
    Array.isArray(saved) &&
    saved.length === usual.length &&
    usual.every((list, i) => {
      const of: unknown = saved[i]
      return (
        Array.isArray(of) &&
        of.length === list.length &&
        of.every((n) => typeof n === 'number' && n >= LEAST - 0.001) &&
        Math.abs(of.reduce((sum: number, n: number) => sum + n, 0) - 1) < 0.001
      )
    })
  return good ? (saved as Sizes) : usual
}

/** Where each part starts, and the end of the last. */
const edges = (list: number[]) => [...list.map((_, i) => list.slice(0, i).reduce((sum, n) => sum + n, 0)), 1]

/** Where the books go, in the order of the panes. */
export function boxes(id: string, sizes: Sizes): Box[] {
  const main = edges(sizes[0]!)
  return groupsOf(id).flatMap((count, g) => {
    const sub = edges(sizes[g + 1]!)
    return Array.from({ length: count }, (_, i) => {
      const [a, wide, b, long] = [main[g]!, main[g + 1]! - main[g]!, sub[i]!, sub[i + 1]! - sub[i]!]
      return dirOf(id) === 'x' ? { x: a, y: b, width: wide, height: long } : { x: b, y: a, width: long, height: wide }
    })
  })
}

/** A line between two parts: number `i` of a list of the sizes. */
export interface Line {
  list: number
  i: number
  /** It is moved across or down. */
  moves: 'x' | 'y'
  at: number
  /** How far it reaches, the other way. */
  from: number
  to: number
}
export function lines(id: string, sizes: Sizes): Line[] {
  const main = edges(sizes[0]!)
  const between = (list: number, moves: 'x' | 'y', from: number, to: number) =>
    edges(sizes[list]!).slice(1, -1).map((at, i): Line => ({ list, i, moves, at, from, to }))
  return [...between(0, dirOf(id), 0, 1), ...groupsOf(id).flatMap((_, g) => between(g + 1, other(dirOf(id)), main[g]!, main[g + 1]!))]
}
/** Where a line may go: neither of the two beside it gets too small. */
export function reach(sizes: Sizes, line: Pick<Line, 'list' | 'i'>, to: number): number {
  const at = edges(sizes[line.list]!)
  return Math.min(at[line.i + 2]! - LEAST, Math.max(at[line.i]! + LEAST, to))
}
export function moveLine(sizes: Sizes, line: Pick<Line, 'list' | 'i'>, to: number): Sizes {
  const at = edges(sizes[line.list]!)
  const place = reach(sizes, line, to)
  return sizes.map((list, n) =>
    n === line.list ? list.map((size, i) => (i === line.i ? place - at[i]! : i === line.i + 1 ? at[i + 1]! - place : size)) : list,
  )
}

/** Which way the books before and after number `at` are from it. */
export function axisOf(id: string, at: number): 'x' | 'y' {
  let past = 0
  const count = groupsOf(id).find((n) => at < (past += n)) ?? 1
  return count > 1 ? other(dirOf(id)) : dirOf(id)
}
