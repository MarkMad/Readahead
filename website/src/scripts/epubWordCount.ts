// Zero-dependency client-side EPUB word counter using the browser's built-in DecompressionStream('deflate-raw').
// Files never leave the user's browser.

export interface LocalEpubStats {
  title: string
  author: string
  words: number
  pages: number
}

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  offset: number
}

const decoder = new TextDecoder()

function parseCentralDirectory(buf: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buf)
  const len = buf.byteLength
  // Locate End of Central Directory (signature 0x06054b50) within last 64 KB
  const minOffset = Math.max(0, len - 65557)
  let eocd = -1
  for (let i = len - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not a valid ZIP/EPUB archive')

  const totalEntries = view.getUint16(eocd + 10, true)
  let ptr = view.getUint32(eocd + 16, true)
  const entries: ZipEntry[] = []

  for (let n = 0; n < totalEntries && ptr + 46 <= len; n++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break
    const method = view.getUint16(ptr + 10, true)
    const compressedSize = view.getUint32(ptr + 20, true)
    const nameLen = view.getUint16(ptr + 28, true)
    const extraLen = view.getUint16(ptr + 30, true)
    const commentLen = view.getUint16(ptr + 32, true)
    const offset = view.getUint32(ptr + 42, true)
    const name = decoder.decode(new Uint8Array(buf, ptr + 46, nameLen))
    entries.push({ name, method, compressedSize, offset })
    ptr += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

async function readEntryText(buf: ArrayBuffer, entry: ZipEntry): Promise<string> {
  const view = new DataView(buf)
  const off = entry.offset
  if (view.getUint32(off, true) !== 0x04034b50) return ''
  const nameLen = view.getUint16(off + 26, true)
  const extraLen = view.getUint16(off + 28, true)
  const start = off + 30 + nameLen + extraLen
  const slice = new Uint8Array(buf, start, entry.compressedSize)

  if (entry.method === 0) return decoder.decode(slice)
  if (entry.method !== 8) return ''

  const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return await new Response(stream).text()
}

const WORD_RE = /\p{L}[\p{L}\p{N}'’-]*/gu

function countHtmlWords(html: string): number {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const el of doc.querySelectorAll('script, style, svg, math')) el.remove()
  const text = doc.body?.textContent ?? ''
  const matches = text.match(WORD_RE)
  return matches ? matches.length : 0
}

export async function countEpubWords(file: File): Promise<LocalEpubStats> {
  if (file.size > 120 * 1024 * 1024) throw new Error('File is larger than 120 MB')
  const buf = await file.arrayBuffer()
  const entries = parseCentralDirectory(buf)

  let title = file.name.replace(/\.epub$/i, '').replace(/[_-]+/g, ' ').trim()
  let author = ''

  // Try to read OPF metadata for title & author
  const opfEntry = entries.find((e) => /\.opf$/i.test(e.name))
  if (opfEntry) {
    try {
      const opfText = await readEntryText(buf, opfEntry)
      const doc = new DOMParser().parseFromString(opfText, 'application/xml')
      const dcTitle = doc.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim()
      const dcCreator = doc.getElementsByTagNameNS('*', 'creator')[0]?.textContent?.trim()
      if (dcTitle) title = dcTitle
      if (dcCreator) author = dcCreator
    } catch {}
  }

  // Count words across all HTML/XHTML chapters (skip navigation/toc-only stubs if huge number of files)
  const htmlEntries = entries.filter((e) => /\.(xhtml|html|htm)$/i.test(e.name) && !/^__MACOSX\//.test(e.name))
  if (!htmlEntries.length) throw new Error('No readable chapters found in EPUB')

  let words = 0
  for (const entry of htmlEntries) {
    try {
      const html = await readEntryText(buf, entry)
      words += countHtmlWords(html)
    } catch {}
  }
  if (words < 10) throw new Error('Could not extract text from EPUB')

  return {
    title,
    author,
    words,
    pages: Math.max(1, Math.round(words / 275)),
  }
}
