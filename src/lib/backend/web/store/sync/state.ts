// What gets synced, and how two copies of it are merged (src-tauri/src/sync/state.rs, rule for rule).
//
// Everything a device knows about the reader's own data goes into one JSON document: per book (keyed by the same content
// hash on every device) the reading position, the highlights, the bookmarks, the characters and tombstones for the ones
// that were deleted, its folder and tags, and when the book was last added and removed; next to the books are the folders
// themselves. The book files travel separately; this document says which should exist.
//
// Merging is a pure function of two documents, so it works the same whichever provider carries them. The desktop app and
// this write and read the same document, so what is written here must stay readable there.

/** Deleted items are remembered this long (so a device that was off for a month still learns about it), then forgotten. */
export const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000

export interface CatalogState {
  name: string
  removed: boolean
  updatedAt: number
}

export interface FolderState {
  name: string
  parentId: string | null
  deleted: boolean
  updatedAt: number
  sortOrder: number | null
  sortAt: number
}

export interface TagState {
  name: string
  removed: boolean
  updatedAt: number
}

export interface ProgressState {
  location: string
  progress: number
  page: number | null
  totalPages: number | null
  lastReadAt: number
}

export interface HighlightState {
  cfi: string
  section: number
  color: string
  style: string
  text: string
  progress: number | null
  createdAt: number
  updatedAt: number
  /** The reader's own words on it: null if never written on, "" if taken off. */
  note: string | null
}

export interface BookmarkState {
  cfi: string
  name: string
  section: number
  label: string
  excerpt: string
  progress: number
  createdAt: number
  updatedAt: number
}

export interface CharacterState {
  id: string
  name: string
  aliases: string
  about: string
  quotes: string
  cfi: string | null
  progress: number | null
  createdAt: number
  updatedAt: number
}

export interface Tombstone {
  /** "highlight", "bookmark" or "character" (whose id is in `cfi`). */
  kind: string
  cfi: string
  deletedAt: number
}

export interface BookState {
  title: string
  author: string
  format: string
  /** Latest time any device added the book. */
  addedAt: number
  /** Latest time any device removed it. Adding it again later brings it back. */
  removedAt: number | null
  /** When a device took it out of sync and out of the store; 0 if none did, or it was added again since. */
  leftAt: number
  progress: ProgressState | null
  highlights: HighlightState[]
  bookmarks: BookmarkState[]
  characters: CharacterState[]
  tombstones: Tombstone[]
  folderId: string | null
  folderAt: number
  /** Sorted by lower-cased name, removed ones included. */
  tags: TagState[]
  /** Marked read or unread by the reader; null if never, when progress decides. */
  read: boolean | null
  readAt: number
  /** Series, publisher, description… as edited (the details as JSON); null if never. */
  details: string | null
  metaAt: number
  /** When the book's file was last edited in the app (on any device); 0 if never. Stored as `book-<id>.<fileAt>.<format>`. */
  fileAt: number
  /** The cover the reader chose, by its file name ("" when they took it away); null if never chosen. */
  cover: string | null
  coverAt: number
  /** Custom shelf position chosen by the reader; null if never placed. */
  sortOrder: number | null
  sortAt: number
}

export interface RulesState {
  rules: string
  updatedAt: number
}

export interface SyncState {
  version: number
  books: Record<string, BookState>
  folders: Record<string, FolderState>
  catalogs: Record<string, CatalogState>
  rules?: RulesState | null
}

export const emptyBook = (): BookState => ({
  title: '', author: '', format: '', addedAt: 0, removedAt: null, leftAt: 0, progress: null, highlights: [], bookmarks: [], characters: [],
  tombstones: [], folderId: null, folderAt: 0, tags: [], read: null, readAt: 0, details: null, metaAt: 0, fileAt: 0, cover: null, coverAt: 0,
  sortOrder: null, sortAt: 0,
})

export const emptyState = (): SyncState => ({ version: 1, books: {}, folders: {}, catalogs: {}, rules: null })

/** Removed more recently than it was added, so it should not be on any device. */
export const isRemoved = (b: BookState) => b.removedAt !== null && b.removedAt >= b.addedAt

/** Taken out of sync more recently than it was added: no device syncs it, and those that have it keep it. */
export const hasLeft = (b: BookState) => b.leftAt > 0 && b.leftAt >= b.addedAt && !isRemoved(b)

/** Nothing of it should be stored, for either reason. */
export const isGone = (b: BookState) => isRemoved(b) || hasLeft(b)

// ----- reading and writing the document ---------------------------------------

type Json = Record<string, any>

const orNull = <T>(v: T | null | undefined): T | null => v ?? null

