// Puts an EPUB together: version 3, and with what readers of version 2 need.

import { escaped } from './html.js'
import { zipOf } from './zip.js'

const CSS = `body { margin: 0; line-height: 1.5; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; text-align: left; hyphens: none; -webkit-hyphens: none; break-after: avoid; page-break-after: avoid; }
h1 { font-size: 1.6em; margin: 1.5em 0 1em; }
h2 { font-size: 1.3em; margin: 1.6em 0 0.7em; }
h3 { font-size: 1.12em; margin: 1.4em 0 0.5em; }
h4, h5, h6 { font-size: 1em; margin: 1.2em 0 0.4em; }
p { margin: 0; orphans: 2; widows: 2; }
p.center { text-align: center; text-indent: 0; margin: 0.6em 0; }
p.lines, p.flat { text-indent: 0; margin: 0.8em 0; text-align: left; }
p.small, p.note { font-size: 0.88em; }
p.note { text-indent: 0; margin: 0.4em 0; }
blockquote { margin: 0.9em 1.6em; }
blockquote p { text-indent: 0; }
ul, ol { margin: 0.7em 0; padding-left: 1.6em; }
ul ul, ul ol, ol ul, ol ol { margin: 0.2em 0; }
li { margin: 0.25em 0; }
ul.marked { list-style: none; padding-left: 1.2em; }
ul.marked > li { text-indent: -1.2em; }
ul.marked > li > * { text-indent: 0; }
figure { margin: 1.3em 0; text-align: center; break-inside: avoid; page-break-inside: avoid; }
img { max-width: 100%; height: auto; }
figcaption, p.caption { font-size: 0.85em; line-height: 1.4; margin: 0.5em 0; text-align: center; text-indent: 0; }
p.formula { text-align: center; text-indent: 0; margin: 0.8em 0; }
div.table { overflow-x: auto; }
table { border-collapse: collapse; margin: 0 auto; font-size: 0.86em; line-height: 1.35; }
th, td { border: 1px solid; border-color: rgba(128, 128, 128, 0.45); padding: 0.3em 0.5em; text-align: left; vertical-align: top; text-indent: 0; }
th { text-align: center; }
td.number { text-align: right; }
pre { font-size: 0.82em; line-height: 1.4; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0.9em 0; text-align: left; }
code { font-size: 0.9em; }
sup, sub { font-size: 0.72em; line-height: 0; }
.notes { margin-top: 2.5em; border-top: 1px solid; border-color: rgba(128, 128, 128, 0.45); padding-top: 0.6em; }
.notes p { font-size: 0.86em; text-indent: 0; margin: 0.4em 0; }
.cover { text-align: center; }
`
/** Paragraphs are told apart as in the PDF: by their first line, or by a space between them. */
const INDENTED = `p { text-indent: 1.4em; }
h1 + p, h2 + p, h3 + p, h4 + p, h5 + p, h6 + p, figure + p, blockquote + p, ul + p, ol + p, p.lines + p, p.formula + p { text-indent: 0; }
`
const SPACED = `p { margin: 0 0 0.75em; }
`

