import { Marked, type Token, type TokensList } from 'marked'
import { resolvePath, type BookFile, type EditableBook } from './bookFiles'

// The preview of the file being edited (BookEditor): the chapter as a reader shows it, with the book's own styles,
// pictures and fonts. Every element of it carries `data-p`, its place in the file's code (the indexes of the elements
// down from the root), so a paragraph changed in the preview can be put back in the code, and nowhere else.
//
// A text or Markdown book has no elements of its own: its preview is made of its paragraphs, each with `data-i`, its
// number, and it is edited a paragraph at a time as text.

export type EditMode = 'book' | 'inline' | 'paragraph' | null

export interface Preview {
  /** What the preview frame loads. */
  url: string
  /** What is wrong with the file's code, when it does not parse: it is then shown as well as it can be, not edited. */
  error: string | null
  edit: EditMode
}

const XHTML = 'http://www.w3.org/1999/xhtml'
const XLINK = 'http://www.w3.org/1999/xlink'

/** Blob URLs for the book's pictures, fonts and styles, made once and let go when the editor closes. */
export class Resources {
  private urls = new Map<string, { key: unknown; url: string }>()
  constructor(private book: EditableBook) {}

  /** A URL for the file at `path`; a style's own url()s point at the book's files too. */
  url(path: string): string | null {
    const file = this.book.files.find((f) => f.path === path)
    if (!file) return null
    const key = file.text ?? file.bytes
    const kept = this.urls.get(path)
    if (kept?.key === key) return kept.url
    if (kept) URL.revokeObjectURL(kept.url)
    const body = file.kind === 'style' && file.text != null ? this.rewriteCss(file.text, path) : file.text ?? file.bytes
    const url = URL.createObjectURL(new Blob([body as BlobPart], { type: file.mediaType }))
    this.urls.set(path, { key, url })
    return url
  }

  /** `keep`: what the book says goes along after a "#ra=" the browser ignores, for `originalCss` to put back. */
  rewriteCss(css: string, base: string, keep = false): string {
    return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (whole, quote: string, href: string) => {
      if (/^(data|blob|https?):/i.test(href)) return whole
      const url = this.url(resolvePath(base, href))
      return url ? `url("${url}${keep ? `#ra=${encodeURIComponent(quote + href + quote).replace(/'/g, '%27')}` : ''}")` : whole
    })
  }

  /** A page of its own, for the preview; let go with the rest. */
  page(body: string, type: string): string {
    const url = URL.createObjectURL(new Blob([body], { type }))
    this.urls.set(`#page${this.urls.size}`, { key: null, url })
    return url
  }

  dispose() {
    for (const { url } of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
  }
}

// A sheet of paper under the book's own styles, which come after it and win.
const PAPER = `html{background:#fbfaf6;color:#1d1b18}
body{box-sizing:border-box;max-width:40em;margin:0 auto;padding:1.8em 1.6em 45vh;font-family:Georgia,'Times New Roman',serif;line-height:1.6;overflow-wrap:break-word}
img,svg{max-width:100%;height:auto}
hr{border:none;border-top:1px solid #d5cfc3;margin:1.6em auto;width:45%}`
// The paragraph being edited (FB2/text), and clean focus/caret styling for full Book View (EPUB).
const MARKS = `.ra-editing{outline:2px solid #3b82f6 !important;outline-offset:4px !important;border-radius:2px;background:rgb(59 130 246 / .06) !important}
.ra-editing:focus{outline-color:#2563eb !important}
html.ra-can-edit [data-p]:not(html,body,section,div:has(> [data-p])):hover,html.ra-can-edit [data-i]:hover{background:rgb(59 130 246 / .07);border-radius:3px;cursor:text}
body[contenteditable="true"]{min-height:70vh;cursor:text;caret-color:#b4411b}
body[contenteditable="true"]:focus{outline:none}
body[contenteditable="true"] p:empty::before,body[contenteditable="true"] h1:empty::before,body[contenteditable="true"] h2:empty::before,body[contenteditable="true"] h3:empty::before,body[contenteditable="true"] h4:empty::before{content:"\\200B"}
body[contenteditable="true"] img:hover{outline:2px solid rgb(59 130 246 / .45);outline-offset:2px}
body[contenteditable="true"] :is([role~="doc-footnote"],div.footnote){margin-top:1em;padding-top:.5em;border-top:1px solid #e4dfd3;font-size:.9em}
html.ra-goes body a{cursor:pointer}
body[contenteditable="true"] blockquote{border-left:3px solid #d5cfc3;padding-left:1em;margin-left:.5em}`

