// All pages, small, one under the other.

import { icon } from '../icons.js'

export function stripOf(api, t, session, onPick) {
  const { el } = api
  /** Which picture each page has. */
  const shown = new Map()
  const cells = new Map(
    session.pages.map((p) => {
      const paper = el('span', { class: 'paper' })
      const mark = el('span', { class: 'mark' })
      const cell = el('button', { class: 'leaf', 'aria-label': t.page(p.number), onclick: () => onPick(p) }, paper, el('span', { class: 'under' }, String(p.number), mark))
      return [p, { cell, paper, mark }]
    }),
  )
  const box = el('nav', { class: 'strip', 'aria-label': t.pages }, [...cells.values()].map((c) => c.cell))

  let current = null
  return {
    box,
    /** Show how far each page is. */
    update() {
      for (const [p, { cell, mark, paper }] of cells) {
        const how = p.raw ? session.howOf(p) : null
        const state = p.state === 'failed' ? 'failed' : how === 'skip' ? 'skip' : p.state === 'reading' ? 'reading' : p.state === 'queued' ? 'queued' : session.isUnsure(p) ? 'unsure' : p.touched ? 'touched' : ''
        const text = state === 'reading' ? `${Math.round(p.part * 100)}%` : { failed: '!', unsure: '?', queued: '…', touched: '✎' }[state] ?? ''
        if (cell.dataset.state !== state) {
          cell.dataset.state = state
          cell.title = t.states[state] ?? ''
        }
        if (mark.textContent !== text) mark.textContent = text
        const picture = p.raw && `${p.turn} ${p.raw.small ? p.raw.small.length : ''}`
        if (picture && shown.get(p) !== picture) {
          shown.set(p, picture)
          paper.style.aspectRatio = `${p.raw.width} / ${p.raw.height}`
          if (p.raw.small) paper.replaceChildren(el('img', { src: p.raw.small, alt: '' }))
        }
      }
    },
    show(p) {
      cells.get(current)?.cell.removeAttribute('aria-current')
      current = p
      const { cell } = cells.get(p)
      cell.setAttribute('aria-current', 'page')
      // Only the strip moves, and not the page around it.
      const [top, foot] = [cell.offsetTop - 40, cell.offsetTop + cell.offsetHeight + 40]
      if (top < box.scrollTop) box.scrollTop = top
      else if (foot > box.scrollTop + box.clientHeight) box.scrollTop = foot - box.clientHeight
    },
  }
}

export const stepIcons = (el, t, go) => [
  el('button', { class: 'ghost nav', title: t.before, 'aria-label': t.before, onclick: () => go(-1) }, icon('before')),
  el('button', { class: 'ghost nav', title: t.after, 'aria-label': t.after, onclick: () => go(1) }, icon('after')),
]
