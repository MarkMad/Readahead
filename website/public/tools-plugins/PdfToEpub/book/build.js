// From the blocks of all pages to a book.

import { breathe } from '../read/breathe.js'
import { flowing, levelled, noted } from '../read/book.js'
import { textOf } from '../read/spans.js'
import { epubOf } from './epub.js'
import { blocksHtml, pageMark } from './html.js'
import { QUALITY, wantedIn } from './images.js'

/** A part of the book longer than this, in letters, is slow to open: it is cut, if there is a place to. */
const LONG = 120_000
const plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** A heading of two lines, in one: "Chapter 1. The Harbour". */
export const titleOf = (spans) => textOf(spans).trim().replace(/([^.!?:…–—-])\n+/g, '$1. ').replace(/\s+/g, ' ')

const lengthOf = (b) => (b.spans ? textOf(b.spans).length : (b.rows ?? []).flat().reduce((sum, c) => sum + textOf(c.spans).length + 20, 0))

/** Where to start a new file: at the largest headings, and in what is too long at the smaller ones, or anywhere. */
function chaptersOf(blocks, starts) {
  const parts = []
  let open = []
  for (const b of blocks) {
    if (starts.has(b) && open.length) {
      // A chapter is not cut off from the page or two of title before it, if that is nothing at all.
      parts.push(open)
      open = []
    }
    open.push(b)
  }
  if (open.length) parts.push(open)
  return parts.flatMap(function cut(part) {
    const all = part.reduce((sum, b) => sum + lengthOf(b), 0)
    if (all < LONG) return [part]
    // The heading, or else the paragraph, that is nearest to the middle.
    let [sofar, best, least] = [0, 0, Infinity]
    for (const [i, b] of part.entries()) {
      if (i && b.type !== 'caption' && b.type !== 'item' && part[i - 1].type !== 'heading' && !(b.type === 'note')) {
        const away = Math.abs(sofar - all / 2) * (b.type === 'heading' ? 0.3 : 1)
        if (away < least) [best, least] = [i, away]
      }
      sofar += lengthOf(b)
    }
    return best ? [...cut(part.slice(0, best)), ...cut(part.slice(best))] : [part]
  })
}

/**
 * `pages` are [{ number, blocks }] in order, without those to leave out. `holds` is a Map of how each page of the PDF is
 * held: { turn, tilt }. `about` is { title, author, language, cover (the number of the page that is the cover, a part of
 * one as { page, x0, y0, x1, y1 }, or 0), quality, source }. Gives back { name, bytes }, or null if it
 * was stopped.
 */
