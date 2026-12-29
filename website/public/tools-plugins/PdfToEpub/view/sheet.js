// A page of the PDF as it looks, with a box over each part of it that was found.

import { icon } from '../icons.js'
import { cropOver, trimmed } from './crop.js'

const ZOOMS = [1, 1.5, 2.2, 3.2]

export function sheetOf(api, t, session, { onSelect }) {
  const { el } = api
  const picture = el('div', { class: 'picture' })
  const boxes = el('div', { class: 'boxes' })
  const holder = el('div', { class: 'holder' }, picture, boxes)
  const room = el('div', { class: 'room', tabindex: '-1' }, holder)
  let p = null
  let size = null
  let zoom = 0
  let drawn = ''
  let canvas = null
  let crop = null
  let closed = false

  async function draw() {
    if (!p || closed || !room.clientWidth) return
    const page = p
    const now = await session.sizeOf(page)
    if (page !== p || closed) return
    const held = session.held(page)
    const sameSize = size && size.width === now.width && size.height === now.height
    size = now
    // All of the width, but a small page is not blown up.
    const wide = Math.min(room.clientWidth - 24, size.width * 1.9) * ZOOMS[zoom]
    holder.style.width = `${Math.round(wide)}px`
    holder.style.aspectRatio = `${size.width} / ${size.height}`
    const scale = (wide * Math.min(devicePixelRatio, 2)) / size.width
    const key = [page.number, held.turn, held.tilt, scale.toFixed(3)].join(' ')
    if (key === drawn) return
    if (!drawn.startsWith(`${page.number} ${held.turn} `) || !sameSize) {
      picture.replaceChildren()
      canvas = null
    }
    drawn = key
    try {
      const made = await session.pdf.draw(page.number, { ...held, scale })
      // Another one was asked for since. (The same one is not drawn twice.)
      if (key !== drawn || closed) return
      canvas = made
      picture.replaceChildren(made)
    } catch (e) {
      if (key !== drawn || closed) return
      drawn = ''
      console.warn('The page could not be drawn:', e)
      picture.replaceChildren(el('p', { class: 'ra-empty' }, t.notDrawn))
    }
  }
  // Not at once: drawing changes the size of what is watched.
  const watcher = new ResizeObserver(() => requestAnimationFrame(draw))
  watcher.observe(room)

  let selected = null
  function mark() {
    if (!p?.raw) return boxes.replaceChildren()
    const { width, height } = p.raw
    boxes.replaceChildren(
      ...session
        .blocks(p)
        .filter((b) => !b.from && b.x0 !== undefined)
        // The small ones lie over the large ones.
        .sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))
        .map((b) =>
          el('button', {
            class: 'box',
            tabindex: '-1',
            'data-id': b.id,
            'data-kind': b.type,
            'aria-label': t.types[b.type] ?? '',
            'aria-pressed': String(b.id === selected),
            style: { left: `${(b.x0 / width) * 100}%`, top: `${(b.y0 / height) * 100}%`, width: `${((b.x1 - b.x0) / width) * 100}%`, height: `${((b.y1 - b.y0) / height) * 100}%` },
            onclick: () => onSelect(b.id),
          }),
        ),
    )
  }

  const zoomBy = (by) => {
    const next = Math.min(Math.max(zoom + by, 0), ZOOMS.length - 1)
    if (next === zoom) return
    // The middle stays in the middle.
    const [x, y] = [(room.scrollLeft + room.clientWidth / 2) / room.scrollWidth, (room.scrollTop + room.clientHeight / 2) / room.scrollHeight]
    zoom = next
    further.disabled = !zoom
    closer.disabled = zoom === ZOOMS.length - 1
    draw().catch(() => {})
    requestAnimationFrame(() => room.scrollTo(x * room.scrollWidth - room.clientWidth / 2, y * room.scrollHeight - room.clientHeight / 2))
  }
  const further = el('button', { class: 'ghost nav', title: t.further, 'aria-label': t.further, disabled: true, onclick: () => zoomBy(-1) }, icon('further'))
  const closer = el('button', { class: 'ghost nav', title: t.closer, 'aria-label': t.closer, onclick: () => zoomBy(1) }, icon('closer'))

  return {
    box: room,
    zooms: [further, closer],
    show(page) {
      if (page !== p) room.scrollTop = 0
      p = page
      draw()
      mark()
    },
    refresh() {
      draw()
      mark()
    },
    select(id, bring) {
      selected = id
      for (const b of boxes.children) b.setAttribute('aria-pressed', String(b.dataset.id === id))
      const box = [...boxes.children].find((b) => b.dataset.id === id)
      if (!bring || !box) return
      const [top, foot] = [holder.offsetTop + box.offsetTop - 30, holder.offsetTop + box.offsetTop + Math.min(box.offsetHeight, 200) + 30]
      if (top < room.scrollTop || foot > room.scrollTop + room.clientHeight) room.scrollTo({ top: Math.max(0, top - 40), behavior: 'smooth' })
    },
    /** Let the reader draw a rectangle, or change `rect`. */
    async crop(rect, onChange) {
      crop?.close()
      await draw()
      if (closed || !size) return
      room.classList.add('cutting')
      const at = (x, y) =>
        session
          .blocks(p)
          .filter((b) => !b.from && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)
          .map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 }))
          .at(-1)
      crop = cropOver(api, t, { holder, size, rect, at, onChange })
    },
    trim() {
      if (crop?.rect && canvas) crop.set(trimmed(canvas, crop.rect, canvas.width / size.width))
    },
    get rect() {
      return crop?.rect ?? null
    },
    endCrop() {
      crop?.close()
      crop = null
      room.classList.remove('cutting')
    },
    close() {
      closed = true
      watcher.disconnect()
    },
  }
}
