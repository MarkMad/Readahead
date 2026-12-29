// FB2 and FBZ (zipped FB2) reader -> structured chapters -> translated EPUB 3.
// Handles UTF-8, UTF-16, and Windows-1251 encoded Russian/Eastern European FictionBook files,
// preserving covers, embedded images, poems, epigraphs, citations, and notes.

import { hasLetters } from '../engine/split.js'
import { detectLanguage } from './detect.js'
import { buildEpub } from './epub.js'
import { decodeXmlBytes, escapeAttr, escapeXml, findAll, findFirst, getAttr, parseXml, textContent } from './xml.js'
import { unzip } from './zip.js'

const mimeExt = (type) => {
  const low = String(type || '').toLowerCase()
  if (low.includes('png')) return 'png'
  if (low.includes('gif')) return 'gif'
  if (low.includes('webp')) return 'webp'
  return 'jpg'
}

function decodeBase64(str) {
  const clean = str.replace(/\s+/g, '')
  const raw = atob(clean)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function imageRefOf(node) {
  const href = getAttr(node, 'l:href') || getAttr(node, 'xlink:href') || getAttr(node, 'href') || ''
  return href.replace(/^#/, '')
}

/** Parse an `.fb2` or `.fbz` file (`Uint8Array`) into a translatable handle producing an EPUB 3. */
export async function openFb2(bytes, format = 'fb2', fallbackMeta = {}) {
  let xmlBytes = bytes
  if (format === 'fbz' || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    const entries = await unzip(bytes)
    const fb2Entry = [...entries.entries()].find(([name]) => /\.fb2$/i.test(name)) ?? [...entries.entries()][0]
    if (!fb2Entry) throw new Error('FBZ archive contains no FB2 file')
    xmlBytes = fb2Entry[1]
  }

  const doc = parseXml(decodeXmlBytes(xmlBytes), { htmlVoid: false })
  const titleInfo = findFirst(doc, 'title-info')
  const title = textContent(findFirst(titleInfo, 'book-title')).trim() || fallbackMeta.title || 'Book'
  const metaLang = textContent(findFirst(titleInfo, 'lang')).trim() || fallbackMeta.language || ''

  const authorNode = findFirst(titleInfo, 'author')
  const authorParts = authorNode
    ? ['first-name', 'middle-name', 'last-name', 'nickname'].map((tag) => textContent(findFirst(authorNode, tag)).trim()).filter(Boolean)
    : []
  const author = authorParts.join(' ') || fallbackMeta.author || ''

  const annotationNode = findFirst(titleInfo, 'annotation')
  let description = annotationNode ? textContent(annotationNode).replace(/\s+/g, ' ').trim() : ''

  // Extract embedded `<binary>` images
  const binaryMap = new Map()
  let imgCounter = 0
  for (const bin of findAll(doc, 'binary')) {
    const id = getAttr(bin, 'id')
    if (!id) continue
    const type = getAttr(bin, 'content-type') || 'image/jpeg'
    try {
      const data = decodeBase64(textContent(bin))
      const name = `img${++imgCounter}.${mimeExt(type)}`
      binaryMap.set(id, { id, name, type, bytes: data })
    } catch {
      // Skip malformed binary image
    }
  }

  const coverImgNode = findFirst(findFirst(titleInfo, 'coverpage'), 'image')
  const coverId = coverImgNode ? imageRefOf(coverImgNode) : ''
  const cover = coverId && binaryMap.has(coverId) ? binaryMap.get(coverId) : null
  const usedImages = new Map()
  const useImage = (id) => {
    const item = binaryMap.get(id)
    if (!item) return null
    if (item !== cover) usedImages.set(item.name, item)
    return item
  }

  const chapters = []
  let sample = ''

  function collectBlocks(container, blocks, units) {
    for (const child of container.children) {
      if (child.type !== 'element') continue
      const tag = child.local
      if (tag === 'p' || tag === 'v' || tag === 'subtitle' || tag === 'text-author') {
        const text = textContent(child).replace(/\s+/g, ' ').trim()
        if (!text) continue
        const block = { kind: tag === 'subtitle' ? 'h3' : tag === 'v' ? 'verse' : 'p', orig: text, translated: text }
        blocks.push(block)
        if (hasLetters(text)) {
          if (sample.length < 6000) sample += `${text}\n`
          units.push({
            text,
            apply(tr) {
              block.translated = tr
            },
          })
        }
      } else if (tag === 'title') {
        const text = textContent(child).replace(/\s+/g, ' ').trim()
        if (!text) continue
        const block = { kind: 'h2', orig: text, translated: text }
        blocks.push(block)
        if (hasLetters(text)) {
          units.push({
            text,
            apply(tr) {
              block.translated = tr
            },
          })
        }
      } else if (tag === 'empty-line') {
        blocks.push({ kind: 'hr' })
      } else if (tag === 'image') {
        const img = useImage(imageRefOf(child))
        if (img) blocks.push({ kind: 'img', name: img.name })
      } else if (tag === 'epigraph' || tag === 'cite') {
        const inner = []
        collectBlocks(child, inner, units)
        if (inner.length) blocks.push({ kind: 'quote', items: inner })
      } else if (tag === 'poem' || tag === 'stanza') {
        const inner = []
        collectBlocks(child, inner, units)
        if (inner.length) blocks.push({ kind: 'poem', items: inner })
      } else if (tag === 'section') {
        // Nested section becomes its own chapter if it has substantial content
        addSection(child)
      }
    }
  }

  function addSection(sectionNode, fallbackTitle = '') {
    const blocks = []
    const units = []
    const titleEl = sectionNode.children.find((c) => c.type === 'element' && c.local === 'title')
    const rawHeading = titleEl ? textContent(titleEl).replace(/\s+/g, ' ').trim() : fallbackTitle
    const chapterMeta = { title: rawHeading || title, blocks, units }
    if (titleEl && rawHeading) {
      const hBlock = { kind: 'h1', orig: rawHeading, translated: rawHeading }
      blocks.push(hBlock)
      if (hasLetters(rawHeading)) {
        units.push({
          text: rawHeading,
          apply(tr) {
            hBlock.translated = tr
            chapterMeta.title = tr
          },
        })
      }
    }
    for (const child of sectionNode.children) {
      if (child === titleEl) continue
      if (child.type !== 'element') continue
      if (child.local === 'section') {
        if (blocks.length) chapters.push(chapterMeta)
        addSection(child)
        return
      }
      collectBlocks({ children: [child] }, blocks, units)
    }
    if (blocks.length) chapters.push(chapterMeta)
  }

  const bodies = findAll(doc, 'body')
  for (const body of bodies) {
    const bodyName = getAttr(body, 'name') || ''
    const topSections = body.children.filter((c) => c.type === 'element' && c.local === 'section')
    if (topSections.length) {
      for (const sec of topSections) addSection(sec, bodyName === 'notes' ? 'Notes' : '')
    } else {
      addSection(body, bodyName === 'notes' ? 'Notes' : title)
    }
  }

  // Translate annotation description too if present
  if (hasLetters(description)) {
    const targetChapter = chapters[0] ?? { title, blocks: [], units: [] }
    if (!chapters.length) chapters.push(targetChapter)
    targetChapter.units.push({
      text: description,
      apply(tr) {
        description = tr
      },
    })
  }

  const detectedLanguage = detectLanguage(sample, metaLang)

  function renderBlocks(blocks, bilingual) {
    return blocks
      .map((b) => {
        if (b.kind === 'hr') return '<hr/>'
        if (b.kind === 'img') return `<figure><img src="../images/${escapeAttr(b.name)}" alt=""/></figure>`
        if (b.kind === 'quote') return `<blockquote>${renderBlocks(b.items, bilingual)}</blockquote>`
        if (b.kind === 'poem') return `<div class="poem">${renderBlocks(b.items, bilingual)}</div>`
        if (b.kind === 'h1' || b.kind === 'h2' || b.kind === 'h3') {
          const text = bilingual && b.translated !== b.orig ? `${b.orig} — ${b.translated}` : b.translated
          return `<${b.kind}>${escapeXml(text)}</${b.kind}>`
        }
        if (bilingual && b.translated !== b.orig) {
          return `<p class="bt-orig">${escapeXml(b.orig)}</p><p class="bt-tr">${escapeXml(b.translated)}</p>`
        }
        return `<p>${escapeXml(b.translated)}</p>`
      })
      .join('\n')
  }

  async function build({ title: nextTitle, author: nextAuthor, targetLang, bilingual = false }) {
    return buildEpub({
      title: nextTitle || title,
      author: nextAuthor ?? author,
      language: targetLang,
      description,
      cover,
      images: [...usedImages.values()],
      chapters: chapters.map((ch) => ({
        title: ch.title,
        html: renderBlocks(ch.blocks, bilingual),
      })),
    })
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
