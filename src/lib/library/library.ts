import { t, locale } from '../i18n'
import { invoke, convertFileSrc } from '@tauri-apps/api/core'
import { makeBook } from '../../../vendor/foliate-js/view.js'
import { settings } from '../settings/settings.svelte'
import { isMobile, isWeb } from '../platform/platform'
import { decodeText, makeTextBook, textKind, type TextBook } from '../formats/textbook'

/** A catalogue entry, as the Rust library returns it. */
export interface Book {
  id: string
  title: string
  author: string
  format: string
  coverPath: string | null
  addedAt: number
  lastReadAt: number | null
  /** foliate CFI of the last reading position. */
  location: string | null
  /** 0..1 through the book. */
  progress: number
  page: number | null
  totalPages: number | null
  /** This device keeps the book in sync (false: it stays on this device only). */
  syncEnabled: boolean
  /** When the book was last confirmed to be in the sync store; null if not yet. */
  syncedAt: number | null
  /** The folder the book is in; null at the top level. */
  folderId: string | null
  tags: string[]
  /** Marked read (true) or unread (false) by the reader; null if never, when how far they got decides. */
  read: boolean | null
  /** Custom shelf position chosen by the reader; null if never placed. */
  sortOrder: number | null
  details: BookDetails
}

/** What a book says about itself besides title and author, as edited (BookDetailsDialog). Empty fields are unknown. */
export interface BookDetails {
  series: string
  /** The book's number in its series: "2", "2.5". */
  seriesIndex: string
  publisher: string
  /** A language tag: "ru", "en-GB". */
  language: string
  /** When it was published, as written: "1869", "2004-05-12". */
  published: string
  isbn: string
  description: string
  /** Subjects / genres read from the book file. */
  genres?: string[]
}

export const NO_DETAILS: BookDetails = { series: '', seriesIndex: '', publisher: '', language: '', published: '', isbn: '', description: '', genres: [] }

/** Save the reader's edit of a book's title, author and details (the latest edit wins across devices). */
export const setBookDetails = (id: string, title: string, author: string, details: BookDetails) =>
  invoke('set_book_details', { id, title, author, details })

/** Word, RTF, PowerPoint and spreadsheet files, which `office.ts` turns into books. */
const OFFICE_FORMATS = ['docx', 'rtf', 'pptx', 'xlsx', 'csv']

/** Comics: pictures in an archive (ZIP, RAR, 7z). */
export const COMIC_FORMATS = ['cbz', 'cbr', 'cb7']

/** Scanned books, which are shown as PDFs are. */
const DJVU_FORMATS = ['djvu', 'djv']
/** Books of fixed pages as they were printed: the settings for PDFs are for these, and their cover is a whole page. */
export const isPaged = (format: string) => format === 'pdf' || DJVU_FORMATS.includes(format)

export const SUPPORTED_EXTENSIONS = ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', ...COMIC_FORMATS, 'pdf', ...DJVU_FORMATS, 'txt', 'md', 'markdown', ...OFFICE_FORMATS]

export const listBooks = () => invoke<Book[]>('list_books')

/** `everywhere`: also remove it from your other devices and from sync; otherwise only from this one. */
export const removeBook = (id: string, everywhere: boolean) => invoke<void>('remove_book', { id, everywhere })

/** Mark a book read or unread (null: leave it to how far the reader got). */
export const setBookRead = (bookId: string, read: boolean | null) => invoke<void>('set_book_read', { bookId, read })

/** Save custom shelf positions for books (syncable). */
export const setBooksOrder = (entries: { id: string; sortOrder: number }[]) =>
  invoke<void>('set_books_order', { entries })

/** Keep a book in sync, or keep it on this device only. */
/** Sync a book, or stop; `deleteStored` then also deletes it from where it syncs, and other devices keep their copy. */
export const setBookSync = (id: string, enabled: boolean, deleteStored = false) => invoke<void>('set_book_sync', { id, enabled, deleteStored })

