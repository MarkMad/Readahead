// Plain text (.txt) and Markdown (.md / .markdown) reader -> structured chapters -> translated EPUB 3.
// Auto-detects UTF-8, UTF-16, and Windows-1251 encodings, preserves Markdown headings/lists/quotes/code blocks,
// and detects chapters in plain text novels.

import { hasLetters } from '../engine/split.js'
import { detectLanguage } from './detect.js'
import { buildEpub } from './epub.js'
import { escapeXml } from './xml.js'

function decodeTextBytes(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('windows-1251').decode(bytes)
    } catch {
      return new TextDecoder('utf-8').decode(bytes)
    }
  }
}

const CHAPTER_HEADING_RE = /^(?:chapter|part|book|prologue|epilogue|глава|часть|книга|пролог|эпилог|kapitel|teil|buch|prolog|epilog|chapitre|partie|livre|capitolul|partea|cartea)\b[\s\dIVXLCDM.:—–-]*$/i

function parseMarkdown(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    // Fenced code block (kept untranslated)
    const fence = /^(`{3,}|~{3,})/.exec(line.trim())
    if (fence) {
      const mark = fence[1]
      const codeLines = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(mark)) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push({ kind: 'pre', orig: codeLines.join('\n'), translated: codeLines.join('\n'), skip: true })
      continue
    }
    // Horizontal rule
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ kind: 'hr', skip: true })
      i++
      continue
    }
    // Heading
    const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line)
    if (heading) {
      const level = Math.min(3, heading[1].length)
      const content = stripMdInline(heading[2])
      blocks.push({ kind: `h${level}`, orig: content, translated: content })
      i++
      continue
    }
    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const qLines = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ''))
        i++
      }
      const content = stripMdInline(qLines.join(' ').replace(/\s+/g, ' ').trim())
      if (content) blocks.push({ kind: 'blockquote', orig: content, translated: content })
      continue
    }
    // Unordered or ordered list
    const listMatch = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[1])
      const items = []
      while (i < lines.length) {
        const m = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(lines[i])
        if (!m) break
        const content = stripMdInline(m[1].trim())
        if (content) items.push({ orig: content, translated: content })
        i++
      }
      if (items.length) blocks.push({ kind: ordered ? 'ol' : 'ul', items })
      continue
    }
    // Paragraph (join wrapped lines until blank line or block start)
    const pLines = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|~~~|\s*>\s?|\s*([-*+]|\d+[.)])\s)/.test(lines[i])
    ) {
      pLines.push(lines[i].trim())
      i++
    }
    const content = stripMdInline(pLines.join(' ').replace(/\s+/g, ' ').trim())
    if (content) blocks.push({ kind: 'p', orig: content, translated: content })
  }
  return blocks
}

function stripMdInline(s) {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
}

function parsePlainText(text) {
  const blocks = []
  const chunks = text.replace(/\r\n?/g, '\n').split(/\n\s*\n+/)
  for (const raw of chunks) {
    const clean = raw.replace(/\s+/g, ' ').trim()
    if (!clean) continue
    if (clean.length <= 80 && CHAPTER_HEADING_RE.test(clean)) {
      blocks.push({ kind: 'h1', orig: clean, translated: clean })
    } else {
      blocks.push({ kind: 'p', orig: clean, translated: clean })
    }
  }
  return blocks
}

/** Group flat blocks into chapters on `h1` headings (or every ~45 paragraphs for headingless texts). */
function groupIntoChapters(blocks, bookTitle) {
  const hasH1 = blocks.some((b) => b.kind === 'h1')
  const chapters = []
  let current = { title: bookTitle, blocks: [], units: [] }

  const pushChapter = () => {
    if (current.blocks.length) chapters.push(current)
  }

  for (const block of blocks) {
    if (hasH1 && block.kind === 'h1' && current.blocks.length) {
      pushChapter()
      current = { title: block.orig, blocks: [], units: [] }
    } else if (!hasH1 && current.blocks.length >= 45) {
      pushChapter()
      current = { title: `${bookTitle} (${chapters.length + 1})`, blocks: [], units: [] }
    }
    if (block.kind === 'h1' && !current.blocks.length) current.title = block.orig
    current.blocks.push(block)
  }
  pushChapter()
  return chapters
}

/** Parse a `.txt`, `.md`, or `.markdown` book into a translatable handle producing an EPUB 3. */
export async function openTextBook(bytes, format = 'txt', fallbackMeta = {}) {
  const text = decodeTextBytes(bytes).replace(/^\ufeff/, '')
  const title = fallbackMeta.title || 'Book'
  const author = fallbackMeta.author || ''
  const isMarkdown = format === 'md' || format === 'markdown'

  const blocks = isMarkdown ? parseMarkdown(text) : parsePlainText(text)
  const chapters = groupIntoChapters(blocks, title)
  let sample = ''

  for (const ch of chapters) {
    for (const block of ch.blocks) {
      if (block.skip) continue
      if (block.kind === 'ul' || block.kind === 'ol') {
        for (const item of block.items) {
          if (!hasLetters(item.orig)) continue
          if (sample.length < 6000) sample += `${item.orig}\n`
          ch.units.push({
            text: item.orig,
            apply(tr) {
              item.translated = tr
            },
          })
        }
        continue
      }
      if (!hasLetters(block.orig)) continue
      if (sample.length < 6000) sample += `${block.orig}\n`
      const isChapterHeading = block.kind === 'h1' && block === ch.blocks[0]
      ch.units.push({
        text: block.orig,
        apply(tr) {
          block.translated = tr
          if (isChapterHeading) ch.title = tr
        },
      })
    }
  }

  const detectedLanguage = detectLanguage(sample, fallbackMeta.language)

  function renderChapter(ch, bilingual) {
    return ch.blocks
      .map((b) => {
        if (b.kind === 'hr') return '<hr/>'
        if (b.kind === 'pre') return `<pre><code>${escapeXml(b.orig)}</code></pre>`
        if (b.kind === 'ul' || b.kind === 'ol') {
          const lis = b.items
            .map((it) => {
              if (bilingual && it.translated !== it.orig) {
                return `<li><p class="bt-orig">${escapeXml(it.orig)}</p><p class="bt-tr">${escapeXml(it.translated)}</p></li>`
              }
              return `<li>${escapeXml(it.translated)}</li>`
            })
            .join('\n')
          return `<${b.kind}>\n${lis}\n</${b.kind}>`
        }
        if (b.kind === 'h1' || b.kind === 'h2' || b.kind === 'h3') {
          const label = bilingual && b.translated !== b.orig ? `${b.orig} — ${b.translated}` : b.translated
          return `<${b.kind}>${escapeXml(label)}</${b.kind}>`
        }
        if (b.kind === 'blockquote') {
          if (bilingual && b.translated !== b.orig) {
            return `<blockquote><p class="bt-orig">${escapeXml(b.orig)}</p><p class="bt-tr">${escapeXml(b.translated)}</p></blockquote>`
          }
          return `<blockquote><p>${escapeXml(b.translated)}</p></blockquote>`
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
      chapters: chapters.map((ch) => ({
        title: ch.title,
        html: renderChapter(ch, bilingual),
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
