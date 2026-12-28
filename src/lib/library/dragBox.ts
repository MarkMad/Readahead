/** The sums of picking books by dragging a box around them (DragSelect.svelte), as in a file manager. */

export type Box = { left: number; top: number; right: number; bottom: number }
type Point = { x: number; y: number }

/** The box between two corners, whichever way it was drawn. */
export const boxBetween = (a: Point, b: Point): Box => ({
  left: Math.min(a.x, b.x),
  top: Math.min(a.y, b.y),
  right: Math.max(a.x, b.x),
  bottom: Math.max(a.y, b.y),
})

/** Whether any part of a book is in the box. */
export const touches = (box: Box, book: Box) =>
  box.left < book.right && box.right > book.left && box.top < book.bottom && box.bottom > book.top

/** 'only': just what is in the box. 'switch' (Ctrl): that goes in or out, the rest stays. 'add' (Shift): it is added. */
export type BoxMode = 'only' | 'switch' | 'add'

/** What is picked, when `before` was picked as the box was begun and `inside` is in it. */
export function pickedBy(mode: BoxMode, before: string[], inside: string[]): string[] {
  if (mode === 'only') return inside
  const had = new Set(before)
  const added = inside.filter((id) => !had.has(id))
  if (mode === 'add') return [...before, ...added]
  const boxed = new Set(inside)
  return [...before.filter((id) => !boxed.has(id)), ...added]
}

/** How far to scroll in a frame with the pointer at `y`: faster the further it is past an edge of what scrolls. */
export function scrollStep(y: number, top: number, bottom: number, edge = 36, most = 28): number {
  const past = y < top + edge ? y - (top + edge) : y > bottom - edge ? y - (bottom - edge) : 0
  return Math.sign(past) * Math.min(most, Math.ceil(Math.abs(past) / 5))
}