/** A document as written by any version of the app: what it leaves out takes its default. */
export function parseState(json: string): SyncState {
  const raw: Json = JSON.parse(json)
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not a sync document')
  const state = emptyState()
  for (const [id, b] of Object.entries<Json>(raw.books ?? {})) {
    state.books[id] = {
      title: b.title ?? '', author: b.author ?? '', format: b.format ?? '', addedAt: b.addedAt ?? 0, removedAt: orNull(b.removedAt), leftAt: b.leftAt ?? 0,
      progress: b.progress ? { location: b.progress.location, progress: b.progress.progress, page: orNull(b.progress.page), totalPages: orNull(b.progress.totalPages), lastReadAt: b.progress.lastReadAt } : null,
      highlights: (b.highlights ?? []).map((h: Json): HighlightState => ({ ...h, progress: orNull(h.progress), note: orNull(h.note) }) as HighlightState),
      bookmarks: b.bookmarks ?? [],
      characters: (b.characters ?? []).map((c: Json): CharacterState => ({ ...c, quotes: c.quotes ?? '', cfi: orNull(c.cfi), progress: orNull(c.progress) }) as CharacterState),
      tombstones: b.tombstones ?? [], folderId: orNull(b.folderId), folderAt: b.folderAt ?? 0, tags: b.tags ?? [],
      read: orNull(b.read), readAt: b.readAt ?? 0, details: orNull(b.details), metaAt: b.metaAt ?? 0, fileAt: b.fileAt ?? 0,
      cover: orNull(b.cover), coverAt: b.coverAt ?? 0, sortOrder: orNull(b.sortOrder), sortAt: b.sortAt ?? 0,
    }
  }
  for (const [id, f] of Object.entries<Json>(raw.folders ?? {})) {
    state.folders[id] = {
      name: f.name, parentId: orNull(f.parentId), deleted: !!f.deleted, updatedAt: f.updatedAt,
      sortOrder: orNull(f.sortOrder), sortAt: f.sortAt ?? 0,
    }
  }
  for (const [url, c] of Object.entries<Json>(raw.catalogs ?? {})) state.catalogs[url] = { name: c.name, removed: !!c.removed, updatedAt: c.updatedAt }
  if (raw.rules && typeof raw.rules.rules === 'string') state.rules = { rules: raw.rules.rules, updatedAt: raw.rules.updatedAt ?? 0 }
  return state
}

function compare<T extends string | number | boolean>(a: T, b: T): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** One book as the document holds it: what is at its default is left out, as the desktop app leaves it. */
function bookJson(b: BookState): Json {
  const out: Json = {
    title: b.title, author: b.author, format: b.format, addedAt: b.addedAt, removedAt: b.removedAt, progress: b.progress,
    highlights: b.highlights.map((h) => (h.note === null ? { ...h, note: undefined } : h)),
    bookmarks: b.bookmarks, characters: b.characters, tombstones: b.tombstones, folderId: b.folderId, folderAt: b.folderAt, tags: b.tags,
  }
  if (b.leftAt) out.leftAt = b.leftAt
  if (b.read !== null) out.read = b.read
  if (b.readAt) out.readAt = b.readAt
  if (b.details !== null) out.details = b.details
  if (b.metaAt) out.metaAt = b.metaAt
  if (b.fileAt) out.fileAt = b.fileAt
  if (b.cover !== null) out.cover = b.cover
  if (b.coverAt) out.coverAt = b.coverAt
  if (b.sortOrder !== null) out.sortOrder = b.sortOrder
  if (b.sortAt) out.sortAt = b.sortAt
  return out
}

function folderJson(f: FolderState): Json {
  const out: Json = { name: f.name, parentId: f.parentId, deleted: f.deleted, updatedAt: f.updatedAt }
  if (f.sortOrder !== null) out.sortOrder = f.sortOrder
  if (f.sortAt) out.sortAt = f.sortAt
  return out
}

/** The same data with every object's keys in order, so the text of two equal documents is equal whoever wrote them. */
export function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon)
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort(compare)
        .filter((k) => (v as Json)[k] !== undefined)
        .map((k) => [k, canon((v as Json)[k])]),
    )
  }
  return v
}

/** The document, to be written. */
export const serialize = (s: SyncState): string => {
  const doc: Json = {
    version: s.version,
    books: Object.fromEntries(Object.entries(s.books).map(([id, b]) => [id, bookJson(b)])),
    folders: Object.fromEntries(Object.entries(s.folders).map(([id, f]) => [id, folderJson(f)])),
    catalogs: s.catalogs,
  }
  if (s.rules) doc.rules = s.rules
  return JSON.stringify(canon(doc))
}

