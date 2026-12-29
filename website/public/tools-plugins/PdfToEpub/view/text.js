// What a page becomes in the book: its parts one under the other, which can be written in and changed.

import { cutOut } from '../book/images.js'
import { icon } from '../icons.js'
import { textOf } from '../read/spans.js'
import { asPicture, canJoin, join, move, remove, retype, split, TYPES, typeOf } from './change.js'
import { cutAtCaret, isCaretAtStart, toNodes, written } from './spans.js'

const PREVIEW = 2

export function textPane(api, t, session, { onSelect, onAdjust, onCover }) {
  const { el, app } = api
  const list = el('div', { class: 'parts' })
  let p = null
  let selected = null
  let closed = false
  /** What is being written in: { id, save }. */
  let open = null
  /** Set while a change comes from what is on the screen already. */
  let quiet = false

  // ---- Pictures

  /** Whole pages, drawn once for all the pictures cut out of them. */
  const sheets = new Map()
  function sheetFor(number, held) {
    const key = `${number} ${held.turn} ${held.tilt}`
    if (!sheets.has(key)) {
      sheets.set(key, session.pdf.draw(number, { ...held, scale: PREVIEW }))
      if (sheets.size > 4) sheets.delete(sheets.keys().next().value)
    }
    return sheets.get(key)
  }
  async function fill(place, b) {
    const number = b.from ?? b.page
    try {
      const whole = await sheetFor(number, b.held ?? session.held(session.pages[number - 1]))
      const { width } = await session.sizeOf(session.pages[number - 1])
      const scale = whole.width / width
      if (!closed) place.replaceChildren(cutOut({ canvas: whole, box: { x0: 0, y0: 0 }, scale }, b, scale))
    } catch (e) {
      if (!closed) console.warn('A picture could not be drawn:', e)
    }
  }

  // ---- The parts

  /** An element with words that can be written in. `keep(spans)` puts them away. */
  function field(tag, b, spans, keep, keys = () => {}) {
    const links = []
    const node = el(tag, { class: 'words', spellcheck: 'false', lang: session.about.language || null }, toNodes(el, spans, links))
    const canWrite = () => node.setAttribute('contenteditable', 'true')
    // On a phone the first press is only to look at it: the keyboard would cover half of the page.
    if (!app.mobile || selected === b.id) canWrite()
    node.addEventListener('focus', () => {
      if (selected !== b.id) onSelect(b.id)
      let changed = false
      const onInput = () => (changed = true)
      node.addEventListener('input', onInput)
      open = {
        id: b.id,
        node,
        links,
        save() {
          if (!changed) return
          changed = false
          quiet = true
          keep(written(node, links))
          quiet = false
        },
      }
    })
    node.addEventListener('blur', () => {
      if (open?.node !== node) return
      open.save()
      open = null
    })
    node.addEventListener('paste', (e) => {
      e.preventDefault()
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s*[\r\n]+\s*/g, ' '))
    })
    node.addEventListener('drop', (e) => e.preventDefault())
    node.addEventListener('keydown', (e) => keys(e, node, links))
    return node
  }

  const saving = (b) => (spans) => session.edit(p, (all) => void Object.assign(all.find((o) => o.id === b.id) ?? {}, { spans }))
  function keysOf(b) {
    return (e, node, links) => {
      if (e.isComposing) return
      if (e.key === 'Enter') {
        e.preventDefault()
        if (e.shiftKey || ['lines', 'code', 'caption'].includes(b.type)) return void document.execCommand('insertLineBreak')
        const parts = cutAtCaret(node, links)
        if (!parts || !textOf(parts[0]).trim() || !textOf(parts[1]).trim()) return
        const id = session.newId(p)
        open = null
        change((all) => split(all, b.id, parts, id), id, 0)
      } else if (e.key === 'Backspace' && isCaretAtStart(node) && canJoin(session.blocks(p), b.id)) {
        e.preventDefault()
        open?.save()
        open = null
        const all = session.blocks(p)
        const before = all[all.findIndex((o) => o.id === b.id) - 1]
        change((now) => join(now, b.id), before.id, textOf(before.spans).length)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        node.blur()
      }
    }
  }

  const heads = { heading: (b) => `h${Math.min((b.level || 2) + 1, 4)}`, quote: () => 'blockquote', code: () => 'pre' }
  function contentOf(b) {
    if (b.type === 'picture') {
      const place = el('div', { class: 'photo', style: { aspectRatio: `${b.x1 - b.x0} / ${b.y1 - b.y0}`, width: `${Math.min(100, ((b.x1 - b.x0) / session.doc.measure) * 100)}%` } })
      watcher.observe(place)
      waiting.set(place, b)
      return place
    }
    if (b.type === 'table') {
      const rows = b.rows.map((row, i) =>
        el(
          'tr',
          {},
          row.map((c, j) =>
            el(
              c.head ? 'th' : 'td',
              { colspan: c.across > 1 ? c.across : null, rowspan: c.down > 1 ? c.down : null },
              field('div', b, c.spans, (spans) => session.edit(p, (all) => void (all.find((o) => o.id === b.id).rows[i][j].spans = spans)), (e, node) => {
                if (e.key === 'Escape') node.blur()
                if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) e.preventDefault()
              }),
            ),
          ),
        ),
      )
      return el('div', { class: 'grid' }, el('table', {}, el('tbody', {}, rows)))
    }
    const words = field(heads[b.type]?.(b) ?? 'p', b, b.spans, saving(b), keysOf(b))
    if (b.type === 'item' || b.type === 'note') return el('div', { class: 'marked', style: { paddingLeft: `${(b.depth ?? 0) * 1.2}rem` } }, el('span', { class: 'mark' }, b.mark), words)
    return words
  }
  const waiting = new Map()
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !waiting.has(target)) continue
        const b = waiting.get(target)
        waiting.delete(target)
        watcher.unobserve(target)
        fill(target, b)
      }
    },
    { root: list, rootMargin: '300px' },
  )

  // ---- The tools for the part that is selected

  const tools = el('div', { class: 'tools' })
  const tool = (name, label, run, more = {}) => el('button', { class: 'ghost nav', title: label, 'aria-label': label, onmousedown: (e) => e.preventDefault(), onclick: run, ...more }, icon(name))
  const style = (letter, label, command) =>
    el('button', { class: `ghost nav ${command}`, title: label, 'aria-label': label, onmousedown: (e) => e.preventDefault(), onclick: () => (document.execCommand('styleWithCSS', false, false), document.execCommand(command)) }, letter)
  function drawTools() {
    const all = p ? session.blocks(p) : []
    const at = all.findIndex((b) => b.id === selected)
    const b = all[at]
    const undo = tool('undo', t.undo, () => {
      open = null
      session.undo(p)
    }, { disabled: !p?.history.length })
    const again = tool('again', t.reset, () => {
      open = null
      session.reset(p)
    }, { disabled: !p?.touched })
    if (!b) return tools.replaceChildren(el('span', { class: 'hint' }, all.length ? t.pickOne : ''), undo, again)
    const isText = !!b.spans
    const kinds = b.type === 'picture' ? ['picture'] : b.type === 'table' ? ['table', 'lines', 'paragraph', 'picture'] : [...TYPES, 'picture']
    const kind = el(
      'select',
      {
        class: 'kind',
        'aria-label': t.kind,
        disabled: kinds.length < 2,
        onchange() {
          const to = kind.value
          change((now) => (to === 'picture' ? asPicture(now, b.id) : retype(now, b.id, to)), b.id)
        },
      },
      kinds.map((k) => el('option', { value: k }, t.types[k])),
    )
    kind.value = typeOf(b)
    tools.replaceChildren(
      kind,
      ...(isText && b.type !== 'code' ? [style('B', t.bold, 'bold'), style('I', t.italic, 'italic')] : []),
      ...(b.type === 'picture' ? [tool('words', t.readWords, () => readWords(b)), ...(b.from ? [] : [tool('adjust', t.adjust, () => onAdjust(b))]), tool('book', t.asCover, () => onCover(b))] : []),
      tool('up', t.up, () => change((now) => move(now, b.id, -1), b.id), { disabled: !at }),
      tool('down', t.down, () => change((now) => move(now, b.id, 1), b.id), { disabled: at === all.length - 1 }),
      ...(isText ? [tool('join', t.join, () => change((now) => join(now, b.id), all[at - 1].id), { disabled: !canJoin(all, b.id) })] : []),
      tool('trash', t.remove, () => change((now) => remove(now, b.id), (all[at + 1] ?? all[at - 1])?.id ?? null)),
      el('span', { class: 'gap' }),
      undo,
      again,
    )
  }

  async function readWords(b) {
    const page = p
    const part = list.querySelector(`[data-id="${CSS.escape(b.id)}"]`)
    part?.classList.add('busy')
    try {
      const found = await session.readPart(b, b)
      if (closed) return
      if (!found.length) return api.notice(t.noWords)
      session.edit(page, (now) => now.flatMap((o) => (o.id === b.id ? found.map((f) => ({ ...f, page: b.page })) : [o])))
      if (page === p) onSelect(found[0].id)
    } catch (e) {
      console.warn('The words could not be read:', e)
      api.notice(t.notRead)
    } finally {
      part?.classList.remove('busy')
    }
  }

  /** Change the page, and then select a part, with the caret in it if `caret` says where. */
  function change(how, id = selected, caret = null) {
    open?.save()
    open = null
    session.edit(p, how)
    onSelect(id, true)
    if (caret === null) return
    const node = list.querySelector(`[data-id="${CSS.escape(id)}"] .words`)
    if (!node) return
    node.focus()
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    let left = caret
    while (walker.nextNode()) {
      if (left <= walker.currentNode.length) return getSelection().collapse(walker.currentNode, left)
      left -= walker.currentNode.length
    }
  }

  function draw() {
    if (quiet) return drawTools()
    open = null
    waiting.clear()
    watcher.disconnect()
    const blocks = session.blocks(p)
    const how = p.raw && session.howOf(p)
    const say = !p.raw ? t.looking : p.state === 'failed' ? t.failed : how === 'skip' ? t.skipped : session.isUnread(p) ? (p.state === 'reading' ? t.readingThis : t.waitsForReading) : !blocks.length ? t.nothing : null
    const unsure = session.isUnsure(p) && !p.touched
    list.replaceChildren(
      ...[say && el('p', { class: 'say' }, say), unsure && el('p', { class: 'say' }, t.unsure)].filter(Boolean),
      ...blocks.map((b) => el('div', { class: 'part', 'data-id': b.id, 'data-kind': b.type, 'aria-current': b.id === selected ? 'true' : null, onclick: () => b.id !== selected && onSelect(b.id) }, contentOf(b))),
    )
    drawTools()
  }

  return {
    box: list,
    tools,
    show(page) {
      if (page !== p) {
        open?.save()
        list.scrollTop = 0
        selected = null
      }
      p = page
      draw()
    },
    /** After a change, whoever made it. */
    refresh() {
      const at = list.scrollTop
      draw()
      list.scrollTop = at
    },
    select(id, bring) {
      selected = id
      for (const part of list.children) {
        const isIt = !!part.dataset.id && part.dataset.id === id
        if (isIt) part.setAttribute('aria-current', 'true')
        else part.removeAttribute('aria-current')
        if (app.mobile) for (const w of part.querySelectorAll('.words')) w.setAttribute('contenteditable', String(isIt))
        if (isIt && bring) {
          const [top, foot] = [part.offsetTop, part.offsetTop + part.offsetHeight]
          if (top < list.scrollTop || foot > list.scrollTop + list.clientHeight) list.scrollTo({ top: Math.max(0, top - 60) })
        }
      }
      drawTools()
    },
    remove: () => selected && change((now) => remove(now, selected), null),
    /** Whether something is being written: then the keys belong to it. */
    get isWriting() {
      return !!open
    },
    save: () => open?.save(),
    close() {
      open?.save()
      closed = true
      watcher.disconnect()
    },
  }
}
