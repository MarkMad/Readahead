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

// ---- the table of contents ----------------------------------------------------------------------------------------

export interface TocEntry {
  label: string
  depth: number
  /** The file it is in. */
  path: string
  /** Where in the preview it is, as a CSS selector; none for the file's top. */
  target: string | null
}

const xml = (text: string) => new DOMParser().parseFromString(text, 'application/xml')
const byPath = (book: EditableBook, path: string) => book.files.find((f) => f.path === path)

/** The book's own table of contents: an EPUB's nav page (or, in an older one, its NCX), an FB2's sections, a Markdown book's headings. */
export function tocOf(book: EditableBook): TocEntry[] {
  if (book.format === 'epub') return epubToc(book)
  const file = book.files[0]
  if (!file?.text) return []
  if (book.format === 'fb2') return fb2Toc(file)
  if (book.format === 'md') {
    const out: TocEntry[] = []
    const re = /^(#{1,4})[ \t]+(.+)$/gm
    for (let m = re.exec(file.text); m; m = re.exec(file.text)) {
      // The preview's paragraphs are named by where they start in the text.
      out.push({ label: m[2]!.replace(/#+\s*$/, '').trim(), depth: m[1]!.length - 1, path: file.path, target: `[data-i^="${m.index}:"]` })
    }
    return out
  }
  return []
}

function epubToc(book: EditableBook): TocEntry[] {
  const opf = book.opf ? byPath(book, book.opf) : null
  if (!opf?.text) return []
  const pkg = xml(opf.text)
  const items = Array.from(pkg.querySelectorAll('manifest > item'))
  const nav = items.find((i) => (i.getAttribute('properties') ?? '').split(/\s+/).includes('nav'))
  const entry = (base: string, href: string, label: string, depth: number): TocEntry => {
    const [file, id] = href.split('#')
    return { label: label.replace(/\s+/g, ' ').trim(), depth, path: resolvePath(base, file!), target: id ? `[id="${CSS.escape(decodeURIComponent(id))}"]` : null }
  }
  const navPath = nav ? resolvePath(book.opf!, nav.getAttribute('href') ?? '') : ''
  const navFile = navPath ? byPath(book, navPath) : null
  if (navFile?.text) {
    const doc = new DOMParser().parseFromString(navFile.text, 'application/xhtml+xml')
    const navs = Array.from(doc.getElementsByTagName('nav'))
    const toc = navs.find((n) => n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') === 'toc' || n.getAttribute('epub:type') === 'toc') ?? navs[0]
    const out: TocEntry[] = []
    const walk = (ol: Element, depth: number) => {
      for (const li of Array.from(ol.children).filter((e) => e.localName === 'li')) {
        const a = Array.from(li.children).find((e) => e.localName === 'a' || e.localName === 'span')
        if (a) out.push(entry(navPath, a.getAttribute('href') ?? '', a.textContent ?? '', depth))
        const inner = Array.from(li.children).find((e) => e.localName === 'ol')
        if (inner) walk(inner, depth + 1)
      }
    }
    const ol = toc ? Array.from(toc.getElementsByTagName('ol'))[0] : null
    if (ol) walk(ol, 0)
    if (out.length) return out.filter((e) => e.path && byPath(book, e.path))
  }
  // An EPUB 2: the NCX the spine names.
  const ncxId = pkg.querySelector('spine')?.getAttribute('toc')
  const ncxItem = items.find((i) => i.getAttribute('id') === ncxId) ?? items.find((i) => i.getAttribute('media-type') === 'application/x-dtbncx+xml')
  const ncxPath = ncxItem ? resolvePath(book.opf!, ncxItem.getAttribute('href') ?? '') : ''
  const ncx = ncxPath ? byPath(book, ncxPath)?.text : null
  if (!ncx) return []
  const out: TocEntry[] = []
  const walk = (parent: Element, depth: number) => {
    for (const point of Array.from(parent.children).filter((e) => e.localName === 'navPoint')) {
      const label = Array.from(point.getElementsByTagName('text'))[0]?.textContent ?? ''
      const src = Array.from(point.children).find((e) => e.localName === 'content')?.getAttribute('src') ?? ''
      out.push(entry(ncxPath, src, label, depth))
      walk(point, depth + 1)
    }
  }
  const map = Array.from(xml(ncx).getElementsByTagName('navMap'))[0]
  if (map) walk(map, 0)
  return out.filter((e) => e.path && byPath(book, e.path))
}

function fb2Toc(file: BookFile): TocEntry[] {
  const root = xml(file.text!).documentElement
  const out: TocEntry[] = []
  const walk = (el: Element, path: string, depth: number) => {
    Array.from(el.children).forEach((child, i) => {
      if (child.localName !== 'section') return
      const here = `${path}.${i}`
      const title = Array.from(child.children).find((e) => e.localName === 'title')
      const label = (title?.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (label) out.push({ label, depth, path: file.path, target: `[data-p="${here}"]` })
      walk(child, here, label ? depth + 1 : depth)
    })
  }
  Array.from(root.children).forEach((el, i) => {
    if (el.localName === 'body' && !el.getAttribute('name')) walk(el, String(i), 0)
  })
  return out
}

// ---- adding and taking away files (an EPUB) ---------------------------------------------------------------------

/** Files a book cannot do without: never offered for deleting. */
export const isEssential = (book: EditableBook, f: BookFile) =>
  f.path === 'mimetype' || f.path === 'META-INF/container.xml' || f.path === book.opf

/** Change the package file (the OPF), keeping its first line as it was. */
function editOpf(book: EditableBook, change: (pkg: Document) => void) {
  const opf = book.opf ? byPath(book, book.opf) : null
  if (!opf?.text) return
  const pkg = xml(opf.text)
  change(pkg)
  const prolog = /^\s*<\?xml[^>]*\?>\s*/.exec(opf.text)?.[0] ?? ''
  opf.text = prolog + new XMLSerializer().serializeToString(pkg).replace(/^<\?xml[^>]*\?>\s*/, '')
}

export function removeFile(book: EditableBook, path: string) {
  book.files = book.files.filter((f) => f.path !== path)
  editOpf(book, (pkg) => {
    const item = Array.from(pkg.querySelectorAll('manifest > item')).find((i) => resolvePath(book.opf!, i.getAttribute('href') ?? '') === path)
    if (!item) return
    const id = item.getAttribute('id')
    for (const ref of Array.from(pkg.querySelectorAll('spine > itemref'))) if (ref.getAttribute('idref') === id) removeLine(ref)
    removeLine(item)
  })
  renumberSpine(book)
}

/** Where a new file of this kind goes: beside the book's others of its kind, else beside its package file. */
export function folderFor(book: EditableBook, kind: FileKind): string {
  const same = book.files.find((f) => f.kind === kind)
  const base = same?.path ?? book.opf ?? ''
  return base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : ''
}

/** `name` in `folder`, numbered if a file there already has it. */
export function freePath(book: EditableBook, folder: string, name: string): string {
  const clean = name.replace(/[\\/:*?"<>|#%]+/g, '-').trim() || 'file'
  const dot = clean.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, '']
  let path = folder + clean
  for (let n = 2; byPath(book, path); n++) path = `${folder}${stem}-${n}${ext}`
  return path
}

/** Add a file to the book; a chapter is read after `after` (or at the end). */
export function addFile(book: EditableBook, path: string, data: Uint8Array | string, after?: string): BookFile {
  const mediaType = guessType(path)
  const kind = kindOf(mediaType, path)
  const isText = typeof data === 'string'
  const file: BookFile = { path, kind, mediaType, text: isText ? data : null, bytes: isText ? strToU8(data) : data, order: -1 }
  book.files = [...book.files, file]
  editOpf(book, (pkg) => {
    const manifest = pkg.querySelector('manifest')
    if (!manifest) return
    const ns = pkg.documentElement.namespaceURI
    const taken = new Set(Array.from(pkg.querySelectorAll('[id]')).map((e) => e.getAttribute('id')))
    let id = path.split('/').pop()!.replace(/[^\w.-]/g, '_').replace(/^(\d)/, 'f$1')
    for (let n = 2; taken.has(id); n++) id = `${id.replace(/-\d+$/, '')}-${n}`
    const item = pkg.createElementNS(ns, 'item')
    item.setAttribute('id', id)
    item.setAttribute('href', relativePath(book.opf!, path))
    item.setAttribute('media-type', mediaType)
    manifest.append(pkg.createTextNode('\n    '), item)
    if (kind !== 'text') return
    const spine = pkg.querySelector('spine')
    if (!spine) return
    const ref = pkg.createElementNS(ns, 'itemref')
    ref.setAttribute('idref', id)
    const afterId = after
      ? Array.from(pkg.querySelectorAll('manifest > item')).find((i) => resolvePath(book.opf!, i.getAttribute('href') ?? '') === after)?.getAttribute('id')
      : null
    const prev = afterId ? Array.from(pkg.querySelectorAll('spine > itemref')).find((r) => r.getAttribute('idref') === afterId) : null
    if (prev) prev.after(pkg.createTextNode('\n    '), ref)
    else spine.append(pkg.createTextNode('\n    '), ref)
  })
  renumberSpine(book)
  return file
}

/** Each chapter's place in the reading order, again from the package file. */
/** Take `el` out with the line break and indent before it, so the file reads as it did before it was added. */
function removeLine(el: Element) {
  const before = el.previousSibling
  if (before?.nodeType === Node.TEXT_NODE && !before.textContent?.trim()) before.remove()
  el.remove()
}

function renumberSpine(book: EditableBook) {
  const opf = book.opf ? byPath(book, book.opf) : null
  if (!opf?.text) return
  const pkg = xml(opf.text)
  const ids = new Map(Array.from(pkg.querySelectorAll('manifest > item')).map((i) => [i.getAttribute('id'), resolvePath(book.opf!, i.getAttribute('href') ?? '')]))
  const spine = Array.from(pkg.querySelectorAll('spine > itemref')).map((r) => ids.get(r.getAttribute('idref')))
  for (const f of book.files) f.order = spine.indexOf(f.path)
}

/** A new, empty chapter's code, styled as the book's chapters are. */
export function newChapter(book: EditableBook, path: string, title: string): string {
  const styles = book.files.filter((f) => f.kind === 'style').map((f) => `  <link rel="stylesheet" type="text/css" href="${relativePath(path, f.path)}"/>`)
  const esc = title.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head>
  <title>${esc}</title>
${styles.join('\n')}
</head>
<body>
  <h2>${esc}</h2>
  <p></p>
</body>
</html>
`
}

// ---- renaming a file (an EPUB) ------------------------------------------------------------------------------------

/** Links in a file's code to other files: attributes (href, src…) and a style's url() and @import. Each has four
 *  groups (before, quote, the link, after), the last empty where nothing follows the quote. */
const LINKS = [
  /(\s(?:href|src|xlink:href|full-path|poster|data)\s*=\s*)(["'])(.*?)\2()/g,
  /(url\(\s*)(["']?)([^"')]+)\2(\s*\))/g,
  /(@import\s+)(["'])(.*?)\2()/g,
]

/** Rename the file at `path` to `name` in its own folder, and every link to it in the book's other files, the package
 *  file and the contents among them, with it. Says the new path, or null if a file there has that name already. */
export function renameFile(book: EditableBook, path: string, name: string): string | null {
  const file = byPath(book, path)
  if (!file) return null
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
  const clean = name.replace(/[\\/:*?"<>|#%]+/g, '-').trim()
  if (!clean) return null
  const to = folder + clean
  if (to === path) return path
  if (byPath(book, to)) return null
  for (const f of book.files) {
    if (f.text == null || f === file) continue
    let text = f.text
    for (const re of LINKS) {
      text = text.replace(re, (whole, before: string, quote: string, href: string, after: string) => {
        if (/^[a-z][\w+.-]*:/i.test(href) || href.startsWith('#')) return whole
        if (resolvePath(f.path, href) !== path) return whole
        const rest = /[#?].*$/.exec(href)?.[0] ?? ''
        const written = relativePath(f.path, to).split('/').map(encodeURIComponent).join('/')
        return `${before}${quote}${written}${rest}${quote}${after}`
      })
    }
    if (text !== f.text) {
      f.text = text
      f.bytes = strToU8(text)
    }
  }
  // Its type stays: a new ending does not make a PNG a JPEG, and the package file still says what it is.
  file.path = to
  return to
}