const APP_LINK = 'https://github.com/TimurCravtov/Readahead'

// Android's share sheet (MainActivity.kt); desktop has none.
const sharer = (window as unknown as { ReadaheadShare?: { file(path: string, text: string): boolean } }).ReadaheadShare
export const canShare = !!sharer

/** Send a book to another app (a messenger): its file, and a line saying where it was read. */
export async function shareBook(book: Book): Promise<void> {
  const path = await invoke<string>('share_copy', { id: book.id })
  // A shared message is plain text, so the link cannot sit behind the app's name: it goes on its own line.
  if (!sharer?.file(path, `${book.author ? t('share.textBy', { title: book.title, author: book.author }) : t('share.text', { title: book.title })}\n${APP_LINK}`)) throw new Error(t('share.refused'))
}

export async function readBookBytes(book: Book): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('read_library_book', { id: book.id })
}

/** Where the file is that a book is read from, on a computer; '' elsewhere, where the reader cannot get to it. */
export const bookPath = async (id: string) => (isMobile || isWeb ? '' : invoke<string>('book_path', { id }))

/**
 * What to hand to foliate's `view.open()`: the file itself for the formats foliate
 * reads, or a ready-made book object for text, Markdown and office files, which it does not.
 */
export async function readBookFile(book: Book): Promise<File | TextBook> {
  return fileFrom(book, await readBookBytes(book))
}

async function fileFrom(book: Book, bytes: ArrayBuffer): Promise<File | TextBook> {
  const kind = textKind(book.format)
  if (kind) return makeTextBook(decodeText(bytes), kind)
  // Loaded only when such a file is opened: the Word reader is large.
  if (OFFICE_FORMATS.includes(book.format)) return (await import('../formats/office')).makeOfficeBook(bytes, book.format)
  if (DJVU_FORMATS.includes(book.format)) return (await import('../formats/djvu')).makeDjvuBook(bytes)
  if (COMIC_FORMATS.includes(book.format)) {
    // By what the file is, not by its name: many a .cbr is a ZIP, which foliate reads by itself.
    const { isZip, makeArchiveComic } = await import('../formats/comic')
    return isZip(bytes) ? new File([bytes], `${book.id}.cbz`) : makeArchiveComic(bytes)
  }
  return new File([bytes], `${book.id}.${book.format}`)
}

const saving = new Set<Promise<void>>()

let onFinished: ((bookId: string) => void) | null = null
/** Registered by the rules engine so a book crossing into finished triggers automatic rules. */
export function setOnFinished(fn: ((bookId: string) => void) | null) {
  onFinished = fn
}

export function saveProgress(
  id: string,
  p: { location: string; progress: number; page: number | null; totalPages: number | null },
): Promise<void> {
  const save = invoke<void>('save_progress', { id, ...p })
  saving.add(save)
  save
    .then(() => {
      if (p.progress >= 0.995) onFinished?.(id)
    })
    .catch(() => {})
    .finally(() => saving.delete(save))
  return save
}

/** Once the places being saved are saved: a book's own window waits for them before it closes. */
export const progressSaved = () => Promise.allSettled([...saving])

/** URL the webview can load the cover from (Tauri asset protocol). */
export const coverUrl = (book: Book) =>
  book.coverPath ? convertFileSrc(book.coverPath) : null

/** The hue of the made-up cover of a book that has none: one of a few, and the same for a title every time. */
const COVER_HUES = [8, 30, 155, 215, 260]
export const titleHue = (title: string) =>
  // FNV-1a, and its high bits: they spread over a few choices better than a sum of the letters does.
  COVER_HUES[([...title].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 0x811c9dc5) >>> 16) % COVER_HUES.length]

/** A title as a made-up cover shows it: a file name with no spaces may wrap after its `_`, `.` and `-`. */
export const coverTitle = (title: string) => title.replace(/[_.-](?=\S)/g, '$&\u200b')