export async function buildBook(pdf, { pages, holds, doc, outline = [], about, progress = () => {}, stopped }) {
  const quality = QUALITY[about.quality] ?? QUALITY.standard
  const heldAs = (page) => holds.get(page) ?? {}
  let blocks = pages.flatMap((p) => {
    // A page that is only a picture is not in the book twice when it is the cover.
    const isOnlyPicture = p.number === about.cover && p.blocks.length === 1 && p.blocks[0].type === 'picture'
    return isOnlyPicture ? [] : p.blocks
  })
  levelled(blocks, outline)
  blocks = noted(flowing(blocks, doc.words))
  await breathe()

  // ---- Where each page starts
  const seen = new Set()
  const label = (page) => doc.numbers.get(page) ?? (doc.ahead != null && page + doc.ahead > 0 ? String(page + doc.ahead) : String(page))
  for (const b of blocks) {
    if (!seen.has(b.page)) b.starts = pageMark(b.page, label(b.page))
    seen.add(b.page)
    for (const s of b.spans ?? []) if (s.page) seen.add(s.page)
  }

  // ---- What the contents and the links lead to
  /** What a link means: it leads a little above the first line of it, and in a page of columns to the left of it. */
  const blockAt = ({ page, y, x }) => {
    if (!y) return null
    const there = blocks.filter((b) => b.page === page && !b.from && b.y1 !== undefined).sort((a, b) => a.y0 - b.y0)
    const beside = x === undefined ? [] : there.filter((b) => b.x1 > x + 5 && b.x0 < x + doc.body * 6)
    const list = beside.length ? beside : there
    const line = doc.body
    // In the middle of a long paragraph, or else the next one.
    return list.find((b) => y > b.y0 + line * 0.5 && y < b.y1 - line * 1.4) ?? list.find((b) => b.y0 > y - line * 0.5) ?? list.findLast((b) => b.y1 > y - 2)
  }
  const entries = []
  const headings = blocks.filter((b) => b.type === 'heading')
  if (outline.length > 1)
    for (const o of outline) {
      const key = plain(o.title)
      const heading = headings.find((h) => Math.abs(h.page - (o.page ?? h.page)) < 2 && !entries.some((e) => e.to === h) && (plain(titleOf(h.spans)) === key || (key.length > 4 && plain(titleOf(h.spans)).endsWith(key))))
      if (heading || o.page) entries.push({ title: o.title, level: o.level, to: heading ?? blockAt(o) ?? { page: o.page } })
    }
  // Those the reader made a heading of belong in the contents, too.
  for (const h of headings) {
    if (h.level > 3 || entries.some((e) => e.to === h) || (outline.length > 1 && !h.fixed)) continue
    const title = titleOf(h.spans)
    if (title) entries.push({ title, level: h.level, to: h })
  }
  const order = new Map(blocks.map((b, i) => [b, i]))
  const firstOn = new Map()
  for (const b of blocks) if (!firstOn.has(b.page)) firstOn.set(b.page, b)
  const last = Math.max(...pages.map((p) => p.number), 0)
  // A page without anything on it is not in the book: the next one is.
  const placeIn = (to) => {
    if (order.has(to)) return order.get(to)
    for (let n = to.page; n <= last; n++) if (firstOn.has(n)) return order.get(firstOn.get(n))
    return order.size
  }
  entries.sort((a, b) => placeIn(a.to) - placeIn(b.to))

  const wanted = new Map()
  for (const b of blocks)
    for (const s of [...(b.spans ?? []), ...(b.rows ?? []).flat().flatMap((c) => c.spans)])
      if (s.href?.page) {
        const block = blockAt(s.href)
        if (block) {
          block.wanted = true
          wanted.set(s.href, block)
        }
      }
  for (const e of entries) if (order.has(e.to)) e.to.wanted = true

  // ---- The files
  const top = Math.min(...entries.map((e) => e.level), 9)
  const starts = new Set(entries.filter((e) => e.level === top).map((e) => (order.has(e.to) ? e.to : firstOn.get(e.to.page))))
  // Without any headings, one entry is not a chapter.
  const chapters = (blocks.length ? chaptersOf(blocks, starts.size > 1 || headings.length ? starts : new Set()) : [[]]).map((list, i) => ({ name: `part-${String(i + 1).padStart(3, '0')}.xhtml`, blocks: list }))
  const fileOfBlock = new Map(chapters.flatMap((c) => c.blocks.map((b) => [b, c.name])))
  const fileOfPage = new Map()
  for (const c of chapters)
    for (const b of c.blocks) {
      if (b.starts) fileOfPage.set(b.page, c.name)
      for (const s of b.spans ?? []) if (s.page) fileOfPage.set(s.page, c.name)
    }
  const place = (to) => {
    const block = to.type ? to : wanted.get(to)
    if (block && fileOfBlock.has(block)) return `${fileOfBlock.get(block)}#b${block.id}`
    // A page without anything on it is not there: the next one is.
    for (let n = to.page; n <= last; n++) if (fileOfPage.has(n)) return `${fileOfPage.get(n)}#p${n}`
    return null
  }

  const pictures = await pdf.pictures(wantedIn(blocks, heldAs), quality, { progress: (part) => progress(part * 0.9), stopped })
  if (!pictures) return null
  const image = (b) => {
    const file = pictures.get(b.id)
    if (!file) return null
    const width = b.x1 - b.x0
    // A formula is as large as the words around it, and a picture as wide as it is beside a column of text.
    const share = Math.min(100, Math.round((width / doc.measure) * 100))
    return { name: file.name, wide: b.formula ? `${(width / doc.body).toFixed(1)}em` : `${share > 85 ? 100 : Math.max(share, 12)}%` }
  }
  const at = { place, label, image }
  for (const c of chapters) {
    c.html = blocksHtml(c.blocks, at)
    const heading = c.blocks.find((b) => b.type === 'heading')
    c.title = heading ? titleOf(heading.spans) : about.title
    await breathe()
  }

  let cover = null
  if (about.cover) {
    const page = about.cover.page ?? about.cover
    const view = await pdf.view(page, heldAs(page).turn)
    const box = about.cover.page ? about.cover : { x0: 0, y0: 0, x1: view.width, y1: view.height }
    const { type, ending, bytes } = await pdf.picture(page, heldAs(page), box, { scale: 1600 / (box.y1 - box.y0), most: 1600 })
    cover = { name: `images/cover.${ending}`, type, bytes }
  }
  if (stopped?.()) return null

  // Most paragraphs of a book start either further in, or after a space.
  const count = (why) => blocks.filter((b) => b.type === 'paragraph' && b.why === why).length
  const bytes = await epubOf({
    ...about,
    indented: count('indent') >= count('gap') * 0.8,
    chapters,
    entries: entries.map((e) => ({ title: e.title, level: e.level, href: place(e.to) })).filter((e) => e.href),
    images: [...pictures.values()],
    cover,
    pages: [...fileOfPage].sort((a, b) => a[0] - b[0]).map(([n, file]) => ({ label: label(n), href: `${file}#p${n}` })),
  })
  progress(1)
  const name = about.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Book'
  return { name: `${name}.epub`, bytes }
}
