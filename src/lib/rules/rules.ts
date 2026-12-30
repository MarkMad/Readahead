// Automatic library organization rules: pure matching, folder template resolution, and dry-run planning.
// Tested directly by `scripts/rules.test.mjs` with no Svelte or Tauri dependencies.

import { folderPath, MAX_DEPTH, MAX_FOLDER_NAME, type Folder } from '../library/folderTree'

export type RuleField =
  | 'title'
  | 'author'
  | 'series'
  | 'publisher'
  | 'language'
  | 'year'
  | 'format'
  | 'genre'
  | 'tag'
  | 'folder'
  | 'status'

export type RuleOp =
  | 'contains'
  | 'notContains'
  | 'equals'
  | 'notEquals'
  | 'startsWith'
  | 'isEmpty'
  | 'isNotEmpty'
  | 'before'
  | 'after'
  | 'in'

export interface Condition {
  field: RuleField
  op: RuleOp
  /** Comparison text (comma-separated for `in`). Ignored for `isEmpty` / `isNotEmpty`. */
  value: string
}

export interface RuleActions {
  /** Destination folder path (e.g. `Fantasy / Discworld` or `{author}/{series}`); null leaves the book where it is. */
  folder: string | null
  addTags: string[]
  removeTags: string[]
  /** Pin (`true`), unpin (`false`), or leave unchanged (`null`). */
  pin: boolean | null
  /** Mark read (`true`), unread (`false`), or leave unchanged (`null`). */
  read: boolean | null
  /** Turn sync on (`true`), off (`false`), or leave unchanged (`null`). */
  sync: boolean | null
}

export interface Rule {
  id: string
  name: string
  enabled: boolean
  match: 'all' | 'any'
  conditions: Condition[]
  actions: RuleActions
}

/** Minimal book shape needed for evaluating rules (satisfied by `Book`). */
export interface RuleBook {
  id: string
  title: string
  author: string
  format: string
  lastReadAt: number | null
  progress: number
  syncEnabled: boolean
  folderId: string | null
  tags: string[]
  read: boolean | null
  details: {
    series: string
    seriesIndex: string
    publisher: string
    language: string
    published: string
    isbn: string
    description: string
    genres?: string[]
  }
}

export type RunMode = 'auto-added' | 'auto-edited' | 'auto-finished' | 'manual'

export interface BookPlan<B extends RuleBook = RuleBook> {
  book: B
  matchedRules: string[]
  /** Folder path segments to move to, or null if the book stays in its current folder. */
  moveTo: string[] | null
  addTags: string[]
  removeTags: string[]
  pin: boolean | null
  read: boolean | null
  sync: boolean | null
}

export const RULE_FIELDS: readonly RuleField[] = [
  'title',
  'author',
  'series',
  'publisher',
  'language',
  'year',
  'format',
  'genre',
  'tag',
  'folder',
  'status',
]

