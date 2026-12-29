// A rectangle over a page, to cut something out of it: drawn with the mouse or a finger, and then moved by its middle, its
// sides and its corners. All in points of the page.

const SIDES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const LEAST = 6

/**
 * `holder` is the element the page is in, `size` that of the page. `rect`: the one to start with, or null. `at(x, y)` gives
 * the box of what is there, for a press without a drag. `onChange` is told the rectangle each time.
 */
export function cropOver({ el }, t, { holder, size, rect: start, at, onChange }) {
  let rect = start ? { ...start } : null
  let drag = null
  const frame = el('div', { class: 'cut', hidden: true, tabindex: '0', role: 'group', 'aria-label': t.cutHelp }, SIDES.map((s) => el('i', { 'data-side': s })))
  const cover = el('div', { class: 'cover' }, frame)
  holder.append(cover)

  const within = (v, most) => Math.min(Math.max(v, 0), most)
  function show(tell = true) {
    frame.hidden = !rect
    if (rect)
      Object.assign(frame.style, {
        left: `${(rect.x0 / size.width) * 100}%`,
        top: `${(rect.y0 / size.height) * 100}%`,
        width: `${((rect.x1 - rect.x0) / size.width) * 100}%`,
        height: `${((rect.y1 - rect.y0) / size.height) * 100}%`,
      })
    if (tell) onChange(rect)
  }
  function pointOf(e) {
    const r = cover.getBoundingClientRect()
    return { x: within(((e.clientX - r.left) / r.width) * size.width, size.width), y: within(((e.clientY - r.top) / r.height) * size.height, size.height) }
  }

  cover.addEventListener('pointerdown', (e) => {
    if (e.button || drag) return
    e.preventDefault()
    cover.setPointerCapture(e.pointerId)
    const p = pointOf(e)
    const side = e.target.dataset?.side
    drag = { id: e.pointerId, from: p, was: rect && { ...rect }, side, moves: !side && e.target === frame, far: false }
  })
  cover.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag?.id) return
    const p = pointOf(e)
    const { from, was, side, moves } = drag
    // A finger is never quite still.
    const perPoint = cover.clientWidth / size.width
    if (!drag.far && Math.hypot(p.x - from.x, p.y - from.y) * perPoint < 5) return
    drag.far = true
    if (side) {
      rect = { ...was }
      if (side.includes('w')) rect.x0 = Math.min(p.x, was.x1 - LEAST)
      if (side.includes('e')) rect.x1 = Math.max(p.x, was.x0 + LEAST)
      if (side.includes('n')) rect.y0 = Math.min(p.y, was.y1 - LEAST)
      if (side.includes('s')) rect.y1 = Math.max(p.y, was.y0 + LEAST)
    } else if (moves) {
      const [w, h] = [was.x1 - was.x0, was.y1 - was.y0]
      const [x0, y0] = [within(was.x0 + p.x - from.x, size.width - w), within(was.y0 + p.y - from.y, size.height - h)]
      rect = { x0, y0, x1: x0 + w, y1: y0 + h }
    } else rect = { x0: Math.min(from.x, p.x), y0: Math.min(from.y, p.y), x1: Math.max(from.x, p.x), y1: Math.max(from.y, p.y) }
    show()
  })
  const end = (e) => {
    if (e.pointerId !== drag?.id) return
    const { far, from, was, side, moves } = drag
    drag = null
    if (e.type === 'pointercancel') rect = was
    else if (!far && !side && !moves) rect = at(from.x, from.y) ?? rect
    else if (rect && (rect.x1 - rect.x0 < LEAST || rect.y1 - rect.y0 < LEAST)) rect = was
    show()
    if (rect) frame.focus({ preventScroll: true })
  }
  cover.addEventListener('pointerup', end)
  cover.addEventListener('pointercancel', end)

  // With the keyboard: the arrows move it, and with Shift its far corner.
  frame.addEventListener('keydown', (e) => {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? []
    if (dx === undefined || e.ctrlKey || e.altKey || e.metaKey) return
    e.preventDefault()
    e.stopPropagation()
    if (e.shiftKey) {
      rect.x1 = within(Math.max(rect.x1 + dx, rect.x0 + LEAST), size.width)
      rect.y1 = within(Math.max(rect.y1 + dy, rect.y0 + LEAST), size.height)
    } else if (rect.x0 + dx >= 0 && rect.x1 + dx <= size.width && rect.y0 + dy >= 0 && rect.y1 + dy <= size.height) rect = { x0: rect.x0 + dx, x1: rect.x1 + dx, y0: rect.y0 + dy, y1: rect.y1 + dy }
    show()
  })
  show(false)

  return {
    get rect() {
      return rect && { ...rect }
    },
    set(next) {
      rect = next && { ...next }
      show()
    },
    close: () => cover.remove(),
  }
}

/** A rectangle without the empty edges of what is in it. `canvas` is the whole page, `scale` its pixels to a point. */
export function trimmed(canvas, rect, scale) {
  const [x, y] = [Math.floor(rect.x0 * scale), Math.floor(rect.y0 * scale)]
  const [w, h] = [Math.min(canvas.width - x, Math.ceil((rect.x1 - rect.x0) * scale)), Math.min(canvas.height - y, Math.ceil((rect.y1 - rect.y0) * scale))]
  if (w < 4 || h < 4) return rect
  const { data } = canvas.getContext('2d').getImageData(x, y, w, h)
  const grey = (i) => data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11
  // The paper is what most of the edge is like: a scan is not white.
  const edge = []
  for (let i = 0; i < w; i++) edge.push(grey(i * 4), grey(((h - 1) * w + i) * 4))
  for (let j = 0; j < h; j++) edge.push(grey(j * w * 4), grey((j * w + w - 1) * 4))
  const paper = edge.sort((a, b) => a - b)[edge.length >> 1]
  const [rows, columns] = [new Uint32Array(h), new Uint32Array(w)]
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++)
      if (Math.abs(grey((j * w + i) * 4) - paper) > 42) {
        rows[j]++
        columns[i]++
      }
  // One dot is dust.
  const first = (counts) => counts.findIndex((n) => n > 1)
  const last = (counts) => counts.findLastIndex((n) => n > 1)
  if (first(rows) < 0 || first(columns) < 0) return rect
  const room = 2
  return {
    x0: Math.max(rect.x0, (x + first(columns)) / scale - room),
    y0: Math.max(rect.y0, (y + first(rows)) / scale - room),
    x1: Math.min(rect.x1, (x + last(columns) + 1) / scale + room),
    y1: Math.min(rect.y1, (y + last(rows) + 1) / scale + room),
  }
}
