// Working out what a file is and what it is called (src-tauri/src/library.rs, the same rules).

export const SUPPORTED = ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz', 'cbr', 'cb7', 'pdf', 'djvu', 'djv', 'txt', 'md', 'markdown', 'docx', 'pptx', 'xlsx', 'csv', 'rtf']

/** The title of a book whose name nothing told. */
export const UNTITLED = 'Untitled'

/** Undo percent-encoding (`%20` and so on) in a name. */
export function percentDecode(s: string): string {
  const bytes = new TextEncoder().encode(s)
  const out: number[] = []
  for (let i = 0; i < bytes.length; ) {
    if (bytes[i] === 0x25 && i + 2 < bytes.length) {
      const pair = String.fromCharCode(bytes[i + 1]!, bytes[i + 2]!)
      // Both have to be hex digits: parseInt would read "1g" as 1.
      if (/^[0-9a-fA-F]{2}$/.test(pair)) {
        out.push(Number.parseInt(pair, 16))
        i += 3
        continue
      }
    }
    out.push(bytes[i]!)
    i++
  }
  return new TextDecoder().decode(new Uint8Array(out))
}

/**
 * A book's title and lower-case extension from its file name, or from a link, which ends in the name or in an id like
 * primary%3ADownload%2Fbook.epub or document/1234. An id says nothing: that is "Untitled".
 */
export function nameParts(name: string): { title: string; ext: string } {
  const last = percentDecode(name).split(/[/\\:]/).pop()!.trim()
  const dot = last.lastIndexOf('.')
  let stem = last
  let ext = ''
  if (dot >= 0 && !last.slice(dot + 1).includes(' ')) {
    stem = last.slice(0, dot).trim()
    ext = last.slice(dot + 1).toLowerCase()
  }
  return { title: !stem || /^[0-9]+$/.test(stem) ? UNTITLED : stem, ext }
}

const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)

/** Work out a book's format from its first bytes, for files that arrive without a usable name. */
export function sniffFormat(bytes: Uint8Array): string | null {
  const starts = (s: string) => s.length <= bytes.length && latin1(bytes.subarray(0, s.length)) === s
  if (starts('%PDF')) return 'pdf'
  if (starts('AT&TFORM') && /^DJV[UM]/.test(latin1(bytes.subarray(12, 16)))) return 'djvu'
  if (starts('{\\rtf')) return 'rtf'
  if (starts('PK\x03\x04')) {
    // Office files are zips too; the names of their parts are listed at the end.
    const tail = latin1(bytes.subarray(Math.max(0, bytes.length - 256 * 1024)))
    for (const [part, format] of [['word/document.xml', 'docx'], ['ppt/presentation.xml', 'pptx'], ['xl/workbook.xml', 'xlsx']] as const) {
      if (tail.includes(part)) return format
    }
    // An EPUB is a zip whose first entry is "mimetype", holding this text; other zips are comics.
    return latin1(bytes.subarray(0, 120)).includes('application/epub+zip') ? 'epub' : 'cbz'
  }
  if (starts('Rar!\x1a\x07')) return 'cbr'
  if (starts('7z\xbc\xaf\x27\x1c')) return 'cb7'
  if (bytes.length > 68 && ['BOOKMOBI', 'TEXtREAd'].includes(latin1(bytes.subarray(60, 68)))) return 'mobi'
  const head = bytes.subarray(0, 4096)
  if (new TextDecoder().decode(head.subarray(0, 512)).includes('<FictionBook')) return 'fb2'
  // Anything else readable as text (no NUL bytes) is shown as plain text.
  return head.length && !head.includes(0) ? 'txt' : null
}

/** The first 32 characters of the file's SHA-256: a book's id, the same on every device. */
export async function bookId(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
  return [...digest.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** What a catalog's download is, or why it is not a book: a sign-in or "please wait" page comes in place of one. */
export function downloadFormat(bytes: Uint8Array, said: string): string {
  const start = new TextDecoder().decode(bytes.subarray(0, 256)).trimStart().toLowerCase()
  if (!bytes.length || start.startsWith('<!doctype html') || start.startsWith('<html')) throw 'The catalog sent a web page instead of the book'
  if (SUPPORTED.includes(said)) return said
  const found = sniffFormat(bytes)
  if (!found) throw 'That is not a book this app can read'
  return found
}

/** The type of a picture from its first bytes, or null if it is not one. */
export function pictureType(b: Uint8Array): { ext: string; mime: string } | null {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0))
  if (b[0] === 0x89 && at(1, 'PNG')) return { ext: 'png', mime: 'image/png' }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' }
  if (at(0, 'GIF8')) return { ext: 'gif', mime: 'image/gif' }
  if (at(0, 'RIFF') && at(8, 'WEBP')) return { ext: 'webp', mime: 'image/webp' }
  return null
}