/**
 * Import a file: Rust copies it into the library, which is quick, or only notes where it is (`linkFiles`). The book is
 * in the library from then on; its real title, author and cover are read afterwards by `readMetadata`.
 */
export async function importBook(path: string): Promise<{ book: Book; isNew: boolean }> {
  if (!isContentUri(path) && !path.startsWith('file://')) return invoke<ImportResult>('import_book', { path, link: settings.linkFiles })
  // The link often does not hold the file's name (…/document/1234); Android knows it (MainActivity.kt).
  const files = (window as unknown as { ReadaheadFiles?: { name(uri: string): string } }).ReadaheadFiles
  let name: string | null = null
  try {
    name = files?.name(path) || null
  } catch (e) {
    console.warn('Could not get the file name', e)
  }
  return invoke<ImportResult>('import_book_uri', { uri: path, name })
}

/** Add a book that is not a file yet, such as one a plugin has made. `name` ends in its format: "Dune.epub". */
export const importBytes = (name: string, bytes: Uint8Array) =>
  invoke<ImportResult>('import_book_bytes', bytes, { headers: { 'x-book-name': encodeURIComponent(name) } })

/**
 * A title from a book's own metadata, or '' when it is one that tools fill in by themselves ("Untitled", "Document1",
 * "Microsoft Word - notes.docx"), which says less than the file name.
 */
export function usableTitle(title: string): string {
  const t = title
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^Microsoft (Word|PowerPoint|Excel) - /i, '')
    .replace(/\.(docx?|pptx?|xlsx?|odt|rtf|txt|tex|dvi|ps|pdf|indd|pages|key|html?|md)$/i, '')
    .trim()
  if (/^untitled\b/i.test(t) || /^(new )?(document|doc|presentation|title|no title|unknown|none|null|anonymous)[\s\d_-]*$/i.test(t)) return ''
  return /[\p{L}\p{N}]/u.test(t) && !/^\d+$/.test(t) ? t : ''
}

/** Reading a book's metadata is given this long; a format that stalls (pdf.js in some webviews) must not hold anything up. */
const METADATA_TIMEOUT_MS = 20_000

/**
 * Read a new book's real title, author and cover with foliate (which understands every format) and save them.
 * Failing is fine: the book stays in the library under its file name.
 */
let metadataQueue: Promise<void> = Promise.resolve()

/** Books whose cover has been seen to since the app started: one that fails is not tried again until the next start. */
const coverTried = new Set<string>()

/** One book at a time: a pile of imports must not parse a pile of books at once. */
function queued(work: () => Promise<unknown>): Promise<void> {
  const timeout = () =>
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(t('details.tooLong'))), METADATA_TIMEOUT_MS),
    )
  const run = metadataQueue.then(async () => {
    try {
      await Promise.race([work(), timeout()])
    } catch (e) {
      console.warn('Could not read the book', e)
    }
  })
  metadataQueue = run
  return run
}

// Reading hundreds of books takes minutes, and the app may be closed before it is through: the books still waiting are
// kept, for the next start. Until then they go by their file names.
// One is off the list when its turn comes: a book that brings the app down must not do so at every start.
const WAITING = 'rh.unreadMetadata'
const waiting = new Set<string>()
const leftOver = localStorage.getItem(WAITING)
function keepWaiting() {
  try {
    localStorage.setItem(WAITING, JSON.stringify([...waiting]))
  } catch (e) {
    console.warn(e)
  }
}

let resumed = false
/** Once per start: read the books that the last run did not get to. */
export function resumeMetadata(books: Book[], onRead: () => void) {
  if (resumed) return
  resumed = true
  let ids: unknown = []
  try {
    ids = JSON.parse(leftOver ?? '[]')
  } catch {
    // Written badly: there is nothing to go on.
  }
  if (!Array.isArray(ids)) return
  const left = new Set(ids)
  for (const book of books) if (left.has(book.id) && !waiting.has(book.id)) readMetadata(book).then(onRead, console.error)
}

