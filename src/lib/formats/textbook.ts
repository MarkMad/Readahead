import { t } from '../i18n'
import { Marked } from 'marked'

/**
 * Plain text and Markdown files, turned into the kind of book object foliate
 * opens (see vendor/foliate-js/fb2.js for another one built the same way): a list
 * of sections, each an HTML document, plus a table of contents.
 *
 * - Markdown is rendered with `marked`. Raw HTML in it is shown as text, and
 *   images (which could not load anyway) as their alt text.
 * - Plain text is split into paragraphs; hard-wrapped prose is reflowed.
 * - The text is cut into chapters at headings (or "Chapter N" lines in plain
 *   text). Anything without them, and any chapter that is very long, is cut into
 *   parts so the page layout never has to deal with one enormous document.
 */

export type TextKind = 'txt' | 'md'
export const TEXT_FORMATS: string[] = ['txt', 'md', 'markdown']
export const textKind = (format: string): TextKind | null =>
  format === 'txt' ? 'txt' : format === 'md' || format === 'markdown' ? 'md' : null

/** About how much HTML one section may hold before it is split. */
const PART_LIMIT = 60_000

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Plain-text lines that start a chapter. "Глава" and "часть" are everyday words too ("the head of", "some of"), so they
 * need a number after them. (`\b` knows only Latin letters, so it cannot end a Russian word.)
 */
export const CHAPTER_LINE = new RegExp(
  '^(?:' +
    [
      String.raw`(?:chapter|part|book|section|prologue|epilogue|preface|introduction|appendix|capitolul|partea)\b.{0,70}`,
      String.raw`(?:глава|часть|книга)\s+(?:№?\s*\d|[ivxlc]+\b|перв|втор|трет|четв[её]р|пят|шест|седьм|восьм|девят|десят|\p{L}+(?:надцат|дцат)|сорок|последн).{0,60}`,
      String.raw`(?:пролог|эпилог|предисловие|послесловие|введение|приложение)[\s.:]*\d{0,3}\.?`,
    ].join('|') +
    ')$',
  'iu',
)

const BASE_CSS = `
  body { line-height: 1.6; overflow-wrap: break-word; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.4em 0 0.6em; break-after: avoid; }
  p { margin: 0 0 1em; }
  blockquote { margin: 1em 0; padding: 0 0 0 1em; border-left: 3px solid currentColor; opacity: 0.85; }
  pre, code { font-family: 'Cascadia Mono', Consolas, Menlo, monospace; font-size: 0.9em; }
  pre { white-space: pre-wrap; padding: 0.7em 0.9em; border-radius: 6px; background: rgb(128 128 128 / 0.14); }
  code { padding: 0.1em 0.3em; border-radius: 4px; background: rgb(128 128 128 / 0.14); }
  pre code { padding: 0; background: none; }
  table { border-collapse: collapse; margin: 1em 0; }
  th, td { border: 1px solid rgb(128 128 128 / 0.4); padding: 0.3em 0.6em; }
  hr { border: none; border-top: 1px solid rgb(128 128 128 / 0.4); margin: 1.6em 0; }
  img { max-width: 100%; }
`

/** Decode bytes as UTF-8 (or UTF-16 with a BOM); fall back to Windows-1252 for old text files. */
export function decodeText(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  if (view[0] === 0xff && view[1] === 0xfe) return new TextDecoder('utf-16le').decode(view)
  if (view[0] === 0xfe && view[1] === 0xff) return new TextDecoder('utf-16be').decode(view)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(view).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1252').decode(view)
  }
}

const markdown = new Marked({
  gfm: true,
  renderer: {
    // Never let a file inject markup of its own, and never fetch images.
    html: (token) => esc(token.text),
    image: (token) => `<span class="alt">${esc(token.text)}</span>`,
  },
})

const slug = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-') || 'section'

/** Plain text as HTML; chapter-looking lines become <h2>. */
function textToHtml(text: string): string {
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.replace(/^\n+|\n+$/g, ''))
    .filter((b) => b.trim())
  return blocks
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim())
      if (lines.length === 1 && CHAPTER_LINE.test(lines[0]!)) return `<h2>${esc(lines[0]!)}</h2>`
      // Hard-wrapped prose (lines of ~60 characters) is joined and reflowed;
      // short lines (verse, lists, addresses) keep their breaks.
      const avg = lines.reduce((n, l) => n + l.length, 0) / lines.length
      const joined = lines.length > 1 && avg >= 35 ? lines.join(' ') : lines.map(esc).join('<br>')
      return `<p>${lines.length > 1 && avg >= 35 ? esc(joined) : joined}</p>`
    })
    .join('\n')
}

interface Part {
  title: string
  /** Headings inside this part, for the table of contents. */
  subs: { label: string; id: string }[]
  html: string
  /** First part of its chapter (continuations are not listed in the table of contents). */
  first: boolean
}

export interface TextBook {
  metadata: { title: string; author: string; language: string }
  sections: {
    id: number
    load: () => string
    unload?: () => void
    createDocument: () => Document
    size: number
  }[]
  toc: { label: string; href: string; subitems: { label: string; href: string }[] | null }[]
  getCover: () => null
  resolveHref: (href: string) => { index: number; anchor?: (doc: Document) => Element | null }
  splitTOCHref: (href: string) => [number, string | undefined]
  getTOCFragment: (doc: Document, id: string) => Element | null
  isExternal: (uri: string) => boolean
  destroy: () => void
  /** Set for books of fixed pages (slides, spreadsheets). */
  rendition?: { layout: 'pre-paginated'; spread: 'none' }
}

