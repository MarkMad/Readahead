// What the reader can do with the blocks of a page. Each gets the list, a copy it may change, and gives it back.

import { around } from '../read/box.js'
import { textOf, tidy } from '../read/spans.js'

const boxOf = ({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })
const indexOf = (list, id) => list.findIndex((b) => b.id === id)

/** What a block can be made into. Headings are 'heading1' to 'heading3'. */
export const TYPES = ['heading1', 'heading2', 'heading3', 'paragraph', 'quote', 'item', 'lines', 'caption', 'note', 'code']
export const typeOf = (b) => (b.type === 'heading' ? `heading${Math.min(b.level || 2, 3)}` : b.type)

const spansOfTable = (b) => tidy(b.rows.flatMap((row, i) => [...(i ? [{ text: '\n' }] : []), ...row.flatMap((c, j) => [...(j ? [{ text: ' \u2003' }] : []), ...c.spans])]))
const onOneLine = (spans) => tidy(spans.map((s) => ({ ...s, text: s.text.replace(/\s*\n\s*/g, ' ') })))

export function retype(list, id, wanted) {
  const at = indexOf(list, id)
  const b = list[at]
  const own = { id: b.id, page: b.page, ...boxOf(b), ...(b.from && { from: b.from }) }
  const [, type, level] = /^([a-z]+)(\d?)$/.exec(wanted)
  let spans = b.type === 'table' ? spansOfTable(b) : (b.spans ?? [{ text: b.alt ?? '' }])
  // The mark of an item or a note is a part of its words again.
  if (['item', 'note'].includes(b.type) && b.mark && b.mark !== '•' && type !== b.type) spans = [{ text: b.mark, ...(b.type === 'note' && { sup: true }) }, { text: ' ' }, ...spans]
  if (!['lines', 'code', 'heading'].includes(type)) spans = onOneLine(spans)
  if (type === 'heading') list[at] = { ...own, type, level: Number(level), fixed: true, spans: tidy(spans.map(({ b: bold, ...s }) => s)) }
  else if (type === 'item' || type === 'note') {
    const mark = /^\s*(?:([•◦▪*∗†‡§·–-]|\d{1,3}|[a-z](?=[.)]))([.)]?))\s*/u.exec(textOf(spans))
    let left = mark?.[0].length ?? 0
    const rest = spans.flatMap((s) => {
      const text = s.text.slice(left)
      left = Math.max(0, left - s.text.length)
      return text ? [{ ...s, text }] : []
    })
    const isBullet = !mark || /[•◦▪*∗·–-]/.test(mark[1])
    list[at] = { ...own, type, spans: tidy(rest), ...(type === 'item' ? { mark: isBullet ? '•' : mark[1] + (mark[2] || '.'), depth: 0 } : { mark: mark?.[1] ?? '*' }) }
  } else list[at] = { ...own, type, spans: tidy(spans), ...(type === 'paragraph' && { opens: true, ends: true, edited: true }) }
  return list
}

export const remove = (list, id) => list.filter((b) => b.id !== id)

export function move(list, id, by) {
  const at = indexOf(list, id)
  const to = at + by
  if (to < 0 || to >= list.length) return list
  const [b] = list.splice(at, 1)
  list.splice(to, 0, b)
  return list
}

export const canJoin = (list, id) => {
  const at = indexOf(list, id)
  return at > 0 && !!list[at].spans && !!list[at - 1].spans
}
/** A block and the one before it, as one. */
export function join(list, id) {
  const at = indexOf(list, id)
  const [before, b] = [list[at - 1], list[at]]
  const breaks = ['lines', 'code'].includes(before.type)
  const [end, start] = [textOf(before.spans), textOf(b.spans)]
  const space = !end || !start ? '' : breaks ? '\n' : /\s$/.test(end) || /^\s/.test(start) ? '' : ' '
  const isBeside = !before.from && !b.from
  list.splice(at - 1, 2, { ...before, ...(isBeside && boxOf(around([before, b]))), ends: b.ends, spans: tidy([...before.spans, { text: space }, ...b.spans]) })
  return list
}

/** A block cut in two where the caret is. */
export function split(list, id, [before, after], newId) {
  const at = indexOf(list, id)
  const b = list[at]
  const next = { ...b, id: newId, spans: after }
  // After a heading comes the text.
  if (b.type === 'heading') Object.assign(next, { type: 'paragraph' })
  if (next.type === 'paragraph') Object.assign(next, { opens: true, edited: true })
  list.splice(at, 1, { ...b, spans: before, ends: true }, next)
  return list
}

export function asPicture(list, id) {
  const at = indexOf(list, id)
  const b = list[at]
  const alt = b.type === 'table' ? '' : textOf(b.spans).replace(/\s+/g, ' ').slice(0, 300)
  list[at] = { id: b.id, page: b.page, ...boxOf(b), type: 'picture', alt }
  return list
}
