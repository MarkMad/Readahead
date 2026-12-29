// Local browser storage for readaheadnow.com/tools.
// Keeps user books, plugin work state, and downloaded offline translation models 100% locally in IndexedDB —
// files never leave the browser.

export interface ToolBookRecord {
  id: string
  fileName: string
  title: string
  author: string
  format: string
  language: string
  size: number
  addedAt: number
  lastReadAt: number | null
  generatedBy: string | null
  bytes: ArrayBuffer
  coverBlob: Blob | null
}

/** Plugin-facing book metadata (matches Readahead's `Book` interface in readahead.d.ts). */
export interface ToolBookMeta {
  id: string
  fileName: string
  title: string
  author: string
  format: string
  size: number
  addedAt: number
  lastReadAt: number | null
  location: string | null
  progress: number
  page: number | null
  totalPages: number | null
  read: boolean | null
  tags: string[]
  series: string
  seriesIndex: string
  publisher: string
  language: string
  published: string
  isbn: string
  description: string
  folder: string | null
  generatedBy: string | null
}

const DB_NAME = 'readahead-tools-v1'
const DB_VERSION = 1
const BOOKS_STORE = 'books'
const CACHE_STORE = 'cache'
const DATA_STORE = 'data'
const MAX_CACHE_FILE = 64 * 1024 * 1024

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(BOOKS_STORE)) db.createObjectStore(BOOKS_STORE, { keyPath: 'id' })
        if (!db.objectStoreNames.contains(CACHE_STORE)) db.createObjectStore(CACHE_STORE, { keyPath: 'key' })
        if (!db.objectStoreNames.contains(DATA_STORE)) db.createObjectStore(DATA_STORE, { keyPath: 'pluginId' })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('Could not open local browser storage'))
    })
  }
  return dbPromise
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---- Lightweight ZIP / EPUB metadata + cover extractor (uses built-in DecompressionStream)

export interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  offset: number
}

const textDecoder = new TextDecoder()