export function makeTextBook(text: string, kind: TextKind): TextBook {
  const html = kind === 'md' ? (markdown.parse(text, { async: false }) as string) : textToHtml(text)
  return makeHtmlBook(html, { h1IsTitle: kind === 'md' })
}

/**
 * A reflowable book from one long piece of HTML (our own, never a file's), cut into chapters at its headings.
 * `urls` are blob links the HTML uses, released with the book.
 */
export function makeHtmlBook(
  html: string,
  meta: { title?: string; author?: string; h1IsTitle?: boolean; urls?: string[] },
): TextBook {
  const body = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body

  // Anchors for every heading (github-style slugs, made unique).
  const used = new Set<string>()
  for (const h of body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) {
    let id = h.id || slug(h.textContent ?? '')
    for (let n = 2; used.has(id); n++) id = `${slug(h.textContent ?? '')}-${n}`
    used.add(id)
    h.id = id
  }

  // Where chapters begin: every h1 if there are several, otherwise h2 (an only h1 is the title).
  const count = (sel: string) => body.querySelectorAll(sel).length
  const level = count('h1') >= 2 ? 1 : count('h2') >= 2 ? 2 : 0
  const title = meta.title || (meta.h1IsTitle ? (body.querySelector('h1')?.textContent?.trim() ?? '') : '')

  // Cut the top-level elements into chapters, then each chapter into parts.
  const chapters: { title: string; els: Element[] }[] = [{ title: title || t('fmt.start'), els: [] }]
  for (const el of Array.from(body.children)) {
    if (level && el.tagName === `H${level}` && chapters[chapters.length - 1]!.els.length) {
      chapters.push({ title: el.textContent?.trim() ?? '', els: [] })
    } else if (level && el.tagName === `H${level}`) {
      chapters[chapters.length - 1]!.title = el.textContent?.trim() || chapters[chapters.length - 1]!.title
    }
    chapters[chapters.length - 1]!.els.push(el)
  }

  const parts: Part[] = []
  for (const ch of chapters) {
    let cur: Element[] = []
    let size = 0
    let n = 0
    const flush = () => {
      if (!cur.length) return
      n++
      parts.push({
        title: n === 1 ? ch.title : `${ch.title} (${n})`,
        subs: cur
          .filter((e) => level > 0 && /^H[1-6]$/.test(e.tagName) && Number(e.tagName[1]) > level && Number(e.tagName[1]) <= level + 1)
          .map((e) => ({ label: e.textContent?.trim() ?? '', id: e.id })),
        html: cur.map((e) => e.outerHTML).join('\n'),
        first: n === 1,
      })
      cur = []
      size = 0
    }
    for (const el of ch.els) {
      if (size > PART_LIMIT) flush()
      cur.push(el)
      size += el.outerHTML.length
    }
    flush()
  }
  if (!parts.length) parts.push({ title: 'Empty', subs: [], html: '<p></p>', first: true })

  // Without chapter headings, label the parts of a long text so the contents still help.
  const unnamed = level === 0 && !title
  if (unnamed && parts.length > 1) parts.forEach((p, i) => (p.title = `Part ${i + 1}`))

  const urls: string[] = [...(meta.urls ?? [])]
  const idMap = new Map<string, number>()
  const docs = parts.map((p, index) => {
    for (const m of p.html.matchAll(/ id="([^"]+)"/g)) idMap.set(m[1]!, index)
    const str = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(p.title)}</title><style>${BASE_CSS}</style></head><body>${p.html}</body></html>`
    const blob = new Blob([str], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    urls.push(url)
    return { str, url, size: blob.size }
  })

  return {
    metadata: { title, author: meta.author ?? '', language: '' },
    sections: docs.map((d, id) => ({
      id,
      load: () => d.url,
      createDocument: () => new DOMParser().parseFromString(d.str, 'text/html'),
      size: d.size,
    })),
    toc: parts.flatMap((p, i) => {
      if (unnamed) return parts.length > 1 ? [{ label: p.title, href: String(i), subitems: null }] : []
      if (!p.first) return []
      return [
        {
          label: p.title,
          href: String(i),
          subitems: p.subs.length ? p.subs.map((s) => ({ label: s.label, href: `${i}#${s.id}` })) : null,
        },
      ]
    }),
    getCover: () => null,
    resolveHref(href) {
      const [a, b] = href.split('#')
      if (a) return { index: Number(a), anchor: b ? (doc) => doc.getElementById(b) : undefined }
      return { index: idMap.get(b ?? '') ?? 0, anchor: (doc) => doc.getElementById(b ?? '') }
    },
    splitTOCHref: (href) => {
      const [a, b] = href.split('#')
      return [Number(a), b]
    },
    getTOCFragment: (doc, id) => doc.getElementById(id),
    isExternal: (uri) => /^\w+:/i.test(uri),
    destroy: () => urls.forEach((u) => URL.revokeObjectURL(u)),
  }
}
