// Sync storage layout v2: folder structure, version marker, and readable book filenames
// (mirrors src-tauri/src/sync/layout.rs rule-for-rule so desktop, mobile, and web stay interchangeable).

/** Storage layout version written to `version.txt`. Independent of the app version. */
export const CURRENT_VERSION = 2

export const VERSION_FILE = 'version.txt'
export const STATE_FILE = 'state.json'
export const PLUGINS_FILE = 'plugins.json'
export const STATS_FILE = 'stats.json'
export const LEGACY_STATE_FILE = 'readahead-sync.json'

/**
 * Plain-text notice left in `readahead-sync.json` after migrating v1 -> v2.
 * Older app versions parse `readahead-sync.json` as JSON and refuse to overwrite anything on error.
 */
export const UPGRADED_NOTICE =
  'This sync folder was upgraded to Readahead sync v2. Please update Readahead to continue syncing.\n'

export type Area = 'books' | 'covers' | 'edits'

export const formatVersion = (version: number): Uint8Array => new TextEncoder().encode(`v${version}\n`)

/** Parse `version.txt` contents (`"v2"`, `"v2\n"`, `"2"`, etc.) into a positive version number. */
export function parseVersion(bytes: Uint8Array): number {
  let raw: string
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw 'Could not read version.txt (not valid UTF-8). Nothing was changed.'
  }
  const trimmed = raw.trim()
  const num = trimmed.startsWith('v') || trimmed.startsWith('V') ? trimmed.slice(1) : trimmed
  if (!/^\d+$/.test(num)) throw `Could not understand version.txt (“${trimmed}”). Nothing was changed.`
  const version = Number.parseInt(num, 10)
  if (!Number.isSafeInteger(version) || version < 1) {
    throw `Could not understand version.txt (“${trimmed}”). Nothing was changed.`
  }
  return version
}

/** Short, stable tag taken from the book's content hash ID (first 8 code points). */
export function idTag(id: string): string {
  return Array.from(id).slice(0, 8).join('')
}

function sanitizePart(text: string, maxChars: number): string {
  const clean = Array.from(text, (c) => {
    const code = c.codePointAt(0)!
    if (code < 0x20 || code === 0x7f || '/\\:*?"<>|[]'.includes(c)) return ' '
    return c
  }).join('')
  const collapsed = clean.trim().replace(/\s+/g, ' ')
  const truncated = Array.from(collapsed).slice(0, maxChars).join('')
  return truncated.replace(/^[.\s-]+|[.\s-]+$/g, '')
}

/** Deterministic, human-readable filename inside `books/`: `Title - Author [id8].format`. */
export function bookFileName(id: string, title: string, author: string, format: string): string {
  const cleanTitle = sanitizePart(title, 60)
  const cleanAuthor = sanitizePart(author, 35)
  const label = !cleanTitle && !cleanAuthor
    ? 'Untitled'
    : !cleanTitle
      ? `Untitled - ${cleanAuthor}`
      : !cleanAuthor
        ? cleanTitle
        : `${cleanTitle} - ${cleanAuthor}`
  return `${label} [${idTag(id)}].${format}`
}

/** Parse `[idTag, format]` from a v2 book filename like `"Dune - Frank Herbert [a1b2c3d4].epub"`. */
export function parseBookFile(name: string): [string, string] | null {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return null
  const stem = name.slice(0, dot)
  const format = name.slice(dot + 1)
  if (!stem.endsWith(']')) return null
  const open = stem.lastIndexOf('[')
  if (open < 0) return null
  const tag = stem.slice(open + 1, -1)
  if (!tag || !/^[A-Za-z0-9_-]+$/.test(tag)) return null
  return [tag, format]
}

/** Find the remote filename in `books/` matching a book's `(id, format)`. */
export function findBookBlob(books: string[], id: string, format: string): string | null {
  const want = idTag(id)
  return books.find((name) => {
    const parsed = parseBookFile(name)
    return parsed !== null && parsed[0] === want && parsed[1] === format
  }) ?? null
}

/** Filename for an in-app edited book stored inside `edits/`. */
export const editFileName = (id: string, fileAt: number, format: string) => `${id}.${fileAt}.${format}`

/** Parse `[id, fileAt, format]` from an edit filename inside `edits/`. */
export function parseEditFile(name: string): [string, number, string] | null {
  const parts = name.split('.')
  if (parts.length !== 3 || !parts[0] || !parts[2] || !/^-?\d+$/.test(parts[1]!)) return null
  const fileAt = Number.parseInt(parts[1]!, 10)
  if (!Number.isSafeInteger(fileAt)) return null
  return [parts[0]!, fileAt, parts[2]!]
}

/** Extract the book ID from a cover filename inside `covers/`. */
export const coverBookId = (name: string) => name.split('.')[0] ?? ''

export type LegacyBlob =
  | { kind: 'book'; id: string; format: string }
  | { kind: 'edit'; id: string; fileAt: number; format: string }
  | { kind: 'cover'; file: string }

/** Parse a legacy v1 blob name (`book-<id>.<ext>`, `book-<id>.<ts>.<ext>`, `cover-<file>`). */
export function parseLegacyBlob(name: string): LegacyBlob | null {
  if (name.startsWith('book-')) {
    const parts = name.slice('book-'.length).split('.')
    if (parts.length === 2 && parts[0] && parts[1]) {
      return { kind: 'book', id: parts[0], format: parts[1] }
    }
    if (parts.length === 3 && parts[0] && parts[2] && /^-?\d+$/.test(parts[1]!)) {
      return { kind: 'edit', id: parts[0], fileAt: Number.parseInt(parts[1]!, 10), format: parts[2] }
    }
    return null
  }
  if (name.startsWith('cover-')) {
    const file = name.slice('cover-'.length)
    if (file && file.includes('.')) return { kind: 'cover', file }
  }
  return null
}
