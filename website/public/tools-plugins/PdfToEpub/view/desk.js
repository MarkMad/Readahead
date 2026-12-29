// Where a PDF is made into a book: its pages at the side, one of them as it looks, and what it becomes.

import { icon } from '../icons.js'
import { LANGUAGES } from '../ocr/languages.js'
import { shareIn } from '../read/box.js'
import { withBlock } from '../session.js'
import { soFar } from './progress.js'
import { sheetOf } from './sheet.js'
import { stepIcons, stripOf } from './strip.js'
import { textPane } from './text.js'

export function openDesk(api, t, session, element, { onBack, onMake }) {
  const { el, app } = api
  const total = session.pages.length
  let p = session.pages[session.at ?? 0]
  let closed = false
  let cutting = null

  // ---- The three parts
  function select(id, bring) {
    sheet.select(id, bring !== false)
    text.select(id, bring !== undefined ? bring : true)
  }
  const strip = stripOf(api, t, session, (page) => {
    go(page)
    tab('page')
  })
  const sheet = sheetOf(api, t, session, {
    onSelect(id) {
      sheet.select(id)
      text.select(id, true)
    },
  })
  const text = textPane(api, t, session, {
    onSelect: select,
    onAdjust: (b) => startCut(b),
    onCover(b) {
      const { x0, y0, x1, y1 } = b
      session.about.cover = { page: b.from ?? b.page, x0, y0, x1, y1 }
      session.save()
      api.notice(t.isCover)
    },
  })

  function go(page) {
    if (cutting) endCut()
    text.save()
    p = page
    session.at = p.number - 1
    if (p.state === 'queued') session.first(p)
    number.value = p.number
    strip.show(p)
    sheet.show(p)
    text.show(p)
    drawPageTools()
  }
  const step = (by) => {
    const next = session.pages[p.number - 1 + by]
    if (next) go(next)
  }

  // ---- Over the page
  const number = el('input', { class: 'number', inputmode: 'numeric', 'aria-label': t.pageNumber, onchange() {
    const next = session.pages[Number(number.value) - 1]
    if (next) go(next)
    else number.value = p.number
  } })
  const mode = el('select', { class: 'mode', 'aria-label': t.mode, onchange: () => session.setMode(p, mode.value) }, ['auto', 'text', 'scan', 'picture', 'skip'].map((m) => el('option', { value: m }, t.modes[m])))
  const cutButton = el('button', { class: 'ghost cutter', title: t.cutHelp, onclick: () => (cutting ? endCut() : startCut()) }, icon('crop'), el('span', {}, t.cut))
  const turnButton = el('button', { class: 'ghost nav', title: t.turn, 'aria-label': t.turn, onclick: () => session.turn(p).catch((e) => console.warn(e)) }, icon('turn'))
  const pageTools = el('div', { class: 'tools' }, stepIcons(el, t, step)[0], number, el('span', { class: 'of' }, `/ ${total}`), stepIcons(el, t, step)[1], cutButton, turnButton, mode, el('span', { class: 'gap' }), sheet.zooms)
  function drawPageTools() {
    const ready = !!p.raw
    mode.value = p.mode
    mode.options[0].textContent = ready && p.mode === 'auto' ? t.modeFound(t.modes[session.howOf(p)]) : t.modes.auto
    mode.disabled = turnButton.disabled = cutButton.disabled = !ready
    cutButton.setAttribute('aria-pressed', String(!!cutting))
  }

  // ---- Cutting something out
  const target = el('input', { class: 'number', inputmode: 'numeric', 'aria-label': t.toPage })
  const under = el('input', { type: 'checkbox', role: 'switch' })
  const cutBar = el('div', { class: 'cutbar', hidden: true })
  const covered = (rect) => session.blocks(p).filter((b) => !b.from && b.x0 !== undefined && shareIn(b, rect) > 0.8)

  function startCut(b) {
    if (cutting) endCut()
    cutting = { block: b ?? null, page: p }
    target.value = p.number
    under.checked = true
    cutBar.hidden = false
    drawCutBar(null)
    drawPageTools()
    tab('page')
    sheet.crop(b ? { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } : null, drawCutBar).then(() => drawCutBar(sheet.rect))
  }
  function endCut() {
    cutting = null
    sheet.endCrop()
    cutBar.hidden = true
    drawPageTools()
  }
  let drawnFor = ''
  function drawCutBar(rect) {
    if (!cutting) return
    const hides = rect && !cutting.block ? covered(rect).length : 0
    // While it is being dragged the bar stays as it is, or the field in it would be made anew each time.
    const key = `${!!rect} ${!!hides} ${cutting.block?.id ?? ''}`
    if (key === drawnFor && cutBar.childElementCount) return
    drawnFor = key
    const cancel = el('button', { class: 'ghost', onclick: endCut }, t.cancel)
    if (!rect) return cutBar.replaceChildren(el('span', { class: 'hint' }, t.cutHint), cancel)
    const trim = el('button', { class: 'ghost', title: t.trimHelp, onclick: () => sheet.trim() }, t.trim)
    if (cutting.block) return cutBar.replaceChildren(trim, el('span', { class: 'gap' }), cancel, el('button', { class: 'ra-main', onclick: adjust }, t.done))
    cutBar.replaceChildren(
      el('div', { class: 'line' }, trim, hides ? el('label', { class: 'under' }, under, t.takeOut) : null, el('span', { class: 'gap' }), cancel),
      el('div', { class: 'line' }, el('label', { class: 'to' }, t.toPage, target), el('span', { class: 'gap' }), el('button', { class: 'ghost', onclick: readPart }, icon('words'), el('span', {}, t.readIt)), el('button', { class: 'ra-main', onclick: addPicture }, t.add)),
    )
  }
  function adjust() {
    const { rect } = sheet
    const { id } = cutting.block
    endCut()
    session.edit(p, (now) => now.map((b) => (b.id === id ? { ...b, ...rect } : b)))
    select(id)
  }
  function addPicture() {
    const { rect } = sheet
    const to = session.pages[Number(target.value) - 1]
    if (!to?.raw || (to !== p && session.howOf(to) === 'skip')) return api.notice(to?.raw ? t.targetSkipped : t.noSuchPage)
    const block = { id: session.newId(to), page: to.number, type: 'picture', ...rect, alt: '', held: session.held(p), ...(to !== p && { from: p.number }) }
    const gone = new Set(under.checked ? covered(rect).map((b) => b.id) : [])
    endCut()
    if (to === p) {
      if (session.howOf(p) === 'skip') return api.notice(t.targetSkipped)
      session.edit(p, (now) => withBlock(now, block).filter((b) => !gone.has(b.id)))
      select(block.id)
      return
    }
    session.edit(to, (now) => [...now, block])
    if (gone.size && session.howOf(p) !== 'skip') session.edit(p, (now) => now.filter((b) => !gone.has(b.id)))
    api.notice(t.addedTo(to.number))
  }
  async function readPart() {
    const { rect } = sheet
    const page = p
    const to = session.pages[Number(target.value) - 1] ?? p
    const gone = new Set(under.checked && to === page ? covered(rect).map((b) => b.id) : [])
    cutBar.classList.add('busy')
    try {
      const found = await session.readPart({ page: page.number }, rect)
      if (closed) return
      if (!found.length) return api.notice(t.noWords)
      session.edit(to, (now) => (to === page ? found.reduce(withBlock, now.filter((b) => !gone.has(b.id))) : [...now, ...found.map((b) => ({ ...b, page: to.number, from: page.number }))]))
      if (page === p) {
        endCut()
        if (to === page) select(found[0].id)
      }
      if (to !== page) api.notice(t.addedTo(to.number))
    } catch (e) {
      console.warn('The words could not be read:', e)
      api.notice(t.notRead)
    } finally {
      cutBar.classList.remove('busy')
    }
  }

  // ---- At the top
  const status = el('div', { class: 'status' })
  const pause = el('button', { class: 'ghost', onclick: () => session.pause(!session.paused) })
  const spoken = el('select', { class: 'mode', 'aria-label': t.scanLanguage, title: t.scanLanguage, onchange: () => session.setLanguage(spoken.value) }, [
    el('option', { value: 'auto' }),
    ...Object.entries(LANGUAGES).map(([k, [name]]) => el('option', { value: k }, name)),
  ])
  function drawStatus() {
    const left = session.scansLeft()
    const read = session.scansRead()
    const failed = session.pages.filter((q) => q.state === 'failed').length
    let line = t.count(total)
    let part = null
    if (session.error) line = t.notRead
    else if (session.looked < 1 || left) ({ line, part } = soFar(t, app, session))
    else if (failed) line = `${line} · ${t.someFailed(failed)}`
    status.replaceChildren(...[el('span', {}, line), part !== null && el('i', { class: 'bar-of', style: { '--part': '' } }, el('b', { style: { width: `${(part * 100).toFixed(1)}%` } }))].filter(Boolean))
    const canPause = session.looked >= 1 && (left || session.error)
    pause.hidden = !canPause
    if (canPause) pause.replaceChildren(icon(session.paused ? 'play' : 'pause', 16), el('span', {}, session.error ? t.again : session.paused ? t.goOn : t.pause))
    spoken.hidden = session.looked < 1 || !(left + read)
    const found = LANGUAGES[session.language]?.[0]
    spoken.options[0].textContent = found ? t.languageFound(found) : t.languageAuto
    spoken.value = session.about.scanLanguage ?? 'auto'
    savePdf.disabled = make.disabled = session.looked < 1
  }
  const savePdf = el(
    'button',
    { class: 'save-pdf', title: t.savePdf, 'aria-label': t.savePdf, onclick: () => (text.save(), onMake('pdf')) },
    icon('pdf', 16),
    el('span', { class: 'full' }, t.savePdf),
    el('span', { class: 'short' }, 'PDF'),
  )
  const make = el('button', { class: 'ra-main', onclick: () => (text.save(), onMake('epub')) }, t.make)
  const actions = el('div', { class: 'actions' }, savePdf, make)
  const head = el('header', { class: 'top' }, el('button', { class: 'ghost all', title: t.all, 'aria-label': t.all, onclick: onBack }, icon('all'), el('span', {}, t.all)), el('div', { class: 'about' }, el('h1', {}, session.book.title), status), spoken, pause, actions)

  // ---- One at a time where there is no room for all
  const names = ['pages', 'page', 'text']
  const tabs = el('div', { class: 'tabs', role: 'tablist' }, names.map((name) => el('button', { class: 'ghost', role: 'tab', 'data-tab': name, onclick: () => tab(name) }, t.tabs[name])))
  function tab(name) {
    element.dataset.tab = name
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === name))
    if (name === 'pages') requestAnimationFrame(() => strip.show(p))
  }

  element.classList.add('desk')
  element.replaceChildren(
    head,
    tabs,
    el('div', { class: 'columns' }, strip.box, el('section', { class: 'side sheet' }, pageTools, cutBar, sheet.box), el('section', { class: 'side text' }, text.tools, text.box)),
  )
  tab('page')

  const onKey = (e) => {
    if (closed || e.defaultPrevented || e.target.closest?.('input, select, textarea, .ra-dialog')) return
    if (e.key === 'Escape' && cutting) {
      e.preventDefault()
      endCut()
    } else if (text.isWriting) return
    else if (e.key === 'Enter' && cutting && sheet.rect && !e.target.closest?.('button')) {
      e.preventDefault()
      if (cutting.block) adjust()
      else addPicture()
    } else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      session.undo(p)
    } else if (e.key === 'PageDown') step(1), e.preventDefault()
    else if (e.key === 'PageUp') step(-1), e.preventDefault()
    else if (e.key === 'Delete' && !cutting) text.remove()
  }
  element.ownerDocument.addEventListener('keydown', onKey, true)

  // ---- What changes meanwhile
  let state = ''
  const stateOf = () => [p.state, p.turn, p.tilt, p.mode, !!p.raw, !!p.scan, !!p.seen].join(' ')
  const refresh = () => {
    state = stateOf()
    sheet.refresh()
    text.refresh()
    drawPageTools()
  }
  const stop = session.listen((what) => {
    if (closed) return
    strip.update()
    if (what === 'small') return
    drawStatus()
    if (what === 'blocks' || what === 'page') refresh()
    // Nothing moves under the reader's hands when it is another page that was read.
    else if (what !== 'part' && !text.isWriting && !cutting && (stateOf() !== state || (what === 'ready' && !p.touched))) refresh()
  })
  drawStatus()
  strip.update()
  go(p)
  state = stateOf()

  return {
    close() {
      closed = true
      stop()
      element.ownerDocument.removeEventListener('keydown', onKey, true)
      sheet.close()
      text.close()
    },
  }
}
