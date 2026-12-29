// Boxes on a page, in points from its top left corner: { x0, y0, x1, y1 }.

export const widthOf = (b) => b.x1 - b.x0
export const heightOf = (b) => b.y1 - b.y0
export const areaOf = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)

/** The smallest box around all of them. */
export function around(boxes) {
  const all = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const b of boxes) {
    if (b.x0 < all.x0) all.x0 = b.x0
    if (b.y0 < all.y0) all.y0 = b.y0
    if (b.x1 > all.x1) all.x1 = b.x1
    if (b.y1 > all.y1) all.y1 = b.y1
  }
  return all
}

/** How far two boxes overlap sideways, and up and down; below 0, how far they are apart. */
export const overlapX = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
export const overlapY = (a, b) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)

export const touches = (a, b, near = 0) => overlapX(a, b) >= -near && overlapY(a, b) >= -near
export const shared = (a, b) => Math.max(0, overlapX(a, b)) * Math.max(0, overlapY(a, b))
/** How much of `a` is in `b`, up to 1. */
export const shareIn = (a, b) => shared(a, b) / Math.max(areaOf(a), 1e-6)
export const grown = (b, by) => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by })
export const cut = (b, to) => ({ x0: Math.max(b.x0, to.x0), y0: Math.max(b.y0, to.y0), x1: Math.min(b.x1, to.x1), y1: Math.min(b.y1, to.y1) })
export const boxOf = ({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })
export const isIn = (x, y, b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1

/** Put boxes together that touch or are at most `near` apart. Gives back lists of them. */
export function clustered(boxes, near) {
  const groups = []
  for (const box of [...boxes].sort((a, b) => a.y0 - b.y0)) {
    const met = groups.filter((g) => touches(g.box, box, near))
    const joined = { box: around([box, ...met.map((g) => g.box)]), of: [...met.flatMap((g) => g.of), box] }
    for (const g of met) groups.splice(groups.indexOf(g), 1)
    groups.push(joined)
  }
  // A group that grew may touch another by now.
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length; j++)
      if (touches(groups[i].box, groups[j].box, near)) {
        groups[i] = { box: around([groups[i].box, groups[j].box]), of: [...groups[i].of, ...groups[j].of] }
        groups.splice(j, 1)
        j = i
      }
  return groups
}

export const median = (list, otherwise = 0) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : otherwise)

/** The value with the most weight, of [value, weight]. */
export function heaviest(pairs) {
  const sums = new Map()
  for (const [value, weight] of pairs) sums.set(value, (sums.get(value) ?? 0) + weight)
  let best
  for (const [value, weight] of sums) if (best === undefined || weight > sums.get(best)) best = value
  return best
}
