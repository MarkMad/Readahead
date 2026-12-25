import { unpackBzz } from './bzz.ts'

/**
 * What a DjVu file says about itself, read without drawing anything: how big its pages are, its table of contents, its
 * title. The pages are drawn by djvu-rs (djvu.worker.ts).
 *
 * The file is made of chunks: a name of four letters, a length, and that many bytes (an even number of them). A chunk
 * called FORM holds others: FORM DJVU is a page, FORM DJVM a book of them, with a directory (DIRM) of where each one is.
 */

/** Why a file cannot be read, for the page to say in the reader's language (djvu.ts). */
export type DjvuRefusal = 'djvu-pieces'

export interface DjvuPage {
  /** In dots, as it is looked at (some scans are lying on their side in the file). */
  width: number
  height: number
  /** Dots to an inch. */
  dpi: number
}
export interface OutlineItem {
  title: string
  /** The page it is on, from 0, as the first of a list, which is how a PDF has it; null if the file does not say. */
  dest: [number] | null
  items: OutlineItem[]
}
export interface DjvuInfo {
  pages: DjvuPage[]
  outline: OutlineItem[] | null
  title: string
  author: string
}

/** The finest a page can be told to be. djvu-rs draws a page at a whole number of dots to an inch: see `readDjvu`. */
export const FINEST = 6000

const name = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

interface Chunk {
  id: string
  /** Where its bytes are. */
  from: number
  to: number
}
function chunksOf(view: DataView, bytes: Uint8Array, from: number, to: number): Chunk[] {
  const chunks: Chunk[] = []
  for (let at = from; at + 8 <= to; ) {
    const end = at + 8 + view.getUint32(at + 4)
    chunks.push({ id: name(bytes, at), from: at + 8, to: Math.min(end, to) })
    at = end + (end & 1)
  }
  return chunks
}

/** Old files have their text in the alphabet of the Windows they were made on. */
function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Throws a `DjvuRefusal` as the message of an error if the file cannot be read. */
export function readDjvu(bytes: Uint8Array): DjvuInfo {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // "AT&T", then one chunk that holds all the others.
  const start = name(bytes, 0) === 'AT&T' ? 4 : 0
  if (name(bytes, start) !== 'FORM') throw new Error('This is not a DjVu file')
  const all = chunksOf(view, bytes, start, bytes.length)[0]!
  const kind = name(bytes, all.from)
  const info: DjvuInfo = { pages: [], outline: null, title: '', author: '' }

  const readPage = (form: Chunk) => {
    const parts = chunksOf(view, bytes, form.from + 4, form.to)
    const head = parts.find((c) => c.id === 'INFO')
    if (!head || head.to - head.from < 4) return
    let [width, height] = [view.getUint16(head.from), view.getUint16(head.from + 2)]
    let dpi = 300
    if (head.to - head.from >= 8) {
      const said = view.getUint16(head.from + 6, true)
      if (said >= 25 && said <= FINEST) dpi = said
      // So that a page can be drawn at (nearly) any size, and not only at whole steps of its own few dots.
      view.setUint16(head.from + 6, FINEST, true)
    }
    const turned = head.to - head.from >= 10 ? bytes[head.from + 9]! & 7 : 0
    if (turned === 5 || turned === 6) [width, height] = [height, width]
    info.pages.push({ width: width || 1, height: height || 1, dpi })
    readTitle(parts)
  }
  /** The title and the author are among the notes on a page (mostly the first), or among those all pages share. */
  const readTitle = (parts: Chunk[]) => {
    for (const { id, from, to } of parts) {
      if (info.title || (id !== 'ANTa' && id !== 'ANTz')) continue
      try {
        const notes = decode(id === 'ANTz' ? unpackBzz(bytes.subarray(from, to)) : bytes.subarray(from, to))
        const said = /\(metadata\b[\s\S]*/i.exec(notes)?.[0] ?? ''
        const field = (key: string) => (new RegExp(`\\(${key}\\s+"((?:[^"\\\\]|\\\\[\\s\\S])*)"`, 'i').exec(said)?.[1] ?? '').replace(/\\([0-7]{3}|[\s\S])/g, (_, c: string) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : c)).trim()
        info.title = field('title')
        info.author ||= field('author')
      } catch (e) {
        console.warn('The notes on a DjVu page could not be read', e)
      }
    }
  }

  if (kind === 'DJVU') readPage(all)
  if (kind !== 'DJVM') return info

  const chunks = chunksOf(view, bytes, all.from + 4, all.to)
  const directory = chunks.find((c) => c.id === 'DIRM')
  if (!directory) throw new Error('This DjVu file has no list of its pages')
  // The high bit says that the pages are in this file; else each is in a file of its own.
  if (!(bytes[directory.from]! & 0x80)) throw new Error('djvu-pieces' satisfies DjvuRefusal)
  const count = view.getUint16(directory.from + 1)
  const names = new Map<string, number>()
  const list = unpackBzz(bytes.subarray(directory.from + 3 + count * 4, directory.to))
  // The sizes of the parts (three bytes each), what each is, then their names, one after another with a zero between.
  const words = list.subarray(count * 4)
  let at = 0
  const word = () => {
    const end = words.indexOf(0, at)
    const text = decode(words.subarray(at, end < 0 ? undefined : end))
    at = end < 0 ? words.length : end + 1
    return text
  }
  const shared: Chunk[] = []
  for (let i = 0; i < count; i++) {
    const flags = list[count * 3 + i] ?? 0
    const ids = [word(), flags & 0x80 ? word() : '', flags & 0x40 ? word() : '']
    const offset = view.getUint32(directory.from + 3 + i * 4)
    const form = offset + 12 <= bytes.length && chunksOf(view, bytes, offset, bytes.length)[0]
    if (!form || form.id !== 'FORM') continue
    if ((flags & 0x3f) === 1) {
      for (const id of ids) if (id && !names.has(id)) names.set(id, info.pages.length)
      readPage(form)
    } else if ((flags & 0x3f) === 3) shared.push(form)
  }
  for (const form of shared) readTitle(chunksOf(view, bytes, form.from + 4, form.to))

  const contents = chunks.find((c) => c.id === 'NAVM')
  if (contents) {
    try {
      info.outline = readOutline(unpackBzz(bytes.subarray(contents.from, contents.to)), names, info.pages.length)
    } catch (e) {
      console.warn('The contents of a DjVu book could not be read', e)
    }
  }
  return info
}

