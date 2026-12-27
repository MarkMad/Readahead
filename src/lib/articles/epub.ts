// An article made into an EPUB. The same article makes the same file, so adding it again finds the one in the library.

import { strToU8, zipSync, type Zippable } from 'fflate'

export interface Picture {
  /** Its file in the book: "p1.jpg". */
  file: string
  mime: string
  bytes: Uint8Array
}

export interface Article {
  /** What the book is called: with the website's name. */
  title: string
  /** What is written over the article. */
  heading: string
  author: string
  site: string
  /** The day it was published, "2026-01-31", or ''. */
  published: string
  /** What the book's page says of it, a line for each fact. In the file they are paragraphs, or they would run together. */
  about: string
  url: string
  lang: string
  rtl: boolean
  /** The article as XHTML, what goes in `<body>` under the title. */
  body: string
  headings: { id: string; text: string; level: number }[]
  pictures: Picture[]
  cover: Picture | null
}

/** Characters XML has no place for would make the whole chapter unreadable. */
export const xmlText = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
const esc = (s: string) => xmlText(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const CSS = `figure { margin: 1em 0; } img { max-width: 100%; height: auto; } figcaption { font-size: 0.85em; opacity: 0.75; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; } table { border-collapse: collapse; } td, th { border: 1px solid; padding: 0.3em 0.5em; }
.from { font-size: 0.85em; opacity: 0.75; margin-bottom: 2em; }
`

export function makeEpub(a: Article): Uint8Array {
  const lang = /^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(a.lang) ? a.lang : 'und'
  const html = (head: string, body: string, more = '') =>
    `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"${more} lang="${lang}" xml:lang="${lang}"${a.rtl ? ' dir="rtl"' : ''}><head><title>${esc(a.title)}</title>${head}</head><body>${body}</body></html>`
  const from = [a.site, a.author !== a.site ? a.author : '', a.published].filter(Boolean).map(esc)
  const host = new URL(a.url).hostname.replace(/^www\./, '')
  from.push(`<a href="${esc(a.url)}">${esc(host)}</a>`)

  // Headings under a bigger one before them go inside it, one level deep: enough to find a place in an article.
  const top = Math.min(...a.headings.map((h) => h.level))
  let list = '<li><a href="article.xhtml">' + esc(a.heading) + '</a></li>'
  for (let i = 0; i < a.headings.length; ) {
    const link = (h: Article['headings'][number]) => `<a href="article.xhtml#${esc(h.id)}">${esc(h.text)}</a>`
    const own = a.headings[i++]!
    let inside = ''
    while (own.level === top && i < a.headings.length && a.headings[i]!.level > top) inside += `<li>${link(a.headings[i++]!)}</li>`
    list += `<li>${link(own)}${inside && `<ol>${inside}</ol>`}</li>`
  }

  const pictures = a.cover ? [...a.pictures, a.cover] : a.pictures
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${lang}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">${esc(a.url)}</dc:identifier><dc:title>${esc(a.title)}</dc:title><dc:language>${lang}</dc:language>
<dc:creator>${esc(a.author || a.site || host)}</dc:creator>${a.site ? `<dc:publisher>${esc(a.site)}</dc:publisher>` : ''}${a.published ? `<dc:date>${esc(a.published)}</dc:date>` : ''}${a.about ? `<dc:description>${esc(a.about.split('\n').filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join(''))}</dc:description>` : ''}
<dc:source>${esc(a.url)}</dc:source><meta property="dcterms:modified">${a.published || '2000-01-01'}T00:00:00Z</meta></metadata><manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="article" href="article.xhtml" media-type="application/xhtml+xml"/><item id="css" href="article.css" media-type="text/css"/>
${pictures.map((p, i) => `<item id="p${i}" href="${p.file}" media-type="${p.mime}"${p === a.cover ? ' properties="cover-image"' : ''}/>`).join('\n')}
</manifest><spine><itemref idref="article"/></spine></package>`

  const files: Zippable = {
    // First, and not packed: that is how a file is known to be an EPUB.
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8('<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'book.opf': strToU8(opf),
    'nav.xhtml': strToU8(html('', `<nav epub:type="toc"><ol>${list}</ol></nav>`, ' xmlns:epub="http://www.idpf.org/2007/ops"')),
    'article.css': strToU8(CSS),
    'article.xhtml': strToU8(html('<link rel="stylesheet" href="article.css"/>', `<h1>${esc(a.heading)}</h1><p class="from">${from.join(' · ')}</p>${xmlText(a.body)}`)),
  }
  for (const p of pictures) files[p.file] = [p.bytes, { level: 0 }]
  // The same moment in every file: the zip writes it down, in local time.
  return zipSync(files, { mtime: new Date(2000, 0, 1) })
}