/** Whether two documents say the same. */
export const same = (a: SyncState, b: SyncState) => serialize(a) === serialize(b)

export const sameBook = (a: BookState, b: BookState) => JSON.stringify(canon(bookJson(a))) === JSON.stringify(canon(bookJson(b)))

// ----- merging ---------------------------------------------------------------

interface Item {
  createdAt: number
  updatedAt: number
}

/** The newer of created and updated: rows from before updates were tracked have only created. */
const stamp = (i: Item) => Math.max(i.updatedAt, i.createdAt)

/** The newest copy of each address; on a tie, `a`'s. Copies, in the order of their addresses. */
function newest<T extends Item>(a: T[], b: T[], key: (t: T) => string): T[] {
  const out = new Map<string, T>()
  for (const item of [...a, ...b]) {
    const have = out.get(key(item))
    if (!have || stamp(have) < stamp(item)) out.set(key(item), { ...item })
  }
  return [...out].sort(([x], [y]) => compare(x, y)).map(([, v]) => v)
}

const prefer = (a: string, b: string) => (a === '' ? b : a)

/** Ranks: the first difference decides; nothing is less than something. */
function rank(a: (string | number | boolean | null)[], b: (string | number | boolean | null)[]): number {
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [a[i]!, b[i]!]
    if (x === y) continue
    if (x === null) return -1
    if (y === null) return 1
    return compare(x, y)
  }
  return 0
}

/** Per tag (capitals aside), the latest change wins. */
function mergeTags(a: TagState[], b: TagState[], now: number): TagState[] {
  const out = new Map<string, TagState>()
  const r = (t: TagState) => [t.updatedAt, t.removed, t.name]
  for (const tag of [...a, ...b]) {
    const key = tag.name.toLowerCase()
    const have = out.get(key)
    if (!have) out.set(key, tag)
    else if (rank(r(tag), r(have)) > 0) out.set(key, tag)
  }
  return [...out].sort(([x], [y]) => compare(x, y)).map(([, t]) => t).filter((t) => !t.removed || now - t.updatedAt < TOMBSTONE_TTL_MS).map((t) => ({ ...t }))
}

export function mergeRecords<T extends { updatedAt: number }>(a: Record<string, T>, b: Record<string, T>, ranked: (t: T) => (string | number | boolean | null)[], gone: (t: T) => boolean, now: number): Record<string, T> {
  // Without a prototype: a key may be any word, "constructor" too.
  const out: Record<string, T> = Object.assign(Object.create(null), a)
  for (const [id, item] of Object.entries(b)) {
    const have = out[id]
    if (!have || rank(ranked(item), ranked(have)) > 0) out[id] = item
  }
  for (const id of Object.keys(out)) if (gone(out[id]!) && now - out[id]!.updatedAt >= TOMBSTONE_TTL_MS) delete out[id]
  return out
}

