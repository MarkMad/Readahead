// EPUB reader, in-place XHTML translator, and EPUB 3 builder.
// Preserves original CSS, images, covers, fonts, footnotes, links, and layout when translating EPUBs,
// and builds clean EPUB 3 (+ NCX) files for translated FB2, TXT, and Markdown books.

import { hasLetters } from '../engine/split.js'
import { detectLanguage } from './detect.js'
import { decodeXmlBytes, escapeAttr, escapeXml, findAll, findFirst, getAttr, parseXml, serializeXml, setAttr, textContent } from './xml.js'
import { unzip, zip } from './zip.js'

const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'figcaption', 'caption', 'dt', 'dd', 'th', 'td', 'title'])
const SKIP_TAGS = new Set(['script', 'style', 'code', 'pre', 'kbd', 'samp', 'var', 'math', 'svg', 'noscript'])
const MEDIA_EXT = /\.(jpe?g|png|gif|webp|avif|woff2?|mp3|m4a|ogg|aac|mp4|webm)$/i

const BILINGUAL_CSS = '\n.bt-tr { margin-top: 0.25em; margin-bottom: 0.85em; opacity: 0.92; }\n'

/** Resolve `href` relative to `basePath` (e.g. `OEBPS/content.opf` + `text/ch1.xhtml` -> `OEBPS/text/ch1.xhtml`). */
function resolvePath(basePath, href) {
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0])
  const dir = basePath.includes('/') ? basePath.slice(0, basePath.lastIndexOf('/') + 1) : ''
  const parts = (dir + clean).split('/')
  const out = []
  for (const p of parts) {
    if (!p || p === '.') continue
    if (p === '..') out.pop()
    else out.push(p)
  }
  return out.join('/')
}

/** Check whether an element contains any nested block-level elements (in which case we recurse instead of flattening). */
function hasChildBlocks(node) {
  for (const child of node.children) {
    if (child.type !== 'element') continue
    if (BLOCK_TAGS.has(child.local) || child.local === 'div' || child.local === 'section' || child.local === 'article' || child.local === 'ul' || child.local === 'ol' || child.local === 'table' || child.local === 'figure') {
      return true
    }
    if (hasChildBlocks(child)) return true
  }
  return false
}

/**
 * Unwrap single-wrapper elements like `<li><a href="...">Chapter 1</a></li>` or `<p><em>Quote</em></p>`
 * so links and inline classes remain intact when we replace text.
 */
function unwrapSingleContainer(node) {
  let current = node
  while (current.type === 'element') {
    const meaningful = current.children.filter((c) => c.type === 'element' || (c.type === 'text' && c.value.trim()))
    if (meaningful.length === 1 && meaningful[0].type === 'element' && !SKIP_TAGS.has(meaningful[0].local) && meaningful[0].local !== 'br' && meaningful[0].local !== 'img') {
      current = meaningful[0]
    } else {
      break
    }
  }
  return current
}

/**
 * Extract translatable segments from one block element while preserving footnote refs (`<sup>`),
 * embedded images, `<br/>` line breaks, and anchor tags (`<a id="..."></a>`).
 * Returns an array of `{ text, apply(translated, bilingual) }` units.
 */