let onMetadataSaved: ((bookId: string) => void) | null = null
/** Registered by the rules engine so newly added books are organized once their metadata is read. */
export function setOnMetadataSaved(fn: ((bookId: string) => void) | null) {
  onMetadataSaved = fn
}

export function readMetadata(book: Book): Promise<void> {
  coverTried.add(book.id)
  waiting.add(book.id)
  keepWaiting()
  return queued(async () => {
    waiting.delete(book.id)
    keepWaiting()
    try {
      const parsed = await parseBook(book)
      try {
        const extracted = extractDetails(parsed, book.title)
        await invoke('set_book_meta', { id: book.id, title: extracted.title, author: extracted.author, details: extracted.details })
        await saveCover(book, parsed)
      } finally {
        parsed.destroy?.()
      }
    } finally {
      // Run format/folder/tag rules even if metadata parsing failed for a book.
      onMetadataSaved?.(book.id)
    }
  })
}

/**
 * Make the covers that are missing (a PDF's is its first page). Importing does that already; this is for books it missed:
 * added before it did, too slow to read then, or added on Android while covers could not be saved there. Text,
 * Markdown and office files have none. `onCover` is called after each one.
 */
export function fillMissingCovers(books: Book[], onCover: () => void) {
  for (const book of books) {
    if (textKind(book.format) || OFFICE_FORMATS.includes(book.format) || book.coverPath || coverTried.has(book.id)) continue
    coverTried.add(book.id)
    queued(async () => {
      const parsed = await parseBook(book)
      try {
        if (await saveCover(book, parsed)) onCover()
      } finally {
        parsed.destroy?.()
      }
    })
  }
}

/** The book's file, read. Call its `destroy`, if it has one, when done with it. */
export async function parseBook(book: Book): Promise<ParsedBook> {
  const file = await readBookFile(book)
  return (file instanceof File ? await makeBook(file) : file) as unknown as ParsedBook
}

async function saveCover(book: Book, parsed: ParsedBook, renews = false): Promise<boolean> {
  const cover = await parsed.getCover?.()
  if (!cover?.size) return false
  await invoke<string>('save_cover', await cover.arrayBuffer(), {
    headers: { 'x-book-id': book.id, 'content-type': cover.type || 'image/jpeg', ...(renews && { 'x-cover-renew': '1' }) },
  })
  return true
}

/** The cover again, after the book's file changed. One that the reader picked stays. */
export const refreshCover = (book: Book) =>
  queued(async () => {
    const parsed = await parseBook(book)
    try {
      await saveCover(book, parsed, true)
    } finally {
      parsed.destroy?.()
    }
  })

