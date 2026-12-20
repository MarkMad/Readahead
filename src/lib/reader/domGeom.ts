/** Shared DOM geometry and timing helpers for book iframes. */

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Bounding rect of a chapter document's iframe in window coordinates, or null if detached. */
export function frameRect(doc: Document): DOMRect | null {
  return doc.defaultView?.frameElement?.getBoundingClientRect() ?? null
}

/** Convert a point from chapter-iframe coordinates to window coordinates. */
export function toWindowPoint(doc: Document, x: number, y: number): { x: number; y: number } {
  const f = frameRect(doc)
  return { x: x + (f?.left ?? 0), y: y + (f?.top ?? 0) }
}

/** The box of one character of a text node, or null. */
export function charBoxAt(doc: Document, node: Node, offset: number): DOMRect | null {
  if (node.nodeType !== Node.TEXT_NODE || offset < 0 || offset >= (node.nodeValue?.length ?? 0)) return null
  const r = doc.createRange()
  r.setStart(node, offset)
  r.setEnd(node, offset + 1)
  const rects = r.getClientRects()
  return rects[rects.length - 1] ?? null
}

/** The box of the character at a caret position, or null if it isn't on a text line. */
export function caretBox(doc: Document, at: Range): DOMRect | null {
  const n = at.startContainer
  if (n.nodeType !== Node.TEXT_NODE) return null
  const len = n.nodeValue?.length ?? 0
  const o = at.startOffset
  const r = doc.createRange()
  if (o < len) {
    r.setStart(n, o)
    r.setEnd(n, o + 1)
  } else if (len) {
    r.setStart(n, o - 1)
    r.setEnd(n, o)
  } else return null
  return r.getClientRects()[0] ?? null
}

/** Whether a point (in the frame's own coordinates) is on a line of text. */
export function onText(doc: Document, x: number, y: number): boolean {
  const node = doc.caretRangeFromPoint(x, y)?.startContainer
  if (node?.nodeType !== Node.TEXT_NODE) return false
  const r = doc.createRange()
  r.selectNodeContents(node)
  return [...r.getClientRects()].some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
}
