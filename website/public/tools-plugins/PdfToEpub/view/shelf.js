// The first page: the PDFs in the library, those that are begun before the others, and a way to add one.

import { icon } from '../icons.js'
import { faceOf, showCover } from './covers.js'

/** `session`: the PDF that is being read meanwhile, if there is one. */
export function openShelf(api, t, store, element, { books, session, onPick }) {
  const { el } = api
  const lately = (b) => b.lastReadAt ?? b.addedAt ?? 0
  const pdfs = books.filter((b) => b.format === 'pdf').sort((a, b) => lately(b) - lately(a))
  const isBegun = (b) => session?.book.id === b.id || !!store.begun(b.id)
  let closed = false

  // ---- Covers, each when it comes into sight
  const waiting = new Map()
  const watcher = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) {
        if (!isIntersecting) continue
        watcher.unobserve(target)
        showCover(api, target, waiting.get(target))
      }
    },
    { root: element, rootMargin: '400px' },
  )
  function coverOf(b) {
    const face = faceOf(api, b)
    waiting.set(face, b.id)
    watcher.observe(face)
    return face
  }

  // ---- The books
  /** How far one that is begun has got. */
  const drawn = new Map()
  function drawSoFar(b) {
    const scans = session?.book.id === b.id ? session.scans() : store.begun(b.id)?.scans
    const isPart = scans?.all > 0
    drawn.get(b.id).replaceChildren(
      el('span', {}, isPart ? t.scansDone(scans.read, scans.all) : t.begun),
      ...(isPart ? [el('i', { class: 'bar-of' }, el('b', { style: { width: `${(scans.read / scans.all) * 100}%` } }))] : []),
    )
  }
  const cardOf = (b) => {
    const more = isBegun(b) ? el('span', { class: 'so-far' }) : null
    if (more) {
      drawn.set(b.id, more)
      drawSoFar(b)
    }
    return el('button', { class: 'book', title: b.title, onclick: () => onPick(b) }, coverOf(b), el('span', {}, el('span', { class: 'name' }, b.title), b.author ? el('span', { class: 'by' }, b.author) : null, more))
  }
  const cards = new Map(pdfs.map((b) => [b, cardOf(b)]))

  // ---- Adding one
  const file = el('input', { type: 'file', accept: '.pdf,application/pdf', hidden: true, async onchange() {
    const [given] = file.files
    if (!given) return
    file.value = ''
    element.classList.add('busy')
    try {
      const { book } = await api.library.add(/\.pdf$/i.test(given.name) ? given.name : `${given.name}.pdf`, new Uint8Array(await given.arrayBuffer()))
      if (!closed) onPick(book)
    } catch (e) {
      console.warn('The PDF could not be added:', e)
      api.notice(t.notAdded)
    } finally {
      element.classList.remove('busy')
    }
  } })
  const add = () => file.click()

  // ---- The page
  const begun = pdfs.filter(isBegun)
  const others = pdfs.filter((b) => !isBegun(b))
  const newOne = el('button', { class: 'book', onclick: add }, el('span', { class: 'face new' }, icon('plus', 26)), el('span', {}, el('span', { class: 'name' }, t.addOne)))
  const going = el('section', { class: 'going' }, begun.map((b) => cards.get(b)))
  const titles = begun.length ? [el('h2', {}, t.goOnWith), el('h2', {}, t.yours)] : []
  const noneFound = el('p', { class: 'ra-quiet', role: 'status', hidden: true }, t.noneFound)

  const plain = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const find = el('input', { type: 'search', placeholder: t.find, 'aria-label': t.find, oninput() {
    const words = plain(find.value).split(/\s+/)
    const isIt = (b) => words.every((w) => plain(`${b.title} ${b.author}`).includes(w))
    for (const [b, card] of cards) card.hidden = !isIt(b)
    const isAny = (list) => list.some(isIt)
    going.hidden = !isAny(begun)
    if (titles.length) [titles[0].hidden, titles[1].hidden] = [!isAny(begun), !!find.value && !isAny(others)]
    newOne.hidden = !!find.value.trim()
    noneFound.hidden = isAny(pdfs)
  } })

  element.classList.add('start')
  if (pdfs.length) {
    element.replaceChildren(
      ...[
        el('header', { class: 'over' }, el('p', {}, t.pick), pdfs.length > 5 ? el('label', { class: 'find' }, icon('search', 16), find) : null),
        noneFound,
        titles[0],
        begun.length ? going : null,
        titles[1],
        el('section', { class: 'shelf' }, newOne, others.map((b) => cards.get(b))),
        file,
      ].filter(Boolean),
    )
  } else {
    element.replaceChildren(el('div', { class: 'none' }, icon('book', 44), el('p', {}, t.noPdfs), el('button', { class: 'ra-main', onclick: add }, icon('plus', 16), t.addOne)), file)
  }
  // Its scans go on being read while the reader looks at this page.
  const stop = session && drawn.has(session.book.id) ? session.listen((what) => what === 'scan' && drawSoFar(session.book)) : null

  return {
    close() {
      closed = true
      stop?.()
      watcher.disconnect()
      element.classList.remove('busy')
    },
  }
}