export function parseZipCentralDirectory(buf: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buf)
  const len = buf.byteLength
  const minOffset = Math.max(0, len - 65557)
  let eocd = -1
  for (let i = len - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return []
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
    const name = textDecoder.decode(new Uint8Array(buf, ptr + 46, nameLen))
    entries.push({ name, method, compressedSize, offset })
    ptr += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

export async function readZipEntryBytes(buf: ArrayBuffer, entry: ZipEntry): Promise<Uint8Array | null> {
  const view = new DataView(buf)
  const off = entry.offset
  if (off + 30 > buf.byteLength || view.getUint32(off, true) !== 0x04034b50) return null
  const nameLen = view.getUint16(off + 26, true)
  const extraLen = view.getUint16(off + 28, true)
  const start = off + 30 + nameLen + extraLen
  if (start + entry.compressedSize > buf.byteLength) return null
  const slice = new Uint8Array(buf, start, entry.compressedSize)
  if (entry.method === 0) return slice.slice()
  if (entry.method !== 8) return null
  try {
    const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return null
  }
}

function resolveZipPath(basePath: string, href: string): string {
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0])
  const dir = basePath.includes('/') ? basePath.slice(0, basePath.lastIndexOf('/') + 1) : ''
  const out: string[] = []
  for (const part of (dir + clean).split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

async function inspectEpubMeta(buf: ArrayBuffer): Promise<{ title?: string; author?: string; language?: string; coverBlob?: Blob | null }> {
  const entries = parseZipCentralDirectory(buf)
  if (!entries.length) return {}
  const byName = new Map(entries.map((e) => [e.name, e]))

  let opfPath = ''
  const containerEntry = byName.get('META-INF/container.xml')
  if (containerEntry) {
    const raw = await readZipEntryBytes(buf, containerEntry)
    if (raw) {
      const doc = new DOMParser().parseFromString(textDecoder.decode(raw), 'application/xml')
      opfPath = doc.querySelector('rootfile')?.getAttribute('full-path') ?? ''
    }
  }
  const opfEntry = (opfPath ? byName.get(opfPath) : null) ?? entries.find((e) => /\.opf$/i.test(e.name))
  if (!opfEntry) return {}

  const opfBytes = await readZipEntryBytes(buf, opfEntry)
  if (!opfBytes) return {}
  const opfDoc = new DOMParser().parseFromString(textDecoder.decode(opfBytes), 'application/xml')

  const title = opfDoc.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim()
  const author = opfDoc.getElementsByTagNameNS('*', 'creator')[0]?.textContent?.trim()
  const language = opfDoc.getElementsByTagNameNS('*', 'language')[0]?.textContent?.trim()

  // Extract cover image when present
  let coverHref = ''
  let coverMime = 'image/jpeg'
  const items = [...opfDoc.getElementsByTagNameNS('*', 'item')]
  const coverProp = items.find((it) => (it.getAttribute('properties') ?? '').split(/\s+/).includes('cover-image'))
  if (coverProp) {
    coverHref = coverProp.getAttribute('href') ?? ''
    coverMime = coverProp.getAttribute('media-type') ?? coverMime
  } else {
    const metas = [...opfDoc.getElementsByTagNameNS('*', 'meta')]
    const coverMeta = metas.find((m) => m.getAttribute('name') === 'cover')
    const coverId = coverMeta?.getAttribute('content')
    if (coverId) {
      const matched = items.find((it) => it.getAttribute('id') === coverId)
      if (matched) {
        coverHref = matched.getAttribute('href') ?? ''
        coverMime = matched.getAttribute('media-type') ?? coverMime
      }
    }
  }

  let coverBlob: Blob | null = null
  if (coverHref) {
    const resolved = resolveZipPath(opfEntry.name, coverHref)
    const imgEntry = byName.get(resolved) ?? entries.find((e) => e.name.toLowerCase() === resolved.toLowerCase())
    if (imgEntry) {
      const imgBytes = await readZipEntryBytes(buf, imgEntry)
      if (imgBytes && imgBytes.byteLength > 0 && imgBytes.byteLength < 8 * 1024 * 1024) {
        coverBlob = new Blob([imgBytes as BlobPart], { type: coverMime })
      }
    }
  }

  return { title, author, language, coverBlob }
}

function cleanFileTitle(name: string): { title: string; format: string } {
  const dot = name.lastIndexOf('.')
  const format = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  const stem = (dot > 0 ? name.slice(0, dot) : name).replace(/[_]+/g, ' ').trim() || 'Untitled'
  return { title: stem, format }
}

function toMeta(rec: ToolBookRecord): ToolBookMeta {
  return {
    id: rec.id,
    fileName: rec.fileName,
    title: rec.title,
    author: rec.author,
    format: rec.format,
    size: rec.size,
    addedAt: rec.addedAt,
    lastReadAt: rec.lastReadAt,
    location: null,
    progress: 0,
    page: null,
    totalPages: null,
    read: null,
    tags: [],
    series: '',
    seriesIndex: '',
    publisher: '',
    language: rec.language,
    published: '',
    isbn: '',
    description: '',
    folder: null,
    generatedBy: rec.generatedBy,
  }
}

// ---- Local Books API

export async function listToolBooks(): Promise<ToolBookMeta[]> {
  const db = await openDb()
  const tx = db.transaction(BOOKS_STORE, 'readonly')
  const records = (await idbReq(tx.objectStore(BOOKS_STORE).getAll())) as ToolBookRecord[]
  return records
    .sort((a, b) => (b.lastReadAt ?? b.addedAt) - (a.lastReadAt ?? a.addedAt))
    .map(toMeta)
}

export async function getToolBook(id: string): Promise<ToolBookMeta | null> {
  const db = await openDb()
  const tx = db.transaction(BOOKS_STORE, 'readonly')
  const rec = (await idbReq(tx.objectStore(BOOKS_STORE).get(id))) as ToolBookRecord | undefined
  return rec ? toMeta(rec) : null
}

export async function getToolBookRecord(id: string): Promise<ToolBookRecord | null> {
  const db = await openDb()
  const tx = db.transaction(BOOKS_STORE, 'readonly')
  const rec = (await idbReq(tx.objectStore(BOOKS_STORE).get(id))) as ToolBookRecord | undefined
  return rec ?? null
}

export async function getToolBookCover(id: string): Promise<Blob | null> {
  const rec = await getToolBookRecord(id)
  return rec?.coverBlob ?? null
}

/** Always returns a fresh copy so transferring `bytes.buffer` to a Web Worker never empties the stored file. */
export async function getToolBookBytes(id: string): Promise<Uint8Array<ArrayBuffer>> {
  const rec = await getToolBookRecord(id)
  if (!rec) throw new Error('Book not found in local workspace')
  return new Uint8Array(rec.bytes.slice(0))
}

export async function addToolBook(
  name: string,
  bytes: Uint8Array,
  options: { generatedBy?: string | null; title?: string; author?: string } = {},
): Promise<{ book: ToolBookMeta; isNew: boolean }> {
  const { title: fallbackTitle, format } = cleanFileTitle(name)
  if (!format) throw new Error('File must have a recognized format extension')
  const copy = bytes.slice()
  const hash = (await sha256Hex(copy)).slice(0, 24)
  const id = `${format}-${hash}`

  const existing = await getToolBookRecord(id)
  if (existing) {
    existing.lastReadAt = Date.now()
    if (options.generatedBy && !existing.generatedBy) existing.generatedBy = options.generatedBy
    const db = await openDb()
    const tx = db.transaction(BOOKS_STORE, 'readwrite')
    await idbReq(tx.objectStore(BOOKS_STORE).put(existing))
    return { book: toMeta(existing), isNew: false }
  }

  let title = options.title?.trim() || fallbackTitle
  let author = options.author?.trim() || ''
  let language = ''
  let coverBlob: Blob | null = null

  if (format === 'epub') {
    try {
      const meta = await inspectEpubMeta(copy.buffer)
      if (meta.title) title = meta.title
      if (meta.author) author = meta.author
      if (meta.language) language = meta.language
      if (meta.coverBlob) coverBlob = meta.coverBlob
    } catch {}
  }

  const record: ToolBookRecord = {
    id,
    fileName: name,
    title,
    author,
    format,
    language,
    size: copy.byteLength,
    addedAt: Date.now(),
    lastReadAt: Date.now(),
    generatedBy: options.generatedBy ?? null,
    bytes: copy.buffer,
    coverBlob,
  }

  const db = await openDb()
  const tx = db.transaction(BOOKS_STORE, 'readwrite')
  await idbReq(tx.objectStore(BOOKS_STORE).put(record))
  return { book: toMeta(record), isNew: true }
}

export async function removeToolBook(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(BOOKS_STORE, 'readwrite')
  await idbReq(tx.objectStore(BOOKS_STORE).delete(id))
}

export async function clearToolBooks(): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(BOOKS_STORE, 'readwrite')
  await idbReq(tx.objectStore(BOOKS_STORE).clear())
}