function collectBlockUnits(block, parent, indexInParent) {
  const target = unwrapSingleContainer(block)
  const units = []

  // Split children into contiguous text runs separated by non-inline anchors (`br`, `img`, footnote `sup`, `code`, `svg`).
  const isBreakNode = (child) => {
    if (child.type !== 'element') return false
    if (child.local === 'br' || child.local === 'img' || SKIP_TAGS.has(child.local)) return true
    if (child.local === 'sup' && textContent(child).trim().length <= 6) return true
    if (child.local === 'a' && !textContent(child).trim()) return true
    return false
  }

  // Group runs of nodes between break nodes so full sentences translate fluently as one unit.
  const runs = []
  let run = []
  for (const child of target.children) {
    if (isBreakNode(child)) {
      if (run.length) {
        runs.push(run)
        run = []
      }
      runs.push([child])
    } else {
      run.push(child)
    }
  }
  if (run.length) runs.push(run)

  // If the entire block is a single text run (the 90%+ common case), bilingual mode can insert a sibling paragraph.
  const singleRun = runs.length === 1 && !isBreakNode(runs[0][0])

  if (singleRun) {
    const rawText = runs[0].map(textContent).join('')
    if (!hasLetters(rawText)) return units
    const trimmed = rawText.replace(/\s+/g, ' ').trim()
    if (!trimmed) return units
    const lead = /^\s*/.exec(rawText)?.[0] ?? ''
    const trail = /\s*$/.exec(rawText)?.[0] ?? ''
    const preservedAnchors = runs[0].filter((c) => c.type === 'element' && (getAttr(c, 'id') || getAttr(c, 'name')) && !textContent(c).trim())

    units.push({
      text: trimmed,
      apply(translated, bilingual) {
        if (bilingual && parent && ['p', 'blockquote', 'li', 'figcaption', 'dd'].includes(block.local)) {
          const clone = {
            type: 'element',
            name: block.name,
            local: block.local,
            attrs: [['class', 'bt-tr']],
            children: [{ type: 'text', value: translated }],
            selfClosing: false,
          }
          const idx = parent.children.indexOf(block)
          if (idx >= 0) parent.children.splice(idx + 1, 0, clone)
          return
        }
        if (bilingual && ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(block.local)) {
          target.children = [...target.children, { type: 'text', value: ` — ${translated}` }]
          return
        }
        target.children = [...preservedAnchors, { type: 'text', value: lead + translated + trail }]
      },
    })
    return units
  }

  // Multi-run block (e.g. poetry with `<br/>` or paragraph with footnote `<sup><a href="#n1">1</a></sup>` or inline `<img>`):
  // translate each text run between break nodes while keeping every break node in place.
  const newChildren = new Array(runs.length)
  const pendingRuns = []
  for (let r = 0; r < runs.length; r++) {
    const group = runs[r]
    if (group.length === 1 && isBreakNode(group[0])) {
      newChildren[r] = group
      continue
    }
    const rawText = group.map(textContent).join('')
    if (!hasLetters(rawText)) {
      newChildren[r] = group
      continue
    }
    const trimmed = rawText.replace(/\s+/g, ' ').trim()
    const lead = /^\s*/.exec(rawText)?.[0] ?? ''
    const trail = /\s*$/.exec(rawText)?.[0] ?? ''
    newChildren[r] = group
    pendingRuns.push({ r, trimmed, lead, trail })
  }

  if (!pendingRuns.length) return units

  const applied = new Array(pendingRuns.length).fill(false)
  const commit = (bilingual) => {
    if (bilingual && parent && ['p', 'blockquote', 'li', 'figcaption', 'dd'].includes(block.local)) {
      const joined = pendingRuns.map((p) => p.translated).filter(Boolean).join(' ')
      const clone = {
        type: 'element',
        name: block.name,
        local: block.local,
        attrs: [['class', 'bt-tr']],
        children: [{ type: 'text', value: joined }],
        selfClosing: false,
      }
      const idx = parent.children.indexOf(block)
      if (idx >= 0) parent.children.splice(idx + 1, 0, clone)
      return
    }
    target.children = newChildren.flat()
  }

  for (let p = 0; p < pendingRuns.length; p++) {
    const item = pendingRuns[p]
    units.push({
      text: item.trimmed,
      apply(translated, bilingual) {
        item.translated = translated
        if (!bilingual) newChildren[item.r] = [{ type: 'text', value: item.lead + translated + item.trail }]
        applied[p] = true
        if (applied.every(Boolean)) commit(bilingual)
      },
    })
  }
  return units
}

/** Collect all translatable block units from a parsed XHTML tree (`<body>`). */
function collectHtmlUnits(doc) {
  const units = []
  const body = findFirst(doc, 'body') ?? doc

  const walk = (node, parent) => {
    if (!node?.children) return
    // Snapshot children since bilingual mode may splice nodes during apply().
    const children = [...node.children]
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (child.type !== 'element') continue
      if (SKIP_TAGS.has(child.local)) continue
      if (BLOCK_TAGS.has(child.local) && !hasChildBlocks(child)) {
        units.push(...collectBlockUnits(child, node, i))
      } else if ((child.local === 'div' || child.local === 'section' || child.local === 'article') && !hasChildBlocks(child)) {
        // Leaf div containing direct text (common in older EPUBs)
        const text = textContent(child).trim()
        if (hasLetters(text)) units.push(...collectBlockUnits(child, node, i))
      } else {
        walk(child, node)
      }
    }
  }
  walk(body, null)

  // Also translate `<head><title>` if present.
  const head = findFirst(doc, 'head')
  const titleNode = head && findFirst(head, 'title')
  if (titleNode) {
    const raw = textContent(titleNode).trim()
    if (hasLetters(raw)) {
      units.push({
        text: raw,
        apply(translated) {
          titleNode.children = [{ type: 'text', value: translated }]
        },
      })
    }
  }
  return units
}

