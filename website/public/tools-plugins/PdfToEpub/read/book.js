// What is known only from the whole book: the size of its text, its words, what stands at the top and foot of every page,
// and which headings are the large ones. Then its chapters.

import { heaviest, median } from './box.js'
import { piecesOf, rowsOf } from './pieces.js'
import { languageOf } from './language.js'
import { joined, textOf, tidy } from './spans.js'

const NUMBER = /^[\s([–—-]*(\d{1,4}|[ivxlcdm]{1,7})[\s)\]–—-]*$/i

/** Without the numbers, which differ from page to page, and with what a scan may misread taken lightly. */
const keyOf = (text) => [...text.toLowerCase().replace(/[\d\s.,|·•–—-]+/g, '')].map((c) => TWINS[c] ?? c).join('')
/** Letters that look the same: on a page in Russian, a title in English is read as Russian letters. */
const TWINS = { а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', і: 'i', ѕ: 's', ј: 'j' }

function alike(a, b) {
  if (a === b) return true
  if (a.length < 5 || Math.abs(a.length - b.length) > 3) return false
  let same = 0
  for (let i = 0, j = 0; i < a.length && j < b.length; i++, j++) {
    if (a[i] === b[j]) same++
    else if (a[i + 1] === b[j]) i++
    else if (a[i] === b[j + 1]) j++
  }
  return same > Math.max(a.length, b.length) * 0.75
}

/** What is asked of a page each time is worked out once. */
const known = new WeakMap()
const once = (page, name, make) => {
  if (!known.has(page)) known.set(page, {})
  const all = known.get(page)
  return (all[name] ??= make())
}

const edgesOf = (page) =>
  once(page, 'edges', () => {
    const pieces = piecesOf(page.runs)
    const rows = rowsOf(pieces).map((r) => ({ ...r, text: r.of.map((p) => p.text).join(' ') }))
    const few = rows.length < 4 ? 1 : 2
    // A scan can have a bit of dirt above it all.
    const top = rows.slice(0, few).filter((r) => r.y < page.height * 0.16)
    const foot = rows.slice(-few).filter((r) => r.y > page.height * 0.84 && !top.includes(r))
    return { page, rows, top, foot, widths: pieces.filter((p) => p.text.length > 30).map((p) => p.x1 - p.x0) }
  })

/** The runs in the top and foot of each page that are not of the text: page number → Set of runs. And the numbers. */
function marginsOf(pages) {
  const edges = pages.map(edgesOf)
  const margins = new Map()
  const numbers = new Map()
  // The number of a page and the page it is on go up together: the difference most pages have is the right one.
  const seen = edges.flatMap(({ page, top, foot }) => [...top, ...foot].flatMap((row) => [row.of[0], row.of.at(-1)].map((p) => Number(/^\d{1,4}$/.exec(p.text)?.[0] ?? NaN) - page.number)))
  const ahead = heaviest(seen.filter((n) => !Number.isNaN(n)).map((n) => [n, 1]))
  const isSure = seen.filter((n) => n === ahead).length > 3
  for (const [i, { page, rows, top, foot }] of edges.entries()) {
    const gone = new Set()
    const out = new Set()
    for (const side of ['top', 'foot']) {
      const lines = side === 'top' ? top : [...foot].reverse()
      for (const [n, line] of lines.entries()) {
        // Only what is outermost, once what is further out is gone.
        if (n && !out.has(lines[n - 1])) break
        const key = keyOf(line.text)
        const isNumber = NUMBER.test(line.text)
        const beside = rows[rows.indexOf(line) + (side === 'top' ? 1 : -1)]
        const apart = !beside || Math.abs(beside.y - line.y) > line.size * 1.5
        const near = [-3, -2, -1, 1, 2, 3].flatMap((d) => edges[i + d]?.[side] ?? [])
        const repeats = key.length > 2 && near.some((o) => Math.abs(o.y - line.y) < 6 && alike(key, keyOf(o.text)))
        // Numbers are at the same height on the pages nearby; a number that is on its own is one too.
        const counted = isNumber && (near.some((o) => /\d|[ivxl]/i.test(o.text) && Math.abs(o.y - line.y) < 8) || apart)
        const hasNumber = isSure && [line.of[0], line.of.at(-1)].some((p) => p.text === String(page.number + ahead)) && line.of.length < 4 && apart
        // A note at the foot starts with its number, raised.
        const first = line.of[0].runs[0]
        const isNote = side === 'foot' && first.size < line.size * 0.86 && first.y < line.y - line.size * 0.12
        if (isNote || (!repeats && !counted && !hasNumber)) continue
        out.add(line)
        for (const p of line.of) {
          for (const r of p.runs) gone.add(r)
          const number = NUMBER.exec(p.text)?.[1]
          if (number && !numbers.has(page.number)) numbers.set(page.number, number)
        }
      }
    }
    if (gone.size) margins.set(page.number, gone)
  }
  return { margins, numbers, ahead: isSure ? ahead : null }
}

const wordsIn = (page) =>
  once(page, 'words', () => {
    const count = new Map()
    for (const run of page.runs) for (const w of run.text.toLowerCase().match(/\p{L}[\p{L}\p{M}]*(-\p{L}[\p{L}\p{M}]*)*(?!\p{L}|-$)/gu) ?? []) count.set(w, (count.get(w) ?? 0) + 1)
    return count
  })

/** How many letters a page has of each size, and how many are bold or of a typewriter. */
const lettersIn = (page) =>
  once(page, 'letters', () => {
    const sizes = new Map()
    let [all, bold, mono] = [0, 0, 0]
    for (const r of page.runs) {
      const n = r.text.length
      const size = Math.round(r.size * 2) / 2
      sizes.set(size, (sizes.get(size) ?? 0) + n)
      all += n
      if (r.bold) bold += n
      if (r.mono) mono += n
    }
    return { sizes, all, bold, mono }
  })

/** Work out what is needed of a page, so that asking about the whole book is quick later. */
export function prepare(page) {
  edgesOf(page)
  wordsIn(page)
  lettersIn(page)
  return page
}

/** What the whole book tells about each page. `headers`: take out what stands at the top and foot of the pages. */
export function documentOf(pages, { headers = true } = {}) {
  const read = pages.filter((p) => p.runs.length)
  const letters = read.map(lettersIn)
  const body = heaviest(letters.flatMap((l) => [...l.sizes])) ?? 11
  const sum = (name) => letters.reduce((n, l) => n + l[name], 0)
  const words = new Map()
  for (const p of read) for (const [w, n] of wordsIn(p)) words.set(w, (words.get(w) ?? 0) + n)
  // Other languages write such words as one, or always with the hyphen.
  words.isEnglish = languageOf(words) === 'en'
  // How wide a column of text is: a few lines are always shorter, and a few headings longer.
  const widths = read.flatMap((p) => edgesOf(p).widths).sort((a, b) => a - b)
  const { margins, numbers, ahead } = headers ? marginsOf(read) : { margins: new Map(), numbers: new Map(), ahead: null }
  return { body, words, margins, numbers, ahead, measure: widths[Math.floor(widths.length * 0.7)] ?? (read[0]?.width ?? 400) * 0.75, bold: sum('bold') > sum('all') * 0.5, mono: sum('mono') > sum('all') * 0.6 }
}

/**
 * Give every heading its level, from 1: by the outline of the PDF where it has one, and by their size. `outline` is
 * [{ title, level, page }].
 */
export function levelled(blocks, outline = []) {
  const headings = blocks.filter((b) => b.type === 'heading' && !b.fixed)
  const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const entries = outline.map((o) => ({ ...o, key: plain(o.title) }))
  const known = new Map()
  for (const h of headings) {
    const key = plain(textOf(h.spans))
    if (!key) continue
    const entry = entries.find((o) => Math.abs((o.page ?? h.page) - h.page) < 2 && (o.key === key || (key.length > 5 && o.key.endsWith(key)) || (o.key.length > 5 && key.endsWith(o.key))))
    if (entry) {
      h.level = Math.min(6, entry.level)
      known.set(h.style, [...(known.get(h.style) ?? []), h.level])
    } else h.level = 0
  }
  // The largest first; of one size, bold before not, and capitals before small letters.
  const styles = [...new Set(headings.map((h) => h.style))]
    .map((style) => ({ style, parts: style.split('|').map(Number) }))
    .sort((a, b) => b.parts[0] - a.parts[0] || b.parts[2] - a.parts[2] || b.parts[1] - a.parts[1])
  let last = 0
  const levels = new Map()
  for (const { style, parts } of styles) {
    const given = known.has(style) ? median(known.get(style)) : 0
    const before = levels.size && styles[levels.size - 1]
    // Nearly the same size is the same level.
    const same = before && Math.abs(before.parts[0] - parts[0]) < (parts[4] ? Math.max(0.8, parts[0] * 0.08) : 0.8) && before.parts[1] === parts[1] && before.parts[2] === parts[2]
    last = given || (same ? last : Math.min(6, last + 1))
    levels.set(style, Math.max(1, last))
  }
  for (const h of headings) if (!h.level) h.level = levels.get(h.style) ?? 2
  // No level is left out: after 1 comes 2.
  const used = [...new Set(headings.map((h) => h.level))].sort((a, b) => a - b)
  for (const h of headings) h.level = used.indexOf(h.level) + 1
  return blocks
}

function afterFirstWord(spans) {
  const [first, ...rest] = spans
  const word = /^\s*\S+/.exec(first.text)?.[0] ?? ''
  return [[{ ...first, text: word }], [{ ...first, text: first.text.slice(word.length) }, ...rest]]
}

const SENTENCE = /[.!?…:]["”’»)\]]*$/

/**
 * Paragraphs that go on in the next column or on the next page are one again. Pictures and notes in between stay where they
 * are, after it.
 */
export function flowing(blocks, words) {
  const out = []
  let open = null
  for (const b of blocks) {
    const isText = b.type === 'paragraph' || b.type === 'quote' || b.type === 'item'
    if (isText && open && b.type !== 'item' && !b.align && !b.edited) {
      const [before, after] = [textOf(open.spans), textOf(b.spans)]
      const isSmall = /^\p{Ll}/u.test(after)
      // A small letter after a word without a full stop is the same sentence, wherever it stands.
      const goesOn = b.opens ? isSmall && !open.ends && !SENTENCE.test(before) : /[-\u00ad]$/.test(before) || (!open.ends && !SENTENCE.test(before)) || isSmall
      if (goesOn) {
        // The page it goes on to starts within it: behind the word that was split, if one was.
        const [head, tail] = /[-\u00ad\u2010]$/.test(before) ? afterFirstWord(b.spans) : [[], b.spans]
        const start = b.page !== open.lastPage ? [{ text: '', page: b.page }] : []
        if (start.length) open.pages = [...(open.pages ?? []), b.page]
        open.spans = head.length ? tidy([...joined(open.spans, head, words), ...start, ...tail]) : tidy([...joined(open.spans, [{ text: '\u0001' }], words), ...start, ...tail])
        for (const s of open.spans) s.text = s.text.replace('\u0001', '')
        open.ends = b.ends
        open.lastPage = b.page
        continue
      }
    }
    const copy = { ...b, spans: b.spans && b.spans.map((s) => ({ ...s })), lastPage: b.page }
    out.push(copy)
    if (isText) open = b.align || b.edited ? null : copy
    // What stands on its own page or between two columns does not end a sentence, but a heading does.
    else if (b.type === 'heading' || b.type === 'lines' || b.type === 'code') open = null
  }
  return out
}

function lead(span, note) {
  span.note = note.note
  delete span.href
  note.mark = span.text.trim().replace(/[()[\]]/g, '')
  note.used = true
}

/** Lead the small numbers in the text to the notes at the foot of the same page. */
export function noted(blocks) {
  let count = 0
  const byPage = new Map()
  for (const b of blocks)
    if (b.type === 'note') {
      b.note = ++count
      const list = byPage.get(b.page) ?? byPage.set(b.page, new Map()).get(b.page)
      if (!list.has(b.mark)) list.set(b.mark, b)
    }
  /** Numbers in the text that lead nowhere yet. */
  const left = []
  for (const b of blocks) {
    if (b.type === 'note') continue
    const pages = [b.page, ...(b.pages ?? [])]
    const spans = [...(b.spans ?? []), ...(b.rows ?? []).flat().flatMap((c) => c.spans)]
    for (const s of spans) {
      const mark = s.sup && s.text.trim().replace(/[()[\]]/g, '')
      if (!mark) continue
      const note = pages.map((p) => byPage.get(p)?.get(mark)).find((n) => n && !n.used)
      if (note) lead(s, note)
      else if (/^(\d{1,3}|[*∗†‡§]+)$/.test(mark)) left.push({ s, page: b.page })
    }
  }
  // A scan may have misread one of the two: if as many are left on a page as there are notes, they go together in order.
  for (const [page, notes] of byPage) {
    const free = [...notes.values()].filter((n) => !n.used)
    const marks = left.filter((l) => l.page === page)
    if (free.length && free.length === marks.length) free.forEach((n, i) => lead(marks[i].s, n))
  }
  return blocks
}