export const OPS_FOR_FIELD: Record<RuleField, readonly RuleOp[]> = {
  title: ['contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'isEmpty', 'isNotEmpty'],
  author: ['contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'isEmpty', 'isNotEmpty'],
  series: ['contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'isEmpty', 'isNotEmpty'],
  publisher: ['contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'isEmpty', 'isNotEmpty'],
  language: ['equals', 'notEquals', 'in', 'isEmpty', 'isNotEmpty'],
  year: ['equals', 'notEquals', 'before', 'after', 'isEmpty', 'isNotEmpty'],
  format: ['equals', 'notEquals', 'in'],
  genre: ['contains', 'notContains', 'equals', 'in', 'isEmpty', 'isNotEmpty'],
  tag: ['contains', 'notContains', 'in', 'isEmpty', 'isNotEmpty'],
  folder: ['equals', 'notEquals', 'contains', 'isEmpty', 'isNotEmpty'],
  status: ['equals', 'notEquals', 'in'],
}

export const FOLDER_TOKENS = [
  '{author}',
  '{series}',
  '{publisher}',
  '{language}',
  '{year}',
  '{format}',
  '{genre}',
  '{title}',
] as const

const MAX_TAG_NAME = 30
const isFinished = (b: RuleBook) => b.read ?? b.progress >= 0.995
const isReading = (b: RuleBook) => !!b.lastReadAt && !isFinished(b)

export function bookStatus(b: RuleBook): 'new' | 'reading' | 'finished' {
  return isFinished(b) ? 'finished' : isReading(b) ? 'reading' : 'new'
}

export function extractYear(published: string): number | null {
  const m = /\b(\d{4})\b/.exec(published)
  return m ? Number(m[1]) : null
}

function splitList(raw: string): string[] {
  return raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function norm(s: string): string {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()
}

function languageAliases(code: string, uiLocale?: string): string[] {
  const trimmed = code.trim()
  if (!trimmed) return []
  const base = trimmed.split(/[-_]/)[0]!.toLowerCase()
  const out = new Set<string>([trimmed.toLowerCase(), base])
  for (const loc of ['en', ...(uiLocale ? [uiLocale] : [])]) {
    try {
      const name = new Intl.DisplayNames([loc], { type: 'language' }).of(trimmed)
      if (name) out.add(norm(name))
      const baseName = new Intl.DisplayNames([loc], { type: 'language' }).of(base)
      if (baseName) out.add(norm(baseName))
    } catch {
      /* unknown language tag */
    }
  }
  return [...out]
}

function languageDisplay(code: string, uiLocale?: string): string {
  const trimmed = code.trim()
  if (!trimmed) return ''
  try {
    return new Intl.DisplayNames([uiLocale || 'en'], { type: 'language' }).of(trimmed) ?? trimmed
  } catch {
    return trimmed
  }
}

function cleanSegment(raw: string): string {
  return [...raw.normalize('NFC').replace(/[\\:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim()]
    .slice(0, MAX_FOLDER_NAME)
    .join('')
    .trim()
}

function cleanTag(raw: string): string {
  return [...raw.normalize('NFC').replace(/\s+/g, ' ').trim()].slice(0, MAX_TAG_NAME).join('').trim()
}

/** Resolve a folder template (supporting nested `/` paths and `{author}`, `{series}`, etc.) into sanitized segments. */
export function resolveFolderPath(template: string | null | undefined, book: RuleBook, uiLocale?: string): string[] {
  if (!template || !template.trim()) return []
  const year = extractYear(book.details.published)
  const values: Record<string, string> = {
    title: book.title,
    author: book.author,
    series: book.details.series,
    publisher: book.details.publisher,
    language: languageDisplay(book.details.language, uiLocale),
    year: year !== null ? String(year) : '',
    format: book.format.toUpperCase(),
    genre: book.details.genres?.[0] ?? '',
  }
  const expanded = template.replace(/\{([a-z]+)\}/gi, (_, key: string) => values[key.toLowerCase()] ?? '')
  return expanded
    .split('/')
    .map(cleanSegment)
    .filter(Boolean)
    .slice(0, MAX_DEPTH)
}

function matchString(actual: string, op: RuleOp, expected: string): boolean {
  const a = norm(actual)
  const e = norm(expected)
  switch (op) {
    case 'isEmpty': return a === ''
    case 'isNotEmpty': return a !== ''
    case 'contains': return e !== '' && a.includes(e)
    case 'notContains': return e !== '' && !a.includes(e)
    case 'equals': return a === e
    case 'notEquals': return a !== e
    case 'startsWith': return e !== '' && a.startsWith(e)
    case 'in': return splitList(expected).map(norm).includes(a)
    default: return false
  }
}

function matchList(actualList: readonly string[], op: RuleOp, expected: string): boolean {
  const items = actualList.map(norm).filter(Boolean)
  const e = norm(expected)
  switch (op) {
    case 'isEmpty': return items.length === 0
    case 'isNotEmpty': return items.length > 0
    case 'contains': return e !== '' && items.some((x) => x.includes(e))
    case 'notContains': return e !== '' && items.every((x) => !x.includes(e))
    case 'equals': return e !== '' && items.some((x) => x === e)
    case 'notEquals': return e !== '' && items.every((x) => x !== e)
    case 'in': {
      const wanted = splitList(expected).map(norm)
      return wanted.length > 0 && items.some((x) => wanted.includes(x))
    }
    default: return false
  }
}

export function evaluateCondition(cond: Condition, book: RuleBook, folders: readonly Folder[], uiLocale?: string): boolean {
  const { field, op, value } = cond
  switch (field) {
    case 'title': return matchString(book.title, op, value)
    case 'author': return matchString(book.author, op, value)
    case 'series': return matchString(book.details.series, op, value)
    case 'publisher': return matchString(book.details.publisher, op, value)
    case 'format': return matchString(book.format, op, value)
    case 'status': return matchString(bookStatus(book), op, value)
    case 'genre': return matchList(book.details.genres ?? [], op, value)
    case 'tag': return matchList(book.tags, op, value)
    case 'language': {
      const code = book.details.language.trim()
      if (op === 'isEmpty') return !code
      if (op === 'isNotEmpty') return !!code
      if (!code) return op === 'notEquals'
      const aliases = languageAliases(code, uiLocale)
      const targets = op === 'in' ? splitList(value).map(norm) : [norm(value)]
      const hit = targets.some((t) => t !== '' && aliases.includes(t))
      return op === 'notEquals' ? !hit : hit
    }
    case 'year': {
      const year = extractYear(book.details.published)
      if (op === 'isEmpty') return year === null
      if (op === 'isNotEmpty') return year !== null
      const target = extractYear(value)
      if (year === null || target === null) return false
      if (op === 'equals') return year === target
      if (op === 'notEquals') return year !== target
      if (op === 'before') return year < target
      if (op === 'after') return year > target
      return false
    }
    case 'folder': {
      const path = folderPath(folders as Folder[], book.folderId).map((f) => f.name)
      const full = path.join(' / ')
      const leaf = path.at(-1) ?? ''
      if (op === 'isEmpty') return path.length === 0
      if (op === 'isNotEmpty') return path.length > 0
      const wanted = value.split('/').map((s) => norm(s)).filter(Boolean).join(' / ')
      if (!wanted) return false
      const normFull = norm(full)
      const normLeaf = norm(leaf)
      if (op === 'equals') return normFull === wanted || (!value.includes('/') && normLeaf === wanted)
      if (op === 'notEquals') return normFull !== wanted && (value.includes('/') || normLeaf !== wanted)
      if (op === 'contains') return normFull.includes(wanted)
      return false
    }
  }
}

export function matchesRule(rule: Rule, book: RuleBook, folders: readonly Folder[], uiLocale?: string): boolean {
  if (!rule.enabled || !rule.conditions.length) return false
  return rule.match === 'any'
    ? rule.conditions.some((c) => evaluateCondition(c, book, folders, uiLocale))
    : rule.conditions.every((c) => evaluateCondition(c, book, folders, uiLocale))
}

function samePath(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i]!.toLowerCase())
}

export interface PlanOptions {
  /** Only move books that are not currently in any folder (unless a matching rule explicitly checks `folder`). */
  onlyUnfiled?: boolean
  uiLocale?: string
}

/**
 * Compute all changes that `rules` would apply to `book`.
 * - First matching rule that moves the book wins.
 * - Tags from all matching rules are combined.
 * - On automatic runs, books already placed in a folder by hand are not moved unless the rule explicitly checks
 *   `folder` (or `status` when triggered by finishing a book).
 */
export function planBook<B extends RuleBook>(
  book: B,
  rules: readonly Rule[],
  folders: readonly Folder[],
  pinnedIds: readonly string[],
  mode: RunMode,
  opts: PlanOptions = {},
): BookPlan<B> | null {
  const matched = rules.filter((r) => matchesRule(r, book, folders, opts.uiLocale))
  if (!matched.length) return null

  const currentPath = folderPath(folders as Folder[], book.folderId).map((f) => f.name)
  let moveTo: string[] | null = null
  const added = new Map<string, string>()
  const removed = new Set<string>()
  let pin: boolean | null = null
  let read: boolean | null = null
  let sync: boolean | null = null

  for (const rule of matched) {
    const { actions } = rule
    if (moveTo === null && actions.folder) {
      const target = resolveFolderPath(actions.folder, book, opts.uiLocale)
      if (target.length) {
        const checksFolder = rule.conditions.some((c) => c.field === 'folder')
        const checksStatus = rule.conditions.some((c) => c.field === 'status')
        const protectPlaced =
          opts.onlyUnfiled !== undefined
            ? opts.onlyUnfiled && !checksFolder
            : mode === 'auto-added' || mode === 'auto-edited'
              ? !checksFolder
              : mode === 'auto-finished'
                ? !checksFolder && !checksStatus
                : false
        if (!protectPlaced || book.folderId === null) {
          moveTo = target
        }
      }
    }
    for (const raw of actions.addTags) {
      const tag = cleanTag(raw)
      if (!tag) continue
      const key = tag.toLowerCase()
      removed.delete(key)
      if (!added.has(key)) added.set(key, tag)
    }
    for (const raw of actions.removeTags) {
      const tag = cleanTag(raw)
      if (!tag) continue
      const key = tag.toLowerCase()
      added.delete(key)
      removed.add(key)
    }
    if (pin === null && actions.pin !== null) pin = actions.pin
    if (read === null && actions.read !== null) read = actions.read
    if (sync === null && actions.sync !== null) sync = actions.sync
  }

  // Diff against the book's current state so no-ops are omitted.
  const finalMove = moveTo && !samePath(currentPath, moveTo) ? moveTo : null
  const existingTags = new Map(book.tags.map((t) => [t.toLowerCase(), t]))
  const finalAddTags = [...added.entries()].filter(([k]) => !existingTags.has(k)).map(([, v]) => v)
  const finalRemoveTags = [...removed].filter((k) => existingTags.has(k)).map((k) => existingTags.get(k)!)
  const currentlyPinned = pinnedIds.includes(book.id)
  const finalPin = pin !== null && pin !== currentlyPinned ? pin : null
  const currentlyFinished = isFinished(book)
  const finalRead = read !== null && read !== currentlyFinished ? read : null
  const finalSync = sync !== null && sync !== book.syncEnabled ? sync : null

  if (!finalMove && !finalAddTags.length && !finalRemoveTags.length && finalPin === null && finalRead === null && finalSync === null) {
    return null
  }
  return {
    book,
    matchedRules: matched.map((r) => r.name),
    moveTo: finalMove,
    addTags: finalAddTags,
    removeTags: finalRemoveTags,
    pin: finalPin,
    read: finalRead,
    sync: finalSync,
  }
}

export function planLibrary<B extends RuleBook>(
  books: readonly B[],
  rules: readonly Rule[],
  folders: readonly Folder[],
  pinnedIds: readonly string[],
  mode: RunMode = 'manual',
  opts: PlanOptions = {},
): BookPlan<B>[] {
  const out: BookPlan<B>[] = []
  for (const book of books) {
    const plan = planBook(book, rules, folders, pinnedIds, mode, opts)
    if (plan) out.push(plan)
  }
  return out
}

export function emptyActions(): RuleActions {
  return { folder: null, addTags: [], removeTags: [], pin: null, read: null, sync: null }
}

export function newRuleId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replaceAll('-', '').slice(0, 16)
    : Math.random().toString(36).slice(2, 14)
}

/** Create a pre-filled rule draft from a book (for the book's context menu). */
export function ruleFromBook(book: RuleBook): Rule {
  const series = book.details.series.trim()
  const author = book.author.trim()
  const genre = book.details.genres?.[0]?.trim() ?? ''
  if (series) {
    return {
      id: newRuleId(),
      name: series,
      enabled: true,
      match: 'all',
      conditions: [{ field: 'series', op: 'equals', value: series }],
      actions: { ...emptyActions(), folder: author ? `${author} / ${series}` : series },
    }
  }
  if (author) {
    return {
      id: newRuleId(),
      name: author,
      enabled: true,
      match: 'all',
      conditions: [{ field: 'author', op: 'equals', value: author }],
      actions: { ...emptyActions(), folder: author },
    }
  }
  if (genre) {
    return {
      id: newRuleId(),
      name: genre,
      enabled: true,
      match: 'all',
      conditions: [{ field: 'genre', op: 'contains', value: genre }],
      actions: { ...emptyActions(), folder: genre },
    }
  }
  return {
    id: newRuleId(),
    name: book.format.toUpperCase(),
    enabled: true,
    match: 'all',
    conditions: [{ field: 'format', op: 'equals', value: book.format }],
    actions: { ...emptyActions(), folder: book.format.toUpperCase() },
  }
}

/** Safely parse stored rules JSON into valid `Rule[]`. */
export function parseRules(raw: string | null | undefined): Rule[] {
  if (!raw) return []
  try {
    const data = JSON.parse(raw)
    if (!Array.isArray(data)) return []
    const out: Rule[] = []
    for (const item of data) {
      if (!item || typeof item !== 'object') continue
      const conditions: Condition[] = Array.isArray(item.conditions)
        ? item.conditions
            .filter((c: any) => c && RULE_FIELDS.includes(c.field) && OPS_FOR_FIELD[c.field as RuleField].includes(c.op))
            .map((c: any) => ({ field: c.field, op: c.op, value: typeof c.value === 'string' ? c.value : '' }))
        : []
      const a = item.actions ?? {}
      out.push({
        id: typeof item.id === 'string' && item.id ? item.id : newRuleId(),
        name: typeof item.name === 'string' ? item.name : '',
        enabled: item.enabled !== false,
        match: item.match === 'any' ? 'any' : 'all',
        conditions,
        actions: {
          folder: typeof a.folder === 'string' && a.folder.trim() ? a.folder.trim() : null,
          addTags: Array.isArray(a.addTags) ? a.addTags.filter((x: unknown): x is string => typeof x === 'string' && !!x.trim()) : [],
          removeTags: Array.isArray(a.removeTags) ? a.removeTags.filter((x: unknown): x is string => typeof x === 'string' && !!x.trim()) : [],
          pin: typeof a.pin === 'boolean' ? a.pin : null,
          read: typeof a.read === 'boolean' ? a.read : null,
          sync: typeof a.sync === 'boolean' ? a.sync : null,
        },
      })
    }
    return out
  } catch {
    return []
  }
}