export function buildPreview(book: EditableBook, file: BookFile, res: Resources): Preview {
  if (book.format === 'fb2') return fb2Preview(file.text ?? '', res)
  if (book.format === 'txt' || book.format === 'md') return textPreview(file.text ?? '', book.format, res)
  return xhtmlPreview(file, res)
}

function parseXml(text: string): { doc: Document; error: string | null } {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  const problem = doc.getElementsByTagName('parsererror')[0]
  return { doc, error: problem ? (problem.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) : null }
}

/** Number every element by its place, so the preview's elements can be found in the code. */
function mark(el: Element, path: string) {
  el.setAttribute('data-p', path)
  // Empty in the book itself (an anchor, a spacer), so not a leftover of an edit to tidy away.
  if (!el.firstChild) el.setAttribute('data-p-empty', '')
  let i = 0
  for (const child of Array.from(el.children)) mark(child, path ? `${path}.${i++}` : String(i++))
}

export function elementAt(root: Element, path: string): Element | null {
  let el: Element | null = root
  for (const i of path ? path.split('.') : []) el = el?.children[Number(i)] ?? null
  return el
}

/** Take out what would run. What the body had is kept beside it, for the Book View to put back in the code. */
function clean(doc: Document) {
  for (const s of Array.from(doc.querySelectorAll('script'))) {
    if (s.closest('body')) {
      const held = doc.createElementNS(XHTML, 'template')
      held.setAttribute('data-ra-code', new XMLSerializer().serializeToString(s))
      s.replaceWith(held)
    } else s.remove()
  }
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    for (const a of Array.from(el.attributes)) {
      if (a.name.startsWith('data-ra-') || !(/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value))) continue
      el.setAttribute(`data-ra-${a.name.replace(':', '-')}`, a.value)
      el.removeAttribute(a.name)
    }
  }
}