function extractDetails(parsed: ParsedBook, fallbackTitle: string): { title: string; author: string; details: BookDetails } {
  const m = parsed.metadata ?? {}
  const list = (x: unknown) => (x == null ? [] : Array.isArray(x) ? x : [x]) as Contributor[]
  const names = (x: unknown) => list(x).map(formatContributor).filter(Boolean)
  const series = list(m.belongsTo?.series)[0] as { name?: LanguageMap; position?: string | number } | undefined
  const identifiers = list(m.identifier).map((x) => String(typeof x === 'string' ? x : ((x as { value?: string }).value ?? '')))
  const isbn = identifiers.map((x) => x.replace(/^urn:isbn:/i, '')).find((x) => /^[\d-]{10,17}[\dXx]?$/.test(x.trim())) ?? ''
  const published = String(m.published ?? '').trim()
  const genres = [...new Set(names(m.subject).map((g) => g.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 20)
  return {
    title: usableTitle(formatLanguageMap(m.title)) || fallbackTitle,
    author: formatContributor(m.author),
    details: {
      series: series ? formatContributor(series as Contributor) : '',
      seriesIndex: series?.position != null ? String(series.position) : '',
      publisher: names(m.publisher).join(', '),
      language: names(m.language)[0] ?? '',
      // A whole date when it says one; a year alone when it says 1 January, as many files do for a year.
      published: /^\d{4}-01-01/.test(published) ? published.slice(0, 4) : published.slice(0, 10),
      isbn: isbn.trim(),
      description: plainText(formatLanguageMap(m.description)),
      genres,
    },
  }
}

/** The title, author and details as the book's file gives them: what the edit form starts from, or goes back to. */
export async function detailsFromFile(book: Book): Promise<{ title: string; author: string; details: BookDetails }> {
  const parsed = await parseBook(book)
  try {
    return extractDetails(parsed, book.title)
  } finally {
    parsed.destroy?.()
  }
}

/** Make `picture` the book's cover; returns where it is kept. */
export async function changeCover(book: Book, picture: Blob): Promise<string> {
  return invoke<string>('save_cover', await picture.arrayBuffer(), {
    headers: { 'x-book-id': book.id, 'content-type': picture.type || 'image/jpeg', 'x-cover-edit': '1' },
  })
}

/** The picture the book's file has for a cover, if any. */
export async function coverInFile(book: Book): Promise<Blob | null> {
  const parsed = await parseBook(book)
  try {
    const cover = await parsed.getCover?.()
    return cover?.size ? cover : null
  } finally {
    parsed.destroy?.()
  }
}

export const removeCover = (id: string) => invoke<void>('remove_cover', { id })

/** The name of a language tag in the app's language ("русский" for "ru"); the tag itself if it is not one. */
export function languageLabel(code: string): string {
  return code ? languageName(code) : ''
}

/** What a book's file says about itself, for the book's page; '' for what it does not say. */
export interface FileDetails {
  /** Plain text. */
  description: string
  subjects: string[]
  series: string
  publisher: string
  published: string
  language: string
  translator: string
  contributor: string
  identifier: string
  rights: string
  /** The file's size in bytes. */
  size: number
  /** For books of fixed pages (PDF, comics, slides); 0 otherwise. */
  pages: number
}

export async function readDetails(book: Book): Promise<FileDetails> {
  const bytes = await readBookBytes(book)
  const size = bytes.byteLength
  const file = await fileFrom(book, bytes)
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(t('details.tooLong'))), METADATA_TIMEOUT_MS))
  const parsed = (await Promise.race([file instanceof File ? makeBook(file) : Promise.resolve(file), timeout])) as unknown as ParsedBook
  try {
    const m = parsed.metadata ?? {}
    const list = (x: unknown) => (x == null ? [] : Array.isArray(x) ? x : [x]) as Contributor[]
    const names = (x: unknown) => list(x).map(formatContributor).filter(Boolean)
    const series = list(m.belongsTo?.series)[0] as { name?: LanguageMap; position?: string | number } | undefined
    const seriesName = series ? formatContributor(series as Contributor) : ''
    return {
      description: plainText(formatLanguageMap(m.description)),
      subjects: [...new Set(names(m.subject))],
      series: seriesName && series?.position && !Number.isNaN(Number(series.position)) ? t('details.seriesBook', { series: seriesName, n: series.position }) : seriesName,
      publisher: names(m.publisher).join(', '),
      published: dateText(m.published),
      language: names(m.language).map(languageName).join(', '),
      translator: names(m.translator).join(', '),
      contributor: names(m.contributor).join(', '),
      identifier: String(m.identifier ?? '').replace(/^urn:(isbn|uuid):/i, (_, kind) => `${kind.toUpperCase()} `),
      rights: plainText(formatLanguageMap(m.rights as LanguageMap)),
      size,
      pages: parsed.rendition?.layout === 'pre-paginated' ? (parsed.sections?.length ?? 0) : 0,
    }
  } finally {
    parsed.destroy?.()
  }
}

interface TocItem { label?: string; href?: string; subitems?: TocItem[] | null }

