// Library shelf view: pick any supported book to translate, resume/view an active translation, or manage offline models.

import { SUPPORTED_FORMATS } from '../book/translate.js'
import { icon } from '../icons.js'
import { faceOf, showCover } from './covers.js'

export function openShelf(api, t, element, { books, job, onPick, onOpenJob, onModels }) {
  const { el } = api
  const recent = (b) => b.lastReadAt ?? b.addedAt ?? 0
  const supported = books.filter((b) => SUPPORTED_FORMATS.includes(String(b.format ?? '').toLowerCase())).sort((a, b) => recent(b) - recent(a))

  const waiting = new Map()
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue
        watcher.unobserve(target)
        showCover(api, target, waiting.get(target))
      }
    },
    { root: element, rootMargin: '400px' },
  )

  const coverOf = (b) => {
    const face = faceOf(api, b)
    waiting.set(face, b.id)
    watcher.observe(face)
    return face
  }

  const cardOf = (b) =>
    el(
      'button',
      { class: 'bt-book', title: b.title, onclick: () => onPick(b) },
      coverOf(b),
      el('span', {}, el('span', { class: 'bt-name' }, b.title), b.author ? el('span', { class: 'bt-by' }, b.author) : null, el('span', { class: 'bt-fmt' }, b.format)),
    )

  const cards = new Map(supported.map((b) => [b, cardOf(b)]))

  // Active background translation card (if translating, paused, or ready to save)
  let unlistenJob = null
  let activeSection = null
  if (job && ['loading', 'translating', 'paused', 'ready'].includes(job.state)) {
    const statusText = el('span')
    const barFill = el('b')
    const updateActive = () => {
      const pct = job.total ? Math.round((job.done / job.total) * 100) : 0
      barFill.style.width = `${pct}%`
      statusText.textContent =
        job.state === 'ready'
          ? t.readyToSave
          : job.state === 'paused'
            ? `${t.paused} · ${pct}%`
            : `${job.from.toUpperCase()} → ${job.to.toUpperCase()} · ${pct}%`
    }
    updateActive()
    unlistenJob = job.listen(updateActive)
    const activeCard = el(
      'button',
      { class: 'bt-book', onclick: () => onOpenJob() },
      coverOf(job.book),
      el(
        'span',
        {},
        el('span', { class: 'bt-name' }, job.book.title),
        job.book.author ? el('span', { class: 'bt-by' }, job.book.author) : null,
        el('span', { class: 'bt-so-far' }, statusText, el('i', { class: 'bt-bar' }, barFill)),
      ),
    )
    activeSection = el('section', { class: 'bt-active' }, activeCard)
  }

  const modelsBtn = el('button', { class: 'bt-btn-ico', onclick: onModels }, icon('globe', 16), t.models)
  const noneFound = el('p', { class: 'ra-quiet', role: 'status', hidden: true }, t.noneFound)

  const normalize = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const search = el('input', {
    type: 'search',
    placeholder: t.findBook,
    'aria-label': t.findBook,
    oninput() {
      const terms = normalize(search.value).split(/\s+/).filter(Boolean)
      let visible = 0
      for (const [b, card] of cards) {
        const match = terms.every((w) => normalize(`${b.title} ${b.author}`).includes(w))
        card.hidden = !match
        if (match) visible++
      }
      noneFound.hidden = visible > 0
    },
  })

  element.classList.add('bt-start')
  if (supported.length) {
    element.replaceChildren(
      ...[
        el(
          'header',
          { class: 'bt-head' },
          el('p', {}, t.pickPrompt),
          el('div', { class: 'bt-head-actions' }, supported.length > 5 ? el('label', { class: 'bt-find' }, icon('search', 16), search) : null, modelsBtn),
        ),
        activeSection ? el('h2', {}, t.activeJob) : null,
        activeSection,
        activeSection ? el('h2', {}, t.yourBooks) : null,
        noneFound,
        el('section', { class: 'bt-shelf' }, ...cards.values()),
      ].filter(Boolean),
    )
  } else {
    element.replaceChildren(
      el(
        'div',
        { class: 'ra-empty' },
        icon('translate', 42),
        el('p', {}, t.noBooks),
        modelsBtn,
      ),
    )
  }

  return {
    close() {
      unlistenJob?.()
      watcher.disconnect()
    },
  }
}