function xhtmlPreview(file: BookFile, res: Resources): Preview {
  const text = file.text ?? ''
  let { doc, error } = parseXml(text)
  const asHtml = !!error
  if (asHtml) doc = new DOMParser().parseFromString(text, 'text/html')
  clean(doc)
  if (!asHtml) mark(doc.documentElement, '')
  const swap = (el: Element, attr: string, ns: string | null = null) => {
    const value = ns ? el.getAttributeNS(ns, attr.split(':').pop()!) : el.getAttribute(attr)
    if (!value || /^(data|blob|https?):|^#/i.test(value)) return
    const url = res.url(resolvePath(file.path, value))
    if (!url) return
    // What the chapter says, to put back if the paragraph holding it is edited.
    el.setAttribute(`data-ra-${attr.replace(':', '-')}`, value)
    if (ns) el.setAttributeNS(ns, attr, url)
    else el.setAttribute(attr, url)
  }
  for (const el of Array.from(doc.querySelectorAll('link[href]'))) swap(el, 'href')
  for (const el of Array.from(doc.querySelectorAll('img[src], video[src], audio[src], source[src]'))) swap(el, 'src')
  for (const el of Array.from(doc.getElementsByTagNameNS('*', 'image'))) {
    if (el.hasAttributeNS(XLINK, 'href')) swap(el, 'xlink:href', XLINK)
    else swap(el, 'href')
  }
  for (const el of Array.from(doc.querySelectorAll('style'))) el.textContent = res.rewriteCss(el.textContent ?? '', file.path, true)
  for (const el of Array.from(doc.querySelectorAll('[style]'))) el.setAttribute('style', res.rewriteCss(el.getAttribute('style') ?? '', file.path, true))

  // Render valid EPUB chapters as an HTML5 document built from the parsed XML tree so full-body
  // contenteditable and formatting commands work reliably across WebKitGTK (Linux), WebView2, and WKWebView.
  if (!asHtml) {
    const out = document.implementation.createHTMLDocument('')
    for (const a of Array.from(doc.documentElement.attributes)) {
      if (a.name === 'lang' || a.name === 'dir') out.documentElement.setAttribute(a.name, a.value)
      else if (a.name === 'xml:lang' && !out.documentElement.hasAttribute('lang')) out.documentElement.setAttribute('lang', a.value)
    }
    const paper = out.createElement('style')
    paper.textContent = PAPER
    out.head.append(paper)
    const srcHead = doc.querySelector('head')
    if (srcHead) {
      for (const child of Array.from(srcHead.children)) {
        const tag = child.localName.toLowerCase()
        if (tag === 'link' || tag === 'style' || tag === 'title') out.head.append(out.importNode(child, true))
      }
    }
    const marks = out.createElement('style')
    marks.textContent = MARKS
    out.head.append(marks)

    const srcBody = doc.querySelector('body')
    if (srcBody) {
      for (const a of Array.from(srcBody.attributes)) {
        if (!/^data-p$/i.test(a.name)) out.body.setAttribute(a.name, a.value)
      }
      for (const child of Array.from(srcBody.childNodes)) out.body.append(out.importNode(child, true))
      // The HTML parser drops a line break that comes first in these: one more, for it to drop.
      for (const pre of Array.from(out.body.querySelectorAll('pre, textarea'))) {
        if (pre.firstChild?.nodeType === Node.TEXT_NODE && pre.firstChild.nodeValue?.startsWith('\n')) pre.prepend('\n')
      }
    }
    return { url: res.page(`<!DOCTYPE html>${out.documentElement.outerHTML}`, 'text/html'), error: null, edit: 'book' }
  }

  let head = doc.querySelector('head')
  if (!head) {
    head = doc.createElementNS(XHTML, 'head')
    doc.documentElement.prepend(head)
  }
  const paper = doc.createElementNS(XHTML, 'style')
  paper.textContent = PAPER
  head.prepend(paper)
  const marks = doc.createElementNS(XHTML, 'style')
  marks.textContent = MARKS
  head.append(marks)

  const url = res.page(`<!DOCTYPE html>${doc.documentElement.outerHTML}`, 'text/html')
  return { url, error, edit: null }
}

/** The file's code with the element at `path` holding what `edited` holds now; null if the code no longer parses. */
export function putBack(book: EditableBook, text: string, path: string, edited: Element): string | null {
  const { doc, error } = parseXml(text)
  if (error) return null
  const target = elementAt(doc.documentElement, path)
  if (!target) return null
  const nodes = book.format === 'fb2' ? toFb2(doc, target.namespaceURI, edited) : fromPreview(doc, edited)
  target.replaceChildren(...nodes)
  const prolog = /^\s*<\?xml[^>]*\?>\s*/.exec(text)?.[0] ?? ''
  return prolog + new XMLSerializer().serializeToString(doc).replace(/^<\?xml[^>]*\?>\s*/, '')
}

/** The edited element's content, for the chapter's code: without what the preview added. */
function fromPreview(doc: Document, edited: Element): Node[] {
  const copy = edited.cloneNode(true) as Element
  for (const el of [copy, ...Array.from(copy.querySelectorAll('*'))]) {
    el.removeAttribute('data-p')
    el.removeAttribute('contenteditable')
    el.classList.remove('ra-editing')
    if (el.getAttribute('class') === '') el.removeAttribute('class')
  }
  // Pictures keep the address the chapter gives them, not the preview's.
  for (const el of Array.from(copy.querySelectorAll('*'))) {
    for (const a of Array.from(el.attributes).filter((a) => a.name.startsWith('data-ra-'))) {
      const attr = a.name.slice('data-ra-'.length)
      if (attr === 'xlink-href') el.setAttributeNS(XLINK, 'xlink:href', a.value)
      else el.setAttribute(attr, a.value)
      el.removeAttribute(a.name)
    }
  }
  return Array.from(copy.childNodes).map((n) => doc.importNode(n, true))
}

// ---- FB2 ----------------------------------------------------------------------------------------------------------

const FB2_BLOCKS: Record<string, string> = {
  section: 'section', title: 'div', subtitle: 'h3', p: 'p', epigraph: 'blockquote', cite: 'blockquote', poem: 'div',
  stanza: 'div', v: 'p', 'text-author': 'p', annotation: 'div', table: 'table', tr: 'tr', td: 'td', th: 'th', body: 'div',
}
const FB2_INLINE: Record<string, string> = {
  emphasis: 'em', strong: 'strong', strikethrough: 's', sub: 'sub', sup: 'sup', code: 'code', a: 'a', style: 'span',
}
const FB2_LOOK = `.title{margin:2em 0 1em;text-align:center;font-weight:700;font-size:1.3em}.title p{text-indent:0;margin:.2em 0}
p{margin:0;text-indent:1.5em}h3{text-align:center;font-size:1em}
.epigraph{margin:1em 0 1em 35%;font-style:italic}.epigraph p{text-indent:0}.text-author{text-align:right;font-weight:600;text-indent:0}
.poem{margin:1em 0 1em 2em}.stanza{margin:.8em 0}.v{text-indent:0}.empty-line{height:1em}
.cite{margin:1em 2em}section{margin-bottom:2em}`

function fb2Preview(text: string, res: Resources): Preview {
  const { doc, error } = parseXml(text)
  if (error) return { url: res.page(`<!DOCTYPE html><style>${PAPER}</style><pre>${escape(text)}</pre>`, 'text/html'), error, edit: null }
  const root = doc.documentElement
  const pictures = new Map<string, string>()
  for (const b of Array.from(root.children).filter((e) => e.localName === 'binary')) {
    pictures.set(b.getAttribute('id') ?? '', `data:${b.getAttribute('content-type') ?? 'image/jpeg'};base64,${(b.textContent ?? '').replace(/\s+/g, '')}`)
  }
  const out = document.implementation.createHTMLDocument('')
  const convert = (el: Element, path: string): Node => {
    const name = el.localName
    if (name === 'empty-line') return Object.assign(out.createElement('div'), { className: 'empty-line' })
    if (name === 'image') {
      const href = el.getAttributeNS(XLINK, 'href') ?? Array.from(el.attributes).find((a) => a.localName === 'href')?.value ?? ''
      const img = out.createElement('img')
      img.src = pictures.get(href.replace(/^#/, '')) ?? ''
      img.setAttribute('data-p', path)
      return img
    }
    const tag = FB2_BLOCKS[name] ?? FB2_INLINE[name] ?? 'span'
    const node = out.createElement(tag)
    node.className = name
    node.setAttribute('data-p', path)
    let i = 0
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) node.append(child.textContent ?? '')
      else if (child.nodeType === Node.ELEMENT_NODE) node.append(convert(child as Element, `${path}.${i++}`))
    }
    return node
  }
  const style = out.createElement('style')
  style.textContent = PAPER + FB2_LOOK + MARKS
  out.head.append(style)
  Array.from(root.children).forEach((el, i) => {
    if (el.localName === 'body') out.body.append(convert(el, String(i)))
  })
  return { url: res.page(`<!DOCTYPE html>${out.documentElement.outerHTML}`, 'text/html'), error: null, edit: 'inline' }
}

/** An edited FB2 paragraph's content as FB2: its emphasis and strong kept, anything else as its text. */
function toFb2(doc: Document, ns: string | null, edited: Element): Node[] {
  const back: Record<string, string> = { em: 'emphasis', i: 'emphasis', strong: 'strong', b: 'strong', s: 'strikethrough', strike: 'strikethrough', del: 'strikethrough', sub: 'sub', sup: 'sup', code: 'code' }
  const walk = (from: Node): Node[] =>
    Array.from(from.childNodes).flatMap((n): Node[] => {
      if (n.nodeType === Node.TEXT_NODE) return [doc.createTextNode(n.textContent ?? '')]
      if (n.nodeType !== Node.ELEMENT_NODE) return []
      const el = n as Element
      const name = back[el.localName]
      if (!name) return walk(el)
      const made = doc.createElementNS(ns, name)
      made.append(...walk(el))
      return [made]
    })
  return walk(edited)
}

// ---- Text and Markdown --------------------------------------------------------------------------------------------

export interface Paragraph {
  start: number
  end: number
}

/** A text book's paragraphs: what blank lines part. */
export function paragraphs(text: string): Paragraph[] {
  const out: Paragraph[] = []
  const re = /\S[\s\S]*?(?=\n[ \t]*\n|\s*$)/g
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push({ start: m.index, end: m.index + m[0].length })
    if (re.lastIndex === m.index) re.lastIndex++
  }
  return out
}