const pageHtml = (language, title, body, type) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${language}" xml:lang="${language}">
<head>
<meta charset="utf-8"/>
<title>${escaped(title)}</title>
<link rel="stylesheet" type="text/css" href="../style.css"/>
</head>
<body${type ? ` epub:type="${type}"` : ''}>
${body}
</body>
</html>
`

/** Entries with a `level` each, as a tree. */
function treeOf(entries) {
  const root = { inside: [] }
  const path = [{ level: 0, node: root }]
  for (const e of entries) {
    while (path.at(-1).level >= e.level) path.pop()
    const node = { ...e, inside: [] }
    path.at(-1).node.inside.push(node)
    path.push({ level: e.level, node })
  }
  return root.inside
}

const navList = (nodes) =>
  `<ol>\n${nodes.map((n) => `<li><a href="${n.href}">${escaped(n.title)}</a>${n.inside.length ? navList(n.inside) : ''}</li>`).join('\n')}\n</ol>`

/**
 * `book`: { title, author, language, indented, chapters: [{ name, title, html }], entries: [{ title, level, href }],
 * images: [{ name, type, bytes }], cover: one of those or null, pages: [{ label, href }], source }. Addresses are from the
 * folder of the chapters. Gives back the bytes of the file.
 */
export async function epubOf(book) {
  const id = `urn:uuid:${crypto.randomUUID?.() ?? uuid()}`
  const language = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(book.language) ? book.language : 'en'
  const title = book.title.trim() || 'Book'
  const chapters = book.chapters
  // Every page of the book needs a way in, and a reader wants at least one line in the contents.
  const entries = book.entries.length ? book.entries : [{ title, level: 1, href: chapters[0].name }]
  const tree = treeOf(entries)
  const all = [...(book.cover ? [{ ...book.cover, isCover: true }] : []), ...book.images]

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${language}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">${id}</dc:identifier>
<dc:title>${escaped(title)}</dc:title>
${book.author.trim() ? `<dc:creator>${escaped(book.author.trim())}</dc:creator>\n` : ''}<dc:language>${language}</dc:language>
${book.source ? `<dc:source>${escaped(book.source)}</dc:source>\n` : ''}<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+/, '')}</meta>
${book.cover ? '<meta name="cover" content="i0"/>\n' : ''}</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
${book.cover ? '<item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml"/>\n' : ''}${chapters.map((c, i) => `<item id="c${i}" href="text/${c.name}" media-type="application/xhtml+xml"/>`).join('\n')}
${all.map((m, i) => `<item id="i${i}" href="${m.name}" media-type="${m.type}"${m.isCover ? ' properties="cover-image"' : ''}/>`).join('\n')}
</manifest>
<spine toc="ncx">
${book.cover ? '<itemref idref="cover"/>\n' : ''}${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('\n')}
</spine>
</package>
`
  const inText = (list) => list.map((n) => ({ ...n, href: `text/${n.href}`, inside: n.inside && inText(n.inside) }))
  const pages = book.pages.map((p) => `<li><a href="text/${p.href}">${escaped(p.label)}</a></li>`).join('\n')
  const nav = pageHtml(
    language,
    title,
    `<nav epub:type="toc" id="toc" role="doc-toc">\n<h1>${escaped(title)}</h1>\n${navList(inText(tree))}\n</nav>${
      pages ? `\n<nav epub:type="page-list" id="pages" hidden="hidden">\n<ol>\n${pages}\n</ol>\n</nav>` : ''
    }\n<nav epub:type="landmarks" id="landmarks" hidden="hidden">\n<ol>\n${
      book.cover ? '<li><a epub:type="cover" href="text/cover.xhtml">Cover</a></li>\n' : ''
    }<li><a epub:type="bodymatter" href="text/${chapters[0].name}">Start</a></li>\n</ol>\n</nav>`,
  ).replace('href="../style.css"', 'href="style.css"')

  let order = 0
  const points = (nodes) =>
    nodes
      .map((n) => {
        const at = ++order
        return `<navPoint id="n${at}" playOrder="${at}"><navLabel><text>${escaped(n.title)}</text></navLabel><content src="text/${n.href}"/>${points(n.inside)}</navPoint>`
      })
      .join('\n')
  const deep = (nodes) => (nodes.length ? 1 + Math.max(...nodes.map((n) => deep(n.inside))) : 0)
  const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${language}">
<head><meta name="dtb:uid" content="${id}"/><meta name="dtb:depth" content="${deep(tree)}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${escaped(title)}</text></docTitle>
<navMap>
${points(tree)}
</navMap>
</ncx>
`
  return zipOf([
    { name: 'mimetype', content: 'application/epub+zip', stored: true },
    {
      name: 'META-INF/container.xml',
      content:
        '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n',
    },
    { name: 'OEBPS/content.opf', content: opf },
    { name: 'OEBPS/nav.xhtml', content: nav },
    { name: 'OEBPS/toc.ncx', content: ncx },
    { name: 'OEBPS/style.css', content: CSS + (book.indented ? INDENTED : SPACED) },
    ...(book.cover
      ? [{ name: 'OEBPS/text/cover.xhtml', content: pageHtml(language, title, `<div class="cover"><img src="../${book.cover.name}" alt="${escaped(title)}"/></div>`, 'cover') }]
      : []),
    ...chapters.map((c) => ({ name: `OEBPS/text/${c.name}`, content: pageHtml(language, c.title || title, c.html, 'bodymatter') })),
    ...all.map((m) => ({ name: `OEBPS/${m.name}`, content: m.bytes, stored: true })),
  ])
}

function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 15) | 64
  b[8] = (b[8] & 63) | 128
  return [...b].map((v, i) => (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + v.toString(16).padStart(2, '0')).join('')
}
