// From the things on a page, in the order they are read, to blocks: what the book will be made of. A block has a `type`,
// the box it was in, and
//   heading, paragraph, quote, item, note, caption, lines, code: `spans` (spans.js), and
//     item: `mark` (such as "•" or "1."), `depth`    note: `mark`    paragraph: `align`, and `opens` and `ends`: whether it
//     starts and ends on this page
//   table: `rows` of cells { spans, across, down, head }    picture: `alt`, `formula`

import { around, boxOf, clustered, grown, heaviest, heightOf, overlapX, overlapY, shareIn, touches, widthOf } from './box.js'
import { figuresOf, isCaption } from './figures.js'
import { ordered } from './order.js'
import { pieceOf, piecesOf, rowsOf, usualPitch } from './pieces.js'
import { joined, spansOf, textOf, tidy } from './spans.js'
import { contentsAt, tablesOf } from './tables.js'

const BULLET = /^[•●○◦▪■□‣⁃∙·\uf0b7\uf0a7]\s*/
const DASH = /^[-–—*]\s+/
const NUMBER = /^(\(?(\d{1,3}|[a-z]|[ivx]{1,5})[.)]|[A-Z]\)|\[\d{1,3}\])\s+/
const NOTE = /^([*∗†‡§¶]{1,3}\s*|\d{1,3}[.)]?\s+)(?=\p{L}|["“«(])/u

const isCaps = (text) => /\p{Lu}{2}/u.test(text) && !/\p{Ll}{2}/u.test(text)

// ---- Before the order is known

/** The large first letter of a chapter belongs to its first line, and the lines beside it start where it does. */
function withDropCaps(pieces, body) {
  for (const d of pieces.filter((p) => p.text.length <= 2 && p.size > body * 1.9 && /^\p{L}/u.test(p.text))) {
    const beside = pieces.filter((p) => p !== d && p.size < d.size * 0.6 && p.x0 > d.x0 && p.x0 - d.x1 < body * 1.5 && p.y > d.y - d.size * 0.8 && p.y < d.y + body * 0.4)
    const first = beside.sort((a, b) => a.y - b.y)[0]
    if (!first || beside.length < 2) continue
    first.runs = [{ ...d.runs[0], size: first.size, y: first.y, bold: false, text: d.text }, { ...first.runs[0], x0: d.x1, spaced: first.x0 - d.x1 > body * 0.6 }, ...first.runs.slice(1)]
    Object.assign(first, { text: d.text + first.text })
    for (const p of beside) p.x0 = d.x0
    pieces.splice(pieces.indexOf(d), 1)
  }
  return pieces
}

/** Formulas on a line of their own are drawn: they are nothing without the places of their signs. */
function formulasOf(pieces, page, body) {
  const starts = new Map()
  for (const p of pieces) starts.set(Math.round(p.x0), (starts.get(Math.round(p.x0)) ?? 0) + 1)
  const lefts = [...starts].filter(([, n]) => n > 3).map(([x]) => x).sort((a, b) => a - b)
  const follows = (p) => pieces.some((q) => p.y > q.y && p.y - q.y < body * 1.6 && Math.abs(q.x0 - p.x0) < body * 1.6 && widthOf(q) > body * 12)
  const isText = (p) => p.x0 - (lefts.findLast((x) => x <= p.x0 + 2) ?? 0) < body * 0.8 && (widthOf(p) > body * 12 || p.math < 0.3 || follows(p))
  const isSeed = (p) => p.math >= 0.2 && p.text.length < 140 && !isText(p) && !/[.,;:] \p{L}{3,} \p{L}{2,} /u.test(p.text)
  const near = (p) => !isText(p) && p.text.length < 60 && !/\p{L}{3,} \p{L}{3,} \p{L}{2,}/u.test(p.text)
  const bars = page.rules.filter((r) => widthOf(r) > heightOf(r) && widthOf(r) < page.width * 0.4)
  const found = []
  const used = new Set()
  for (const { box, of } of clustered([...pieces.filter((p) => isSeed(p) || near(p)), ...bars], body * 0.35)) {
    const mine = of.filter((p) => p.kind === 'piece')
    if (!mine.some(isSeed)) continue
    // The rest of the same line, such as "if x > 0" and the number at the right.
    const line = pieces.filter((p) => !mine.includes(p) && !isText(p) && overlapY(p, box) > heightOf(p) * 0.5 && p.text.length < 60 && !pieces.some((q) => q !== p && isText(q) && touches(p, q, body * 0.3)))
    const all = [...mine, ...line]
    if (all.reduce((sum, p) => sum + p.text.length, 0) < 4) continue
    const number = line.find((p) => /^\(\d+([.-]\d+)*[a-z]?\)$/.test(p.text))
    found.push({ ...grown(around([box, ...line]), 2), kind: 'figure', formula: true, text: all.filter((p) => p !== number).map((p) => p.text).join(' ') })
    for (const p of all) used.add(p)
  }
  // Two of them right below each other are one.
  return { formulas: clustered(found, 4).map(({ box, of }) => ({ ...box, kind: 'figure', formula: true, text: of.map((f) => f.text).join('; ') })), used }
}

// ---- Lines to paragraphs

/** The lines of a part of the page: pieces beside each other are one. */
function linesOf(pieces) {
  const rows = rowsOf(pieces)
  // The parts of a small fraction in the text are a little above and below their line, and are no lines of their own.
  for (const row of [...rows]) {
    const [p] = row.of
    if (row.of.length > 2 || row.of.some((q) => q.text.length > 7)) continue
    const host = rows.find((r) => r !== row && r.of.some((q) => q.text.length > 12 && q.size >= p.size * 0.95 && overlapX(p, q) > -p.size && Math.abs(q.y - p.y) < q.size * 0.85))
    if (!host) continue
    host.of.push(...row.of)
    host.of.sort((a, b) => a.x0 - b.x0)
    rows.splice(rows.indexOf(row), 1)
  }
  return rows.map((row) => (row.of.length > 1 ? pieceOf(row.of.flatMap((p) => p.runs).sort((a, b) => a.x0 - b.x0)) : row.of[0]))
}

/** How wide the first word of a line is: would it still have gone at the end of the line before? */
function firstWord(line) {
  const run = line.runs[0]
  const word = run.text.split(/\s/)[0]
  let width = ((run.x1 - run.x0) * word.length) / run.text.length
  if (word.length === run.text.length) for (const r of line.runs.slice(1)) {
    if (r.spaced) break
    width += r.x1 - r.x0
  }
  return width
}

function paragraphsOf(lines, doc) {
  const { body } = doc
  const pitch = usualPitch(lines.filter((l) => Math.abs(l.size / body - 1) < 0.2))
  const whole = heaviest(lines.map((l) => [Math.round(l.x0), widthOf(l)]))
  // Where the text starts, on a page with so many lists or poems that most lines start further in.
  const total = lines.reduce((sum, l) => sum + widthOf(l), 0)
  const margin = Math.min(whole, ...lines.filter((l) => lines.reduce((sum, o) => sum + (Math.abs(o.x0 - l.x0) < 2 ? widthOf(o) : 0), 0) > total * 0.2).map((l) => l.x0))
  // A line may stick out a little; most of them do not.
  const ends = lines.map((l) => l.x1).sort((a, b) => b - a)
  const wide = ends[Math.floor(ends.length * 0.12)]
  // Around a picture the lines are shorter, so what is wide is asked of the lines nearby.
  const rightAt = (i) => Math.max(...lines.slice(Math.max(0, i - 2), i + 3).filter((l) => Math.abs(l.size - lines[i].size) < 1).map((l) => l.x1))
  const leftAt = (i) => Math.min(...lines.slice(Math.max(0, i - 2), i + 3).map((l) => l.x0))
  const middle = (Math.min(whole, ...lines.map((l) => l.x0)) + wide) / 2
  // Lines of one size right below each other: where they start may differ from the rest of the page.
  const chunks = []
  for (const [i, l] of lines.entries()) {
    const p = lines[i - 1]
    if (!p || l.y - p.y > l.size * 2.1 || Math.abs(l.size - p.size) > p.size * 0.08) chunks.push([])
    chunks.at(-1).push(l)
  }
  const known = new Map()
  for (const c of chunks) {
    const left = c.length > 2 ? heaviest(c.map((l) => [Math.round(l.x0), widthOf(l)])) : whole
    // In a list of books, the first line of each sticks out rather than in.
    const outer = c.filter((l) => l.x0 < left - body * 0.7 && l.x0 > left - body * 4).length
    for (const l of c) known.set(l, { left, hangs: c.length > 3 && outer > 1 && outer < c.length * 0.6 && !c.some((l) => l.x0 > left - body * 0.7 && (BULLET.test(l.text) || NUMBER.test(l.text))) })
  }
  // In a poem each line starts with a capital, further in than the text, and none of them goes on to the end.
  const verses = new Map()
  const isVerse = (l) => Math.abs(l.size / body - 1) < 0.15 && !l.bold && /^["“„«‘(]?\p{Lu}/u.test(l.text) && !NUMBER.test(l.text) && l.text.length < 70 && l.x0 - margin > body * 1.2 && Math.max(wide, margin + (doc.measure ?? 0) * 0.95) - l.x1 > l.size * 1.8
  for (let i = 0; i < lines.length; i++) {
    let to = i
    while (to < lines.length && isVerse(lines[to]) && (to === i || (Math.abs(lines[to].x0 - lines[i].x0) < body * 0.35 && lines[to].y - lines[to - 1].y < lines[to].size * 1.9 && lines[to].y > lines[to - 1].y))) to++
    if (to - i > 2) for (const l of lines.slice(i, to)) verses.set(l, i)
    if (to > i) i = to - 1
  }
  // A program is more than one line; a single one is an address in the text.
  const isCode = (i) => !!lines[i]?.mono && !!(lines[i - 1]?.mono || lines[i + 1]?.mono)
  const isCentred = (l, i) => {
    const { left } = known.get(l)
    // Centred lines of different lengths do not start at the same place.
    if ([lines[i - 1], lines[i + 1]].some((o) => o && Math.abs(o.y - l.y) < l.size * 2 && Math.abs(o.x0 - l.x0) < 2 && Math.abs(o.x1 - l.x1) > 4)) return false
    if (Math.abs((l.x0 + l.x1) / 2 - middle) > l.size * 0.7 || l.x0 - left < l.size * 1.2 || wide - l.x1 < l.size * 1.2) return false
    // The first line of a paragraph starts further in, too: the next one then goes from side to side.
    const next = lines[i + 1]
    return !(next && Math.abs(next.size - l.size) < 0.5 && next.bold === l.bold && next.y - l.y < pitch * 1.3 && next.x0 < left + l.size && next.x1 > l.x1 && l.x0 - left < l.size * 4)
  }

  const isBalanced = (l) => Math.abs((l.x0 + l.x1) / 2 - middle) < l.size * 0.7
  /** The next line goes on with the sentence: then the line before is short for another reason. */
  const isWithin = (p, l) => /^\p{Ll}/u.test(l.text) && !/[.!?:;…]["”’»)\]]*$/.test(p.text)

  const paragraphs = []
  let now = null
  for (const [i, l] of lines.entries()) {
    const p = lines[i - 1]
    const { left, hangs } = known.get(l)
    const centred = isCentred(l, i)
    const code = isCode(i)
    let why = !p && 'first'
    if (p) {
      const size = Math.min(l.size, p.size)
      const gap = l.y - p.y
      const isBody = Math.abs(l.size / body - 1) < 0.2
      const large = Math.abs(l.size - p.size) > size * 0.08
      const stood = now.lines.length
      const marked = BULLET.test(l.text) || (NUMBER.test(l.text) && (hangsBelow(lines, i) || NUMBER.test(now.lines[0].text) || (/[.:;!?]$/.test(p.text) && isCounted(lines, i))))
      // The first words of a paragraph can be bold, up to the end of the line.
      const goesOn = p.bold && !l.bold && stood === 1 && p.x1 > rightAt(i - 1) - size && gap < pitch * 1.15 && l.x0 <= p.x0 + 1
      if (verses.get(l) !== verses.get(p)) why = 'look'
      else if (verses.has(l)) why = false
      else if (large || (l.bold !== p.bold && !goesOn) || code !== now.code) why = 'look'
      else if (gap > (isBody ? Math.min(pitch * 1.38, l.size * 2.1) : l.size * 1.75)) why = 'gap'
      else if (gap < 0) why = 'column'
      else if (marked) why = 'mark'
      else if (centred !== now.centred && !(centred ? isBalanced(p) : isBalanced(l) && isBalanced(p))) why = 'place'
      else if (code || centred) why = false
      else if (hangs) why = l.x0 < left - body * 0.7 && 'indent'
      // After the last item of a list, the text goes on where it was.
      else if (now.mark && l.x0 < now.lines[0].x0 - l.size * 0.6 && p.x1 + firstWord(l) < wide - l.size * 0.6) why = 'indent'
      else if (l.x0 > p.x0 + l.size * 0.7 && l.x0 - leftAt(i) > l.size * 0.7 && !now.mark && !(stood === 1 && now.sticksOut)) why = 'indent'
      else if (stood > 1 && l.x0 < now.lines[1].x0 - l.size * 0.9 && !lines.slice(i, i + 3).every((o) => o.x1 > now.lines[1].x1 + l.size * 3)) why = 'indent'
      else if (!/[-\u00ad\u2010]$/.test(p.text) && !isWithin(p, l) && !(l.bold && !isBody) && p.x1 + l.size * 0.3 + firstWord(l) < rightAt(i - 1) - l.size * 0.6) why = 'short'
    }
    if (why) {
      const mark = (BULLET.exec(l.text) ?? ((NUMBER.test(l.text) && (hangsBelow(lines, i) || isCounted(lines, i))) || (DASH.test(l.text) && hangsBelow(lines, i)) ? (NUMBER.exec(l.text) ?? DASH.exec(l.text)) : null))?.[0]
      now = { why, lines: [], centred, code, mark: l.bold && l.size > body * 1.05 ? undefined : mark, sticksOut: i + 1 < lines.length && lines[i + 1].x0 > l.x0 + l.size * 0.7 }
      now.right = wide
      now.left = left
      now.margin = margin
      now.edge = Math.max(wide, Math.min(ends[0], margin + (doc.measure ?? 0)))
      now.verse = verses.has(l)
      paragraphs.push(now)
    }
    now.lines.push(l)
  }
  return paragraphs
}

/** Whether the lines after this one start further in, as they do in a list. */
const hangsBelow = (lines, i) => {
  const next = lines[i + 1]
  return !!next && next.y - lines[i].y < lines[i].size * 2 && next.x0 > lines[i].x0 + lines[i].size * 0.5 && next.x0 < lines[i].x0 + lines[i].size * 4
}
/** Whether there is another number before or after it that it goes with. */
function isCounted(lines, i) {
  const at = (l) => l && NUMBER.exec(l.text)?.[2]
  const mine = at(lines[i])
  if (!mine) return /^\[/.test(lines[i].text)
  const others = lines.filter((l, j) => j !== i && Math.abs(l.x0 - lines[i].x0) < 4).map(at)
  const next = /^\d+$/.test(mine) ? [String(Number(mine) + 1), String(Number(mine) - 1)] : [String.fromCharCode(mine.charCodeAt(0) + 1), String.fromCharCode(mine.charCodeAt(0) - 1)]
  return next.some((n) => others.includes(n))
}

const boldShare = (lines) => lines.filter((l) => l.bold).length / lines.length

/** What a heading looks like, for telling the large ones from the small ones in the whole book. */
export const styleOf = (p, isScan, body) => {
  const [l] = p.lines
  // In a scan the size is measured, and large letters look bold or not by chance.
  const bold = l.bold && !(isScan && l.size > body * 1.25)
  return `${(Math.round(l.size * 2) / 2).toFixed(1)}|${bold ? 1 : 0}|${isCaps(l.text) ? 1 : 0}|${l.italic ? 1 : 0}|${isScan ? 1 : 0}`
}

function isHeading(p, doc) {
  const text = p.lines.map((l) => l.text).join(' ')
  const [l] = p.lines
  if (!/\p{L}/u.test(text) || text.length > 200 || p.lines.length > 4 || l.mono || p.code) return false
  const larger = l.size / doc.body
  if (larger > 1.13 && !/[,;]$/.test(text) && text.length < 160 && !(text.length > 60 && /\.$/.test(text))) return true
  if (larger < 0.95) return false
  if (/[.,;:]$/.test(text) && !(p.centred && isCaps(text)) && !/^(\d+\.)+\s/.test(text)) return false
  if (doc.bold ? false : boldShare(p.lines) === 1 && p.lines.length < 3) return true
  return isCaps(text) && p.centred && text.length > 3 && text.length < 90
}

/** The text of a paragraph, its lines put together. `kept`: every line stays one. */
function spansIn(lines, links, doc, { plain = false, kept = false } = {}) {
  let spans = []
  for (const l of lines) {
    const next = tidy(spansOf(l, links, plain))
    spans = kept && spans.length ? [...spans, { text: '\n' }, ...next] : joined(spans, next, doc.words)
  }
  return tidy(spans)
}

/** Take a mark off the start. */
function without(spans, mark) {
  let left = mark.length
  const out = []
  for (const s of spans) {
    const cut = Math.min(left, s.text.length)
    left -= cut
    out.push({ ...s, text: s.text.slice(cut) })
  }
  return tidy(out)
}

function blocksIn(items, page, doc) {
  const out = []
  let pieces = []
  const flush = () => {
    if (pieces.length) out.push(...textBlocks(linesOf(pieces), page, doc))
    pieces = []
  }
  for (const item of items) {
    if (item.kind === 'piece') {
      pieces.push(item)
      continue
    }
    flush()
    if (item.kind === 'table')
      out.push({
        type: 'table',
        ...boxOf(item),
        rows: item.rows.map((row) =>
          row.map(({ lines, across, down, head }) => {
            const own = lines.filter((l) => l.length).map((runs) => pieceOf(runs))
            const rowsIn = own.every((l) => l.text.length < 26) && own.length > 1
            return { spans: spansIn(own, page.links, doc, { plain: head, kept: rowsIn && !own.some((l) => /[-\u00ad]$/.test(l.text)) && own.length < 4 }), across, down, head }
          }),
        ),
      })
    else out.push({ type: 'picture', ...boxOf(item), alt: item.formula ? item.text : '', ...(item.formula && { formula: true }) })
  }
  flush()
  return out
}

function textBlocks(lines, page, doc) {
  const { body } = doc
  const out = []
  for (const p of paragraphsOf(lines, doc)) {
    const [first] = p.lines
    const last = p.lines.at(-1)
    const box = boxOf(around(p.lines))
    const text = p.lines.map((l) => l.text).join(' ')
    const block = { type: 'paragraph', ...box }
    const links = page.links
    if (isCaption(text) && text.length < 900) Object.assign(block, { type: 'caption', spans: spansIn(p.lines, links, doc) })
    else if (p.code && !doc.mono) {
      // The spaces at the start of a line of a program mean something.
      const each = widthOf(first) / Math.max(1, first.text.length)
      const start = Math.min(...p.lines.map((l) => l.x0))
      Object.assign(block, { type: 'code', spans: [{ text: p.lines.map((l) => ' '.repeat(Math.max(0, Math.round((l.x0 - start) / each))) + l.text).join('\n') }] })
    } else if (isHeading(p, doc) && !p.mark) {
      Object.assign(block, { type: 'heading', style: styleOf(p, page.kind === 'scan', body), size: first.size, spans: spansIn(p.lines, links, doc, { plain: true }) })
    } else if (p.mark) {
      const at = p.mark.trim()
      Object.assign(block, { type: 'item', mark: BULLET.test(at) ? '•' : at, x: first.x0, spans: without(spansIn(p.lines, links, doc), p.mark) })
    } else {
      const isShort = first.y > page.height * 0.45 && first.size < body * 0.94
      const spans = spansIn(p.lines, links, doc)
      const mark = isShort && (spans[0]?.sup && spans[0].text.trim().length < 4 ? spans[0].text : NOTE.exec(textOf(spans))?.[0])
      if (mark && text.length > 12) Object.assign(block, { type: 'note', mark: mark.trim().replace(/[.)]$/, ''), ...(spans[0].sup && { small: true }), spans: without(spans, mark) })
      else {
        const inner = p.lines.length > 1 && Math.min(...p.lines.map((l) => l.x0)) - Math.min(p.left, p.margin) > body * 1.2 && p.edge - Math.max(...p.lines.map((l) => l.x1)) > body * 0.9
        if (p.verse) {
          out.push({ ...block, type: 'lines', spans: spansIn(p.lines, links, doc, { kept: true }) })
          continue
        }
        Object.assign(block, {
          type: inner && !p.centred ? 'quote' : 'paragraph',
          // Centred lines are each a line, as on the page of the title.
          spans: p.centred && p.lines.length > 1 ? spansIn(p.lines, links, doc, { kept: true }) : spans,
          ...(p.centred && { align: 'center' }),
          // What comes after a picture and its caption may go on from before it.
          opens: (p.why !== 'first' && out.at(-1)?.type !== 'caption') || first.x0 - p.left > first.size * 0.7 || p.centred,
          ends: p.centred || (p.right - last.x1 > last.size * 1.5 && /[^\p{L}\p{N},-]$/u.test(last.text)) || /[.!?…:]["”’»)\]]*$/.test(last.text),
          small: first.size < body * 0.94 || undefined,
          why: p.why,
          alone: p.lines.length === 1,
        })
      }
    }
    if (block.spans?.length) out.push(block)
  }
  return asVerse(withDepth(chaptered(out, body)))
}

const CHAPTER =
  /^(chapter|part|book|section|appendix|chapitre|partie|livre|annexe|kapitel|teil|cap[ií]tulo|capitolo|parte|capitolul|partea|cartea|глава|часть|книга|розділ|частина|rozdział|część|hoofdstuk|deel)\s+([\divxlc]+|\p{L}{3,12})\.?$/iu

/** "Chapter 1" and its name under it are one heading. */
function chaptered(blocks, body) {
  const out = []
  for (const b of blocks) {
    const last = out.at(-1)
    if (b.type === 'heading' && last?.type === 'heading' && !last.whole && CHAPTER.test(textOf(last.spans)) && b.y0 - last.y1 < Math.max(b.size, last.size) * 4) {
      const main = b.size >= last.size * 0.9 ? b : last
      Object.assign(last, boxOf(around([last, b])), { spans: tidy([...last.spans, { text: '\n' }, ...b.spans]), style: main.style, size: main.size, whole: true })
    } else if (
      // The lines of a title may differ a little. A number starts a heading of its own.
      b.type === 'heading' && last?.type === 'heading' && !last.whole && Math.min(b.size, last.size) > body * 1.3 && Math.abs(b.size - last.size) < b.size * 0.08 &&
      b.y0 - last.y1 < b.size * 0.8 && b.y0 >= last.y0 && !/^\d/.test(textOf(b.spans)) && !/[.!?]$/.test(textOf(last.spans))
    ) Object.assign(last, boxOf(around([last, b])), { spans: tidy([...last.spans, { text: '\n' }, ...b.spans]) })
    else out.push(b)
  }
  return out
}

/** How far in an item is, from the others near it. */
function withDepth(blocks) {
  const xs = []
  for (const b of blocks) {
    if (b.type !== 'item') continue
    let at = xs.findIndex((x) => Math.abs(x - b.x) < 6)
    if (at < 0) {
      xs.push(b.x)
      xs.sort((a, c) => a - c)
      at = xs.indexOf(b.x)
    }
    b.depth = at
  }
  for (const b of blocks) if (b.type === 'item') b.depth = Math.max(0, xs.findIndex((x) => Math.abs(x - b.x) < 6))
  return blocks
}

/** A poem or an address: short lines one after the other, that each end before they have to. */
function asVerse(blocks) {
  const out = []
  let run = []
  const isLine = (b) => b.type === 'paragraph' && b.alone && !b.align
  const close = () => {
    if (run.length > 2 && run.every((b) => textOf(b.spans).length < 70) && !run.some((b) => /^[-–—«"“]/.test(textOf(b.spans))))
      out.push({ type: 'lines', ...boxOf(around(run)), spans: run.flatMap((b, i) => (i ? [{ text: '\n' }, ...b.spans] : b.spans)) })
    else out.push(...run)
    run = []
  }
  for (const b of blocks) {
    if (isLine(b) && (!run.length || b.why === 'short' || b.why === 'indent')) run.push(b)
    else {
      close()
      if (isLine(b)) run.push(b)
      else out.push(b)
    }
  }
  close()
  return out
}

/** The contents: every line leads to its page, if the PDF says where it is. */
function contentsOf(rows, page) {
  const start = Math.min(...rows.map((r) => r.of[0].x0))
  const spans = []
  for (const row of rows) {
    const line = pieceOf(row.of.flatMap((p) => p.runs))
    const text = line.text
      .replace(/\s*([.·_~-]\s?){3,}\s*/g, ' ')
      .replace(/…+/g, ' ')
      .replace(/[\s.~_–-]*\s[~.\s]*([\dlIiO]+)[°.]?$/, (_, n) => ` ${n.replace(/[lIi]/g, '1').replace(/O/g, '0')}`)
      .replace(/\s+/g, ' ')
      .trim()
    const href = spansOf(line, page.links).find((s) => s.href)?.href
    const depth = Math.min(4, Math.round((line.x0 - start) / (line.size * 1.4)))
    if (spans.length) spans.push({ text: '\n' })
    spans.push({ text: '\u2003'.repeat(depth) + text, ...(href && { href }) })
  }
  return { type: 'lines', contents: true, ...boxOf(around(rows.flatMap((r) => r.of))), spans }
}

// ---- A page

/** All blocks of a page. `doc` is what is known of the whole book (book.js). */
export function blocksOf(page, doc) {
  const { body } = doc
  const margins = doc.margins.get(page.number)
  const free = margins ? { ...page, runs: page.runs.filter((r) => !margins.has(r)) } : page

  // In a scan, the space after a sentence is often as wide as one between columns is elsewhere.
  const wide = page.kind === 'scan' ? 1.9 : undefined
  const all = piecesOf(free.runs, wide)
  const rows = rowsOf(all)
  const from = contentsAt(rows)
  if (from >= 0) {
    const before = rows.slice(0, from).flatMap((r) => r.of)
    // The name of it, and "Page" over the numbers.
    return numbered([...textBlocks(linesOf(before), page, doc), contentsOf(rows.slice(from), page)], page)
  }

  // Large brackets over many lines cannot be written in a cell: such a table is drawn.
  const [tables, drawn] = [[], []]
  for (const t of tablesOf(free, body)) (t.runs.some((r) => /cmex/i.test(r.font)) ? drawn : tables).push(t)
  const inTable = new Set([...tables, ...drawn].flatMap((t) => t.runs))
  let pieces = withDropCaps(piecesOf(free.runs.filter((r) => !inTable.has(r)), wide), body)
  const { figures, taken } = figuresOf(free, [...tables, ...drawn], pieces, body)
  for (const t of drawn) figures.push({ ...grown(boxOf(t), 2), kind: 'figure', text: '' })
  pieces = pieces.filter((p) => !taken.has(p))
  const { formulas, used } = formulasOf(pieces, free, body)
  pieces = pieces.filter((p) => !used.has(p))
  const parts = ordered([...pieces, ...tables.filter((t) => !figures.some((f) => shareIn(t, f) > 0.7)), ...figures, ...formulas.filter((f) => !figures.some((g) => shareIn(f, g) > 0.5))], body)
  const blocks = captioned(parts.flatMap((part) => blocksIn(part, page, doc)))
  if (page.kind === 'scan') matchNotes(blocks)
  return numbered(blocks, page)
}

/**
 * The raised number in a scan is tiny, and easily misread. As many of them as there are notes are the numbers of these:
 * the number of the note is the right one if it is as large as its text, and else the 1, which is taken for others.
 */
function matchNotes(blocks) {
  const isNumber = (text) => /^\d{1,3}$/.test(text.trim())
  const notes = blocks.filter((b) => b.type === 'note' && isNumber(b.mark))
  const raised = blocks.filter((b) => b.type !== 'note').flatMap((b) => (b.spans ?? []).filter((s) => s.sup && isNumber(s.text)))
  if (notes.length !== raised.length) return
  for (const [i, s] of raised.entries()) {
    if (notes[i].small && s.text.trim() === '1') notes[i].mark = '1'
    else if (!notes[i].small || notes[i].mark === '1') s.text = s.text.replace(/\d+/, notes[i].mark)
  }
}

const numbered = (blocks, page) => blocks.map((b, i) => ({ id: `${page.number}-${i}`, page: page.number, ...b }))

/** A caption goes right after its picture. One over a table stays over it. */
function captioned(blocks) {
  for (const c of blocks.filter((b) => b.type === 'caption')) {
    const at = blocks.indexOf(c)
    const isOf = (b) => b && (b.type === 'picture' || b.type === 'table') && !b.formula
    if (isOf(blocks[at - 1])) {
      c.of = 'before'
      continue
    }
    if (isOf(blocks[at + 1])) {
      c.of = 'after'
      continue
    }
    // The nearest picture right above it, wherever the order has put it.
    const near = blocks.filter((b) => isOf(b) && overlapX(b, c) > widthOf(c) * 0.4 && Math.abs(c.y0 - b.y1) < 40).sort((a, b) => Math.abs(c.y0 - a.y1) - Math.abs(c.y0 - b.y1))[0]
    if (!near) {
      Object.assign(c, { type: 'paragraph', opens: true, ends: true })
      continue
    }
    blocks.splice(at, 1)
    blocks.splice(blocks.indexOf(near) + 1, 0, c)
    c.of = 'before'
  }
  return blocks
}

