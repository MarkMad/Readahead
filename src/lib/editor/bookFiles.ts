import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'

// A book opened for editing (BookEditor): the files it is made of, the text ones as text. An EPUB is a zip of XHTML
// chapters, styles, pictures and fonts, listed in its package file (the OPF) and read in the order of its spine. An
// FB2, a text or a Markdown book is one file. Saving puts the zip together again, the `mimetype` entry first and
// uncompressed, as EPUB readers expect.

export type FileKind = 'text' | 'style' | 'image' | 'font' | 'other'

export interface BookFile {
  /** Its path inside the book ("OEBPS/Text/ch01.xhtml"); for a book of one file, its name. */
  path: string
  kind: FileKind
  mediaType: string
  /** The text of a file that can be edited as text; null for pictures, fonts and the like. */
  text: string | null
  bytes: Uint8Array
  /** Its place in the reading order (the spine), or -1 when it is not read in turn. */
  order: number
}

export interface EditableBook {
  format: 'epub' | 'fb2' | 'txt' | 'md'
  files: BookFile[]
  /** The package file's path, for an EPUB. */
  opf: string | null
}

export const EDITABLE_FORMATS = ['epub', 'fb2', 'txt', 'md', 'markdown']

const TEXT_TYPES = /xhtml|html|xml|css|javascript|text\/|svg|x-dtbncx|oebps-package/

function kindOf(mediaType: string, path: string): FileKind {
  if (/xhtml|text\/html/.test(mediaType)) return 'text'
  if (/css/.test(mediaType)) return 'style'
  if (/^image\//.test(mediaType)) return 'image'
  if (/font|opentype|truetype|woff/.test(mediaType) || /\.(ttf|otf|woff2?)$/i.test(path)) return 'font'
  return 'other'
}

function guessType(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  const known: Record<string, string> = {
    xhtml: 'application/xhtml+xml', html: 'text/html', htm: 'text/html', css: 'text/css', opf: 'application/oebps-package+xml',
    ncx: 'application/x-dtbncx+xml', xml: 'application/xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff',
    woff2: 'font/woff2', js: 'text/javascript', txt: 'text/plain',
  }
  return known[ext] ?? 'application/octet-stream'
}

/** `href` (as written in `base`) as a path from the book's root. */
export function resolvePath(base: string, href: string): string {
  const clean = decodeURIComponent(href.split('#')[0]!.split('?')[0]!)
  if (!clean) return base
  const parts = clean.startsWith('/') ? [] : base.split('/').slice(0, -1)
  for (const p of clean.replace(/^\//, '').split('/')) {
    if (p === '..') parts.pop()
    else if (p !== '.' && p !== '') parts.push(p)
  }
  return parts.join('/')
}

/** How `to` is written from inside `from`: "../Images/a.jpg". */
export function relativePath(from: string, to: string): string {
  const a = from.split('/').slice(0, -1)
  const b = to.split('/')
  let i = 0
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/')
}

export function openBook(bytes: Uint8Array, format: string): EditableBook {
  if (format === 'epub') return openEpub(bytes)
  const f = format === 'markdown' ? 'md' : (format as EditableBook['format'])
  const name = `book.${f}`
  const mediaType = f === 'fb2' ? 'application/x-fictionbook+xml' : f === 'md' ? 'text/markdown' : 'text/plain'
  return { format: f, opf: null, files: [{ path: name, kind: 'text', mediaType, text: decode(bytes), bytes, order: 0 }] }
}

function decode(bytes: Uint8Array): string {
  const text = new TextDecoder('utf-8').decode(bytes)
  // An FB2 in another encoding says so in its first line.
  const declared = /^<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(text)?.[1]
  if (declared && !/utf-?8/i.test(declared)) {
    try {
      return new TextDecoder(declared).decode(bytes).replace(/(<\?xml[^>]*encoding=["'])[\w-]+/i, '$1utf-8')
    } catch {
      /* an encoding the browser does not know: as UTF-8 */
    }
  }
  return text.replace(/^﻿/, '')
}

function openEpub(bytes: Uint8Array): EditableBook {
  const entries = unzipSync(bytes)
  const container = entries['META-INF/container.xml']
  const opf = container
    ? (new DOMParser().parseFromString(strFromU8(container), 'application/xml').querySelector('rootfile')?.getAttribute('full-path') ?? null)
    : null
  const listed = new Map<string, { mediaType: string; id: string }>()
  const spine: string[] = []
  if (opf && entries[opf]) {
    const doc = new DOMParser().parseFromString(strFromU8(entries[opf]), 'application/xml')
    for (const item of doc.querySelectorAll('manifest > item')) {
      const href = item.getAttribute('href')
      if (href) listed.set(resolvePath(opf, href), { mediaType: item.getAttribute('media-type') ?? guessType(href), id: item.getAttribute('id') ?? '' })
    }
    const ids = new Map([...listed].map(([path, v]) => [v.id, path]))
    for (const ref of doc.querySelectorAll('spine > itemref')) {
      const path = ids.get(ref.getAttribute('idref') ?? '')
      if (path) spine.push(path)
    }
  }
  const files: BookFile[] = []
  for (const [path, data] of Object.entries(entries)) {
    if (path.endsWith('/')) continue
    const mediaType = listed.get(path)?.mediaType ?? guessType(path)
    const kind = kindOf(mediaType, path)
    const isText = TEXT_TYPES.test(mediaType) && path !== 'mimetype'
    files.push({ path, kind, mediaType, text: isText ? strFromU8(data) : null, bytes: data, order: spine.indexOf(path) })
  }
  return { format: 'epub', opf, files }
}

/** The book's file again, with the edits. */
export function saveBook(book: EditableBook): Uint8Array {
  const bytesOf = (f: BookFile) => (f.text != null ? strToU8(f.text) : f.bytes)
  if (book.format !== 'epub') return bytesOf(book.files[0]!)
  // The mimetype entry first and stored as it is: that is how a reader knows the zip is an EPUB.
  const zip: Zippable = { mimetype: [strToU8('application/epub+zip'), { level: 0 }] }
  for (const f of book.files) {
    if (f.path === 'mimetype') continue
    const compressed = f.kind !== 'image' && f.kind !== 'font'
    zip[f.path] = [bytesOf(f), { level: compressed ? 6 : 0 }]
  }
  return zipSync(zip)
}

/** The files in the order to list them: the chapters as they are read, then the rest by kind and name. */
export function listed(book: EditableBook): BookFile[] {
  const rank: Record<FileKind, number> = { text: 0, style: 1, image: 2, font: 3, other: 4 }
  return [...book.files].sort(
    (a, b) =>
      rank[a.kind] - rank[b.kind] ||
      (a.order < 0 ? 1e9 : a.order) - (b.order < 0 ? 1e9 : b.order) ||
      a.path.localeCompare(b.path, undefined, { numeric: true }),
  )
}

/** A chapter's title, for the list: its first heading, else its <title>, else its file name. */
export function chapterName(f: BookFile): string {
  const name = f.path.split('/').pop() ?? f.path
  if (f.kind !== 'text' || !f.text) return name
  const heading = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(f.text)?.[1] ?? /<title>([\s\S]*?)<\/title>/i.exec(f.text)?.[1]
  const clean = heading?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return clean ? clean.slice(0, 80) : name
}