/**
 * The chapter each section of a book is in, by the book's contents: a section the contents do not point to is in the
 * chapter before it. '' where it is not known (before the first chapter, or a book without contents).
 */
export async function readChapters(book: Book): Promise<string[]> {
  const bytes = await readBookBytes(book)
  const file = await fileFrom(book, bytes)
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(t('details.tooLong'))), METADATA_TIMEOUT_MS))
  const parsed = (await Promise.race([file instanceof File ? makeBook(file) : Promise.resolve(file), timeout])) as unknown as ParsedBook
  try {
    const starts: { index: number; label: string }[] = []
    // A chapter is named with the parts it is in ("Part One · IV"): many books number chapters afresh in each part.
    const walk = async (items: TocItem[] | null | undefined, within: string[]) => {
      for (const item of items ?? []) {
        const label = item.label?.trim().replace(/\s+/g, ' ')
        if (label && item.href) {
          const at = await Promise.resolve(parsed.resolveHref?.(item.href)).catch(() => undefined)
          if (typeof at?.index === 'number') starts.push({ index: at.index, label: [...within, label].join(' · ') })
        }
        await walk(item.subitems, label ? [...within, label] : within)
      }
    }
    await walk(parsed.toc, [])
    // In reading order; of entries on one section, the deepest (listed last) names it.
    starts.sort((a, b) => a.index - b.index)
    const chapters: string[] = Array.from({ length: parsed.sections?.length ?? 0 }, () => '')
    let label = ''
    let next = 0
    for (let i = 0; i < chapters.length; i++) {
      while (next < starts.length && starts[next]!.index <= i) label = starts[next++]!.label
      chapters[i] = label
    }
    return chapters
  } finally {
    parsed.destroy?.()
  }
}

/** Descriptions often hold HTML: its words, with its paragraphs kept. */
export function plainText(html: string): string {
  const spaced = html.replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, '\n')
  const text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? ''
  return text.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*(\n\s*)*/g, '\n').trim()
}

function dateText(value: unknown): string {
  const text = String(value ?? '').trim()
  const full = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
  if (!full) return text
  // Only a year is meant when it says 1 January, as many files do.
  if (full[2] === '01' && full[3] === '01') return full[1]!
  return new Date(`${full[0]}T12:00:00`).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
}

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

type ImportResult = { book: Book; isNew: boolean }

/** On Android the file picker returns content:// links, which only the system can open. */
export const isContentUri = (path: string) => path.startsWith('content://')

/** Read a file through the system and hand its bytes to Rust (which works out the format). */
type LanguageMap = string | Record<string, string> | undefined

/** The parts of a foliate book object we read on import. */
interface ParsedBook {
  metadata?: {
    title?: LanguageMap
    author?: Contributor | Contributor[]
    description?: LanguageMap
    subject?: unknown
    belongsTo?: { series?: unknown }
    publisher?: unknown
    published?: unknown
    language?: unknown
    translator?: unknown
    contributor?: unknown
    identifier?: unknown
    rights?: unknown
  }
  rendition?: { layout?: string }
  sections: { cfi?: string; size?: number; linear?: string; createDocument?: () => Promise<Document> | Document }[]
  toc?: TocItem[] | null
  resolveHref?: (href: string) => { index: number } | Promise<{ index: number }>
  getCover?: () => Promise<Blob | null>
  destroy?: () => void
}

function formatLanguageMap(x: LanguageMap): string {
  if (!x) return ''
  if (typeof x === 'string') return x
  return Object.values(x)[0] ?? ''
}

type Contributor = string | { name?: LanguageMap }

function formatContributor(c: Contributor | Contributor[] | undefined): string {
  const one = (x: Contributor) => (typeof x === 'string' ? x : formatLanguageMap(x?.name))
  if (!c) return ''
  return Array.isArray(c) ? c.map(one).filter(Boolean).join(', ') : one(c)
}