const md = new Marked({ gfm: true, renderer: { html: (token) => escape(token.text) } })

function textPreview(text: string, format: 'txt' | 'md', res: Resources): Preview {
  let body = ''
  if (format === 'txt') {
    paragraphs(text).forEach((p, i) => {
      body += `<p data-i="${i}">${escape(text.slice(p.start, p.end)).replace(/\n/g, '<br>')}</p>`
    })
  } else {
    // Markdown's own blocks (a list, a code block) may hold blank lines: each block is one paragraph to edit.
    const tokens = md.lexer(text)
    let at = 0
    tokens.forEach((token: Token) => {
      const start = text.indexOf(token.raw, at)
      at = start >= 0 ? start + token.raw.length : at
      if (token.type === 'space') return
      const one = Object.assign([token], { links: tokens.links }) as TokensList
      body += `<div data-i="${start}:${at}">${md.parser(one)}</div>`
    })
  }
  const look = format === 'txt' ? 'p{margin:0 0 .9em}' : ''
  return { url: res.page(`<!DOCTYPE html><html><head><style>${PAPER}${look}${MARKS}</style></head><body>${body}</body></html>`, 'text/html'), error: null, edit: 'paragraph' }
}

/** Where paragraph `id` (a preview's `data-i`) is in the text. */
export function paragraphAt(text: string, id: string): Paragraph | null {
  if (id.includes(':')) {
    const [start, end] = id.split(':').map(Number) as [number, number]
    // Trailing blank lines stay out of the paragraph being edited.
    const raw = text.slice(start, end)
    return { start, end: start + raw.trimEnd().length }
  }
  return paragraphs(text)[Number(id)] ?? null
}

export function escape(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}
