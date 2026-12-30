// Custom manual ordering for books and folders: floating-point positions so single drags only touch the moved item(s),
// keeping sync diffs minimal while rebalancing automatically if precision ever gets tight.

export interface Orderable {
  id: string
  sortOrder?: number | null
}

export interface OrderEntry {
  id: string
  sortOrder: number
}

const STEP = 1000
const MIN_GAP = 1e-6
const cleanZero = (n: number) => (n === 0 ? 0 : n)

/** Compare two items in custom order: explicitly ordered first (ascending), then unordered by `fallback`. */
export function compareCustomOrder<T extends Orderable>(a: T, b: T, fallback: (a: T, b: T) => number): number {
  const ao = a.sortOrder ?? null
  const bo = b.sortOrder ?? null
  if (ao !== null && bo !== null) return ao !== bo ? ao - bo : a.id.localeCompare(b.id)
  if (ao !== null) return -1
  if (bo !== null) return 1
  return fallback(a, b)
}

/** Whether dropping `movingIds` on `edge` of `targetId` would change the order of `items`. */
export function wouldReorder(
  items: readonly Orderable[],
  movingIds: readonly string[],
  targetId: string,
  edge: 'before' | 'after',
): boolean {
  const movingSet = new Set(movingIds)
  if (!movingSet.size || movingSet.has(targetId)) return false
  const moving = items.filter((x) => movingSet.has(x.id))
  if (!moving.length) return false
  const rest = items.filter((x) => !movingSet.has(x.id))
  const targetIndex = rest.findIndex((x) => x.id === targetId)
  if (targetIndex < 0) return false
  const insertAt = edge === 'before' ? targetIndex : targetIndex + 1
  const next = [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)]
  return !next.every((x, i) => x.id === items[i]?.id)
}

/**
 * Compute the minimal `sortOrder` updates needed to move `movingIds` before or after `targetId` within `items`
 * (which must already be in their current visual order).
 *
 * Returns an empty array when the drop is a no-op.
 */
export function reorderChanges(
  items: readonly Orderable[],
  movingIds: readonly string[],
  targetId: string,
  edge: 'before' | 'after',
): OrderEntry[] {
  const movingSet = new Set(movingIds)
  if (!movingSet.size || movingSet.has(targetId)) return []

  const moving = items.filter((x) => movingSet.has(x.id))
  if (!moving.length) return []

  const rest = items.filter((x) => !movingSet.has(x.id))
  const targetIndex = rest.findIndex((x) => x.id === targetId)
  if (targetIndex < 0) return []

  const insertAt = edge === 'before' ? targetIndex : targetIndex + 1
  const next = [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)]
  if (next.every((x, i) => x.id === items[i]?.id)) return []

  const prev = insertAt > 0 ? rest[insertAt - 1]! : null
  const after = insertAt < rest.length ? rest[insertAt]! : null
  const prevOrder = prev?.sortOrder ?? null
  const afterOrder = after?.sortOrder ?? null

  // Ordered items always sort before unordered (null) items, so if anything before `insertAt` is still null we must
  // assign positions across the list to keep the exact visual order.
  const hasUnorderedBefore = rest.slice(0, insertAt).some((x) => (x.sortOrder ?? null) === null)

  if (!hasUnorderedBefore) {
    if (prev === null && afterOrder !== null) {
      const first = afterOrder - STEP * moving.length
      return moving.map((item, i) => ({ id: item.id, sortOrder: cleanZero(first + STEP * i) }))
    }
    if (after === null && prevOrder !== null) {
      return moving.map((item, i) => ({ id: item.id, sortOrder: cleanZero(prevOrder + STEP * (i + 1)) }))
    }
    if (prevOrder !== null && afterOrder !== null) {
      const gap = (afterOrder - prevOrder) / (moving.length + 1)
      if (gap >= MIN_GAP) {
        return moving.map((item, i) => ({ id: item.id, sortOrder: cleanZero(prevOrder + gap * (i + 1)) }))
      }
    }
    if (prevOrder !== null && after !== null && afterOrder === null) {
      return moving.map((item, i) => ({ id: item.id, sortOrder: cleanZero(prevOrder + STEP * (i + 1)) }))
    }
  }

  return next.map((item, i) => ({ id: item.id, sortOrder: (i + 1) * STEP }))
}