/** Parse an EPUB file (`Uint8Array`) into a translatable handle. */
export async function openEpub(bytes, fallbackMeta = {}) {
  const files = await unzip(bytes)
  const containerBytes = files.get('META-INF/container.xml')
  if (!containerBytes) throw new Error('EPUB is missing META-INF/container.xml')

  const containerDoc = parseXml(decodeXmlBytes(containerBytes), { htmlVoid: false })
  const rootfile = findFirst(containerDoc, 'rootfile')
  const opfPath = getAttr(rootfile, 'full-path')
  if (!opfPath || !files.has(opfPath)) throw new Error('EPUB is missing its package (.opf) file')

  const opfDoc = parseXml(decodeXmlBytes(files.get(opfPath)), { htmlVoid: false })
  const metadata = findFirst(opfDoc, 'metadata')
  const manifestNode = findFirst(opfDoc, 'manifest')
  const spineNode = findFirst(opfDoc, 'spine')

  const titleNode = findFirst(metadata, 'title')
  const creatorNode = findFirst(metadata, 'creator')
  const langNode = findFirst(metadata, 'language')
  const descNode = findFirst(metadata, 'description')

  const title = textContent(titleNode).trim() || fallbackMeta.title || 'Book'
  const author = textContent(creatorNode).trim() || fallbackMeta.author || ''
  const metaLang = textContent(langNode).trim() || fallbackMeta.language || ''

  const manifest = new Map()
  let navPath = null
  let ncxPath = null
  for (const item of findAll(manifestNode, 'item')) {
    const id = getAttr(item, 'id')
    const href = getAttr(item, 'href')
    const mediaType = getAttr(item, 'media-type') || ''
    const properties = getAttr(item, 'properties') || ''
    if (!id || !href) continue
    const path = resolvePath(opfPath, href)
    manifest.set(id, { id, path, mediaType, properties })
    if (properties.split(/\s+/).includes('nav')) navPath = path
    if (mediaType === 'application/x-dtbncx+xml') ncxPath = path
  }
  if (!ncxPath && spineNode) {
    const tocId = getAttr(spineNode, 'toc')
    if (tocId && manifest.has(tocId)) ncxPath = manifest.get(tocId).path
  }

  // Spine XHTML documents in reading order
  const spinePaths = []
  const seenPaths = new Set()
  for (const ref of findAll(spineNode, 'itemref')) {
    const idref = getAttr(ref, 'idref')
    const item = manifest.get(idref)
    if (!item || !files.has(item.path) || seenPaths.has(item.path)) continue
    if (/html|xml/i.test(item.mediaType) || /\.(x?html?|xml)$/i.test(item.path)) {
      spinePaths.push(item.path)
      seenPaths.add(item.path)
    }
  }

  // Parse chapters and collect translatable units
  const docs = new Map() // path -> parsed doc
  const chapters = []
  let sample = ''

  for (const path of spinePaths) {
    const doc = parseXml(decodeXmlBytes(files.get(path)), { htmlVoid: true })
    docs.set(path, doc)
    const units = collectHtmlUnits(doc)
    if (sample.length < 6000) {
      for (const u of units) {
        sample += `${u.text}\n`
        if (sample.length >= 6000) break
      }
    }
    chapters.push({ path, units })
  }

  // Also translate EPUB 3 Nav if it was not already in the spine
  if (navPath && files.has(navPath) && !docs.has(navPath)) {
    const navDoc = parseXml(decodeXmlBytes(files.get(navPath)), { htmlVoid: true })
    docs.set(navPath, navDoc)
    const navUnits = collectHtmlUnits(navDoc)
    if (navUnits.length) chapters.push({ path: navPath, units: navUnits })
  }

  // Translate NCX TOC labels (`<navLabel><text>`)
  let ncxDoc = null
  if (ncxPath && files.has(ncxPath)) {
    ncxDoc = parseXml(decodeXmlBytes(files.get(ncxPath)), { htmlVoid: false })
    const ncxUnits = []
    for (const label of findAll(ncxDoc, 'navlabel')) {
      const textNode = findFirst(label, 'text')
      if (!textNode) continue
      const raw = textContent(textNode).trim()
      if (!hasLetters(raw)) continue
      ncxUnits.push({
        text: raw,
        apply(translated) {
          textNode.children = [{ type: 'text', value: translated }]
        },
      })
    }
    if (ncxUnits.length) chapters.push({ path: ncxPath, units: ncxUnits })
  }

  // Translate OPF description if present
  const metaUnits = []
  if (descNode) {
    const rawDesc = textContent(descNode).trim()
    if (hasLetters(rawDesc)) {
      metaUnits.push({
        text: rawDesc,
        apply(translated) {
          descNode.children = [{ type: 'text', value: translated }]
        },
      })
    }
  }
  if (metaUnits.length) chapters.push({ path: opfPath, units: metaUnits })

  const detectedLanguage = detectLanguage(sample, metaLang)

  /** Pack the translated EPUB back into a valid `.epub` Uint8Array. */
  async function build({ title: nextTitle, author: nextAuthor, targetLang, bilingual = false }) {
    // Update OPF metadata
    if (titleNode && nextTitle?.trim()) titleNode.children = [{ type: 'text', value: nextTitle.trim() }]
    if (creatorNode && nextAuthor?.trim()) creatorNode.children = [{ type: 'text', value: nextAuthor.trim() }]
    if (langNode && targetLang) langNode.children = [{ type: 'text', value: targetLang }]
    else if (metadata && targetLang) {
      metadata.children.push({ type: 'element', name: 'dc:language', local: 'language', attrs: [], children: [{ type: 'text', value: targetLang }], selfClosing: false })
    }
    // Give the translated copy its own unique identifier so Readahead treats it as a distinct book.
    const idNode = findFirst(metadata, 'identifier')
    const newUuid = `urn:uuid:${randomUuid()}`
    if (idNode) idNode.children = [{ type: 'text', value: newUuid }]
    const pkgNode = findFirst(opfDoc, 'package')
    if (pkgNode && targetLang) setAttr(pkgNode, 'xml:lang', targetLang)

    // Update `<html lang xml:lang>` and optionally inject bilingual CSS
    for (const [, doc] of docs) {
      const htmlEl = findFirst(doc, 'html')
      if (htmlEl && targetLang) {
        setAttr(htmlEl, 'lang', targetLang)
        setAttr(htmlEl, 'xml:lang', targetLang)
      }
      if (bilingual) {
        const head = findFirst(doc, 'head')
        if (head) {
          head.children.push({
            type: 'element',
            name: 'style',
            local: 'style',
            attrs: [['type', 'text/css']],
            children: [{ type: 'raw', value: BILINGUAL_CSS }],
            selfClosing: false,
          })
        }
      }
    }

    // Update NCX docTitle & uid
    if (ncxDoc) {
      const docTitle = findFirst(ncxDoc, 'doctitle')
      const dtText = docTitle && findFirst(docTitle, 'text')
      if (dtText && nextTitle?.trim()) dtText.children = [{ type: 'text', value: nextTitle.trim() }]
      for (const m of findAll(ncxDoc, 'meta')) {
        if (getAttr(m, 'name') === 'dtb:uid') setAttr(m, 'content', newUuid)
      }
    }

    const entries = [{ name: 'mimetype', content: 'application/epub+zip', stored: true }]
    for (const [path, raw] of files) {
      if (path === 'mimetype') continue
      if (path === opfPath) {
        entries.push({ name: path, content: serializeXml(opfDoc) })
      } else if (path === ncxPath && ncxDoc) {
        entries.push({ name: path, content: serializeXml(ncxDoc) })
      } else if (docs.has(path)) {
        entries.push({ name: path, content: serializeXml(docs.get(path)) })
      } else {
        entries.push({ name: path, content: raw, stored: MEDIA_EXT.test(path) })
      }
    }
    return zip(entries)
  }

  return {
    title,
    author,
    detectedLanguage,
    chapters,
    totalUnits: chapters.reduce((sum, ch) => sum + ch.units.length, 0),
    build,
  }
}