export function triggerFileDownload(name: string, content: Uint8Array | Blob | string, mime = 'application/octet-stream'): void {
  const blob =
    content instanceof Blob
      ? content
      : typeof content === 'string'
        ? new Blob([content], { type: 'text/plain;charset=utf-8' })
        : new Blob([content as BlobPart], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function downloadToolBook(id: string): Promise<boolean> {
  const rec = await getToolBookRecord(id)
  if (!rec) return false
  const mime =
    rec.format === 'epub'
      ? 'application/epub+zip'
      : rec.format === 'pdf'
        ? 'application/pdf'
        : 'application/octet-stream'
  triggerFileDownload(rec.fileName, new Uint8Array(rec.bytes), mime)
  return true
}

// ---- Plugin Data (`api.data`) in IndexedDB (supports PdfToEpub's up to 4.7 MB saved OCR state)

export async function loadPluginData(pluginId: string): Promise<unknown> {
  const db = await openDb()
  const tx = db.transaction(DATA_STORE, 'readonly')
  const row = (await idbReq(tx.objectStore(DATA_STORE).get(pluginId))) as { pluginId: string; value: unknown } | undefined
  return row ? row.value : null
}

export async function savePluginData(pluginId: string, value: unknown): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(DATA_STORE, 'readwrite')
  await idbReq(tx.objectStore(DATA_STORE).put({ pluginId, value: value ?? null }))
}

// ---- Plugin Binary Cache (`api.cache`) in IndexedDB (for BookTranslator's offline Mozilla models)

interface CacheRow {
  key: string
  pluginId: string
  cacheKey: string
  size: number
  bytes: ArrayBuffer
}

const fullCacheKey = (pluginId: string, key: string) => `${pluginId}::${key}`

export async function cacheList(pluginId: string): Promise<{ key: string; size: number }[]> {
  const db = await openDb()
  const tx = db.transaction(CACHE_STORE, 'readonly')
  const rows = (await idbReq(tx.objectStore(CACHE_STORE).getAll())) as CacheRow[]
  return rows
    .filter((r) => r.pluginId === pluginId)
    .map((r) => ({ key: r.cacheKey, size: r.size }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

export async function cacheGet(pluginId: string, key: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const db = await openDb()
  const tx = db.transaction(CACHE_STORE, 'readonly')
  const row = (await idbReq(tx.objectStore(CACHE_STORE).get(fullCacheKey(pluginId, key)))) as CacheRow | undefined
  return row ? new Uint8Array(row.bytes.slice(0)) : null
}

export async function cacheSet(pluginId: string, key: string, bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength > MAX_CACHE_FILE) throw new Error(`Cached file exceeds ${MAX_CACHE_FILE / 1024 / 1024} MB limit`)
  const copy = bytes.slice()
  const row: CacheRow = {
    key: fullCacheKey(pluginId, key),
    pluginId,
    cacheKey: key,
    size: copy.byteLength,
    bytes: copy.buffer,
  }
  const db = await openDb()
  const tx = db.transaction(CACHE_STORE, 'readwrite')
  await idbReq(tx.objectStore(CACHE_STORE).put(row))
}

export async function cacheRemove(pluginId: string, key: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(CACHE_STORE, 'readwrite')
  await idbReq(tx.objectStore(CACHE_STORE).delete(fullCacheKey(pluginId, key)))
}

export async function cacheFetch(
  pluginId: string,
  allowedHosts: Set<string>,
  key: string,
  rawUrl: string,
  options?: { sha256?: string },
): Promise<{ key: string; size: number }> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`)
  }
  if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname)) {
    throw new Error(`Host not permitted by plugin manifest: ${url.hostname}`)
  }
  const expected = options?.sha256 ? options.sha256.trim().toLowerCase() : null
  if (expected && !/^[0-9a-f]{64}$/.test(expected)) throw new Error('Invalid sha256 checksum')

  const res = await fetch(url.href, {
    method: 'GET',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(300_000),
  })
  if (!res.ok) throw new Error(`Download failed (${res.status})`)

  const chunks: Uint8Array[] = []
  let size = 0
  const reader = res.body?.getReader()
  if (reader) {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      size += next.value.byteLength
      if (size > MAX_CACHE_FILE) {
        await reader.cancel()
        throw new Error(`Download exceeded ${MAX_CACHE_FILE / 1024 / 1024} MB`)
      }
      chunks.push(next.value)
    }
  } else {
    const arr = new Uint8Array(await res.arrayBuffer())
    size = arr.byteLength
    chunks.push(arr)
  }

  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }

  if (expected) {
    const actual = await sha256Hex(bytes)
    if (actual !== expected) throw new Error('Downloaded model did not match expected SHA-256 checksum')
  }

  await cacheSet(pluginId, key, bytes)
  return { key, size }
}