export function mergeBook(a: BookState, b: BookState, now: number): BookState {
  const addedAt = Math.max(a.addedAt, b.addedAt)
  const removedAt = a.removedAt === null ? b.removedAt : b.removedAt === null ? a.removedAt : Math.max(a.removedAt, b.removedAt)
  // Forgotten once the book is added again.
  const left = Math.max(a.leftAt, b.leftAt)
  const leftAt = left >= addedAt ? left : 0
  // Its title, notes and the rest leave the document too. Each device has its own.
  const gone = { ...emptyBook(), addedAt, removedAt, leftAt }
  if (hasLeft(gone)) return gone

  // The most recently read position wins.
  const progress = a.progress && b.progress ? (b.progress.lastReadAt > a.progress.lastReadAt ? b.progress : a.progress) : (a.progress ?? b.progress)

  // A deletion is remembered by its newest time.
  const tombs = new Map<string, { kind: string; cfi: string; at: number }>()
  for (const t of [...a.tombstones, ...b.tombstones]) {
    const key = `${t.kind}\u0000${t.cfi}`
    const have = tombs.get(key)
    tombs.set(key, { kind: t.kind, cfi: t.cfi, at: Math.max(have?.at ?? t.deletedAt, t.deletedAt) })
  }
  const deleted = (kind: string, cfi: string, at: number) => (tombs.get(`${kind}\u0000${cfi}`)?.at ?? -Infinity) >= at

  // Versions of the app from before written notes save highlights without them: give such a copy back the note of the
  // same highlight. (A note taken off is "", not missing.)
  const marked = newest(a.highlights, b.highlights, (h) => h.cfi)
  const noted = [...a.highlights, ...b.highlights].filter((h) => h.note !== null).sort((x, y) => stamp(y) - stamp(x))
  for (const h of marked.filter((h) => h.note === null)) {
    h.note = noted.find((n) => n.cfi === h.cfi && n.createdAt === h.createdAt)?.note ?? null
  }
  const highlights = marked.filter((h) => !deleted('highlight', h.cfi, stamp(h)))
  const bookmarks = newest(a.bookmarks, b.bookmarks, (m) => m.cfi).filter((m) => !deleted('bookmark', m.cfi, stamp(m)))
  const characters = newest(a.characters, b.characters, (c) => c.id).filter((c) => !deleted('character', c.id, stamp(c)))

  // A tombstone stays while it is recent and nothing newer has taken the item's place.
  const tombstones = [...tombs.values()]
    .sort((x, y) => compare(x.kind, y.kind) || compare(x.cfi, y.cfi))
    .filter(({ kind, cfi, at }) => {
      const revived =
        kind === 'highlight' ? highlights.some((h) => h.cfi === cfi && stamp(h) > at)
        : kind === 'character' ? characters.some((c) => c.id === cfi && stamp(c) > at)
        : bookmarks.some((m) => m.cfi === cfi && stamp(m) > at)
      return now - at < TOMBSTONE_TTL_MS && !revived
    })
    .map(({ kind, cfi, at }) => ({ kind, cfi, deletedAt: at }))

  // The latest move wins, and the latest mark, and the latest custom order.
  const moved = rank([b.folderAt, b.folderId], [a.folderAt, a.folderId]) >= 0 ? b : a
  const marks = rank([b.readAt, b.read === null ? null : Number(b.read)], [a.readAt, a.read === null ? null : Number(a.read)]) >= 0 ? b : a
  const ordered = rank([b.sortAt, b.sortOrder], [a.sortAt, a.sortOrder]) >= 0 ? b : a

  // The latest edit of title, author and details wins, all three together; unedited, any title is better than none.
  const edited = b.metaAt > a.metaAt ? b : a
  const [title, author] = edited.metaAt > 0 ? [edited.title, edited.author] : [prefer(a.title, b.title), prefer(a.author, b.author)]

  return {
    title, author, details: edited.details, metaAt: edited.metaAt,
    fileAt: Math.max(a.fileAt, b.fileAt),
    cover: b.coverAt > a.coverAt ? b.cover : a.cover,
    coverAt: Math.max(a.coverAt, b.coverAt),
    format: prefer(a.format, b.format),
    addedAt, removedAt, leftAt,
    progress: progress && { ...progress },
    highlights, bookmarks, characters, tombstones,
    folderId: moved.folderId, folderAt: moved.folderAt,
    tags: mergeTags(a.tags, b.tags, now),
    read: marks.read, readAt: marks.readAt,
    sortOrder: ordered.sortOrder, sortAt: ordered.sortAt,
  }
}

function mergeFolders(a: Record<string, FolderState>, b: Record<string, FolderState>, now: number): Record<string, FolderState> {
  const out: Record<string, FolderState> = Object.create(null)
  const metaRank = (f: FolderState) => [f.updatedAt, f.deleted, f.name, f.parentId]
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[id]
    const y = b[id]
    const merged = x && y
      ? (() => {
          const meta = rank(metaRank(y), metaRank(x)) > 0 ? y : x
          const ord = rank([y.sortAt, y.sortOrder], [x.sortAt, x.sortOrder]) > 0 ? y : x
          return { name: meta.name, parentId: meta.parentId, deleted: meta.deleted, updatedAt: meta.updatedAt, sortOrder: ord.sortOrder, sortAt: ord.sortAt }
        })()
      : { ...(x ?? y)! }
    if (!merged.deleted || now - merged.updatedAt < TOMBSTONE_TTL_MS) out[id] = merged
  }
  return out
}

/** Merge two documents. Books known to only one side are kept as they are, so a device never drops what another has synced. */
export function merge(a: SyncState, b: SyncState, now: number): SyncState {
  const empty = emptyBook()
  const books: Record<string, BookState> = {}
  for (const id of [...Object.keys(a.books), ...Object.keys(b.books)]) {
    books[id] ??= mergeBook(a.books[id] ?? empty, b.books[id] ?? empty, now)
  }
  const rules = a.rules && b.rules
    ? (rank([b.rules.updatedAt, b.rules.rules], [a.rules.updatedAt, a.rules.rules]) > 0 ? { ...b.rules } : { ...a.rules })
    : (a.rules ? { ...a.rules } : b.rules ? { ...b.rules } : null)
  return {
    version: 1,
    books,
    folders: mergeFolders(a.folders, b.folders, now),
    catalogs: mergeRecords(a.catalogs, b.catalogs, (c) => [c.updatedAt, c.removed, c.name], (c) => c.removed, now),
    rules,
  }
}