// ---- Clean EPUB 3 builder for translated FB2, TXT, and Markdown books

const EPUB_CSS = `body { margin: 0; line-height: 1.55; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; text-align: left; break-after: avoid; page-break-after: avoid; }
h1 { font-size: 1.55em; margin: 1.4em 0 0.9em; }
h2 { font-size: 1.3em; margin: 1.3em 0 0.7em; }
h3 { font-size: 1.12em; margin: 1.1em 0 0.5em; }
p { margin: 0 0 0.65em; orphans: 2; widows: 2; }
p.bt-orig { opacity: 0.72; margin-bottom: 0.2em; }
p.bt-tr { margin-bottom: 1em; }
blockquote { margin: 0.9em 1.5em; font-style: italic; }
ul, ol { margin: 0.7em 0; padding-left: 1.6em; }
li { margin: 0.25em 0; }
pre { font-size: 0.85em; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0.9em 0; }
figure { margin: 1.2em 0; text-align: center; }
img { max-width: 100%; height: auto; }
hr { border: 0; border-top: 1px solid rgba(128, 128, 128, 0.4); margin: 1.5em auto; width: 40%; }
.poem { margin: 1em 1.5em; }
.poem p { margin: 0.15em 0; }
.cover { text-align: center; }
`

const xhtmlPage = (lang, title, body, epubType = '') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${escapeAttr(lang)}" xml:lang="${escapeAttr(lang)}">
<head>
<meta charset="utf-8"/>
<title>${escapeXml(title)}</title>
<link rel="stylesheet" type="text/css" href="../style.css"/>
</head>
<body${epubType ? ` epub:type="${epubType}"` : ''}>
${body}
</body>
</html>
`

/**
 * Build an EPUB 3 (+ NCX) archive from structured chapters.
 * `chapters`: `[{ title, html }]`, `images`: `[{ name, type, bytes }]`, `cover`: `{ name, type, bytes } | null`.
 */
export async function buildEpub({ title, author = '', language = 'en', description = '', chapters, images = [], cover = null }) {
  const id = `urn:uuid:${randomUuid()}`
  const lang = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(language) ? language : 'en'
  const cleanTitle = (title || 'Book').trim()
  const cleanAuthor = author.trim()
  const safeChapters = chapters.length ? chapters : [{ title: cleanTitle, html: '<p></p>' }]
  const allImages = [...(cover ? [{ ...cover, isCover: true }] : []), ...images]

  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">${id}</dc:identifier>
<dc:title>${escapeXml(cleanTitle)}</dc:title>
${cleanAuthor ? `<dc:creator>${escapeXml(cleanAuthor)}</dc:creator>\n` : ''}<dc:language>${lang}</dc:language>
${description.trim() ? `<dc:description>${escapeXml(description.trim())}</dc:description>\n` : ''}<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+/, '')}</meta>
${cover ? '<meta name="cover" content="i0"/>\n' : ''}</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
${cover ? '<item id="cover" href="text/cover.xhtml" media-type="application/xhtml+xml"/>\n' : ''}${safeChapters.map((_, i) => `<item id="c${i}" href="text/ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('\n')}
${allImages.map((m, i) => `<item id="i${i}" href="images/${escapeAttr(m.name)}" media-type="${escapeAttr(m.type)}"${m.isCover ? ' properties="cover-image"' : ''}/>`).join('\n')}
</manifest>
<spine toc="ncx">
${cover ? '<itemref idref="cover"/>\n' : ''}${safeChapters.map((_, i) => `<itemref idref="c${i}"/>`).join('\n')}
</spine>
</package>
`

  const navItems = safeChapters
    .map((ch, i) => `<li><a href="text/ch${i + 1}.xhtml">${escapeXml(ch.title || `${cleanTitle} ${i + 1}`)}</a></li>`)
    .join('\n')
  const nav = xhtmlPage(
    lang,
    cleanTitle,
    `<nav epub:type="toc" id="toc" role="doc-toc">\n<h1>${escapeXml(cleanTitle)}</h1>\n<ol>\n${navItems}\n</ol>\n</nav>`,
  ).replace('href="../style.css"', 'href="style.css"')

  const ncxPoints = safeChapters
    .map(
      (ch, i) =>
        `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeXml(ch.title || `${cleanTitle} ${i + 1}`)}</text></navLabel><content src="text/ch${i + 1}.xhtml"/></navPoint>`,
    )
    .join('\n')
  const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${lang}">
<head><meta name="dtb:uid" content="${id}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${escapeXml(cleanTitle)}</text></docTitle>
<navMap>
${ncxPoints}
</navMap>
</ncx>
`

  return zip([
    { name: 'mimetype', content: 'application/epub+zip', stored: true },
    {
      name: 'META-INF/container.xml',
      content:
        '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n',
    },
    { name: 'OEBPS/content.opf', content: opf },
    { name: 'OEBPS/nav.xhtml', content: nav },
    { name: 'OEBPS/toc.ncx', content: ncx },
    { name: 'OEBPS/style.css', content: EPUB_CSS },
    ...(cover
      ? [
          {
            name: 'OEBPS/text/cover.xhtml',
            content: xhtmlPage(lang, cleanTitle, `<div class="cover"><img src="../images/${escapeAttr(cover.name)}" alt="${escapeAttr(cleanTitle)}"/></div>`, 'cover'),
          },
        ]
      : []),
    ...safeChapters.map((ch, i) => ({
      name: `OEBPS/text/ch${i + 1}.xhtml`,
      content: xhtmlPage(lang, ch.title || cleanTitle, ch.html, 'bodymatter'),
    })),
    ...allImages.map((m) => ({ name: `OEBPS/images/${m.name}`, content: m.bytes, stored: true })),
  ])
}

function randomUuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  return [...b].map((v, i) => (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + v.toString(16).padStart(2, '0')).join('')
}