/** `names`: the pages by the names they have in the file, which links may use in place of a number. */
export function readOutline(bytes: Uint8Array, names: Map<string, number>, pages: number): OutlineItem[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const total = view.getUint16(0)
  let at = 2
  let read = 0
  const text = () => {
    const from = at + 3
    at = from + (view.getUint16(at) << 8) + bytes[at + 2]!
    if (at > bytes.length) throw new Error('The contents end too early')
    return decode(bytes.subarray(from, at))
  }
  const pageOf = (url: string): [number] | null => {
    if (!url.startsWith('#')) return null
    const to = url.slice(1).replace(/\?.*/, '')
    const page = names.get(to) ?? (/^\d+$/.test(to) ? Number(to) - 1 : -1)
    return page >= 0 && page < pages ? [page] : null
  }
  const item = (depth: number): OutlineItem => {
    if (depth > 100) throw new Error('The contents are too deep')
    const inside = bytes[at++]!
    const title = text().replace(/\s+/g, ' ').trim()
    const dest = pageOf(text())
    read++
    const items = Array.from({ length: inside }, () => item(depth + 1))
    // One that only holds others together leads to the first of them.
    return { title, dest: dest ?? items[0]?.dest ?? null, items }
  }
  const items: OutlineItem[] = []
  while (read < total && at < bytes.length) items.push(item(0))
  return items
}

/** A piece of text on a page, in dots from its top left corner: mostly a word, in some files a whole line. */
export interface Zone {
  t: string
  x: number
  y: number
  w: number
  h: number
}
/** The same as pdf.js has it, in points (72 to an inch) from the bottom left corner of the page. */
export interface TextItem {
  str: string
  dir: 'ltr'
  transform: number[]
  width: number
  height: number
  fontName: string
  hasEOL: boolean
}

/** How much of a letter's height is above the line it stands on, in the font pdf.js measures with. */
const ASCENT = 0.81
const NO_SPACES = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/

/**
 * The words of a page as pdf.js lists those of a PDF. A word's box in the file is as high as its letters ("on" is lower
 * than "tall"), so all in a line get the height of the line: else a highlight over them would have a ragged edge.
 */
export function textItems(zones: Zone[], page: DjvuPage): TextItem[] {
  const lines: Zone[][] = []
  let line: Zone[] = []
  let [top, bottom] = [0, 0]
  for (const zone of zones) {
    const t = zone.t.replace(/[\s\x00-\x1f]+/g, ' ').trim()
    if (!t || zone.w <= 0 || zone.h <= 0) continue
    const last = line.at(-1)
    // Some files give every word the box of the whole line.
    if (last && last.x === zone.x && last.y === zone.y && last.w === zone.w && last.h === zone.h) {
      last.t += ` ${t}`
      continue
    }
    const shared = Math.min(bottom, zone.y + zone.h) - Math.max(top, zone.y)
    const onward = last && (RIGHT_TO_LEFT.test(t) ? zone.x < last.x : zone.x > last.x)
    if (last && onward && shared > Math.min(bottom - top, zone.h) / 2) {
      line.push({ ...zone, t })
      top = Math.min(top, zone.y)
      bottom = Math.max(bottom, zone.y + zone.h)
    } else {
      lines.push((line = [{ ...zone, t }]))
      ;[top, bottom] = [zone.y, zone.y + zone.h]
    }
  }

  const k = 72 / page.dpi
  return lines.flatMap((words) => {
    const usual = words.map((w) => w.h).sort((a, b) => a - b)[words.length >> 1]!
    // Not by a letter that is as high as three lines, as the first of a chapter can be.
    const plain = words.filter((w) => w.h <= usual * 1.6)
    const top = Math.min(...plain.map((w) => w.y))
    const bottom = Math.max(...plain.map((w) => w.y + w.h))
    return words.map((word, i): TextItem => {
      const next = words[i + 1]
      const [y, h] = plain.includes(word) ? [top, bottom - top] : [word.y, word.h]
      const space = next && !(NO_SPACES.test(word.t.at(-1)!) && NO_SPACES.test(next.t[0]!))
      // With the space after it, so what is selected or marked has no gaps.
      const width = space && next.x > word.x ? Math.max(word.w, next.x - word.x) : word.w
      return {
        str: word.t + (space ? ' ' : ''),
        dir: 'ltr',
        transform: [h * k, 0, 0, h * k, word.x * k, (page.height - y - h * ASCENT) * k],
        width: width * k,
        height: h * k,
        fontName: 'text',
        hasEOL: !next,
      }
    })
  })
}
