import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { listCharacters, deleteCharacter, newCharacter, quotesOf, saveCharacter, type Character } from '../characters/characters'
import { listFolders } from '../library/folders'
import { reaching } from '../platform/homeNetwork'
import { coverUrl, importBytes, listBooks, readBookBytes, readMetadata, SUPPORTED_EXTENSIONS, type Book } from '../library/library'
import { changeBookFile, restoreBookFile } from '../library/changeFile'
import { deleteBookmark, listBookmarks, saveBookmark } from '../reader/bookmarks'
import { deleteHighlight, HIGHLIGHT_COLORS, listHighlights, saveHighlight, type HighlightColor } from '../reader/highlights'
import { toBase64 } from './github'
import { leaveDiscord, showOnDiscord } from './discord'
import { fits, savePluginSettings, valuesOf, type Plugin } from './plugins'
import { openBook, reading, removeBookPrompt, showBook, type Kind } from './reading'
import { dropRecording, pauseRecording, recordingNow, startRecording, takeRecording } from './recorder.svelte'
import { daysOf } from '../stats/compute'
import type { Session } from '../stats/session'
import { listSessions, shownSessions } from '../stats/stats.svelte'
import type { Sign } from './signs'
import type { WidgetView } from './widgets'

/**
 * Everything a plugin can ask the app for, and the permission each takes. This is the only door out of a plugin's frame:
 * what comes through it was written by someone else, so every call checks what it is given.
 */

/** What a plugin can add: a command, a button over selected words, a line in a book's menu, a panel, a page, a way to show the library, a widget, signs at words. */
export type AddedKind = 'command' | 'action' | 'bookAction' | 'source' | 'panel' | 'page' | 'libraryView' | 'widget' | 'sign'

/** Where something can be used: anywhere, only while a book is open, or only in the library. */
export type Where = '' | 'book' | 'library'

/** What the store (plugins.svelte.ts) does for a plugin. */
export interface Host {
  add(kind: AddedKind, about: { id: string; name: string; icon: string; hotkey: string; where: Where; formats?: string[]; about?: string }): void
  remove(kind: AddedKind, id: string): void
  showPanel(id: string, on: boolean): void
  showPage(id: string, on: boolean, given?: unknown): void
  /** A tab with one of its pages. False if there are no tabs here. */
  openTab(id: string, tab: { key: string; title: string; given: unknown; beside: boolean }): boolean
  renameTab(id: string, key: string, title: string): void
  closeTab(id: string, key: string): void
  drawWidget(id: string, view: WidgetView | null): void
  placeSigns(id: string, signs: Sign[]): Promise<void>
  openDialog(title: string, width: number): void
  sizeDialog(height: number): void
  closeDialog(): void
  /** Whether its dialog, panel or page is on screen. */
  isShown(): boolean
  /** Close its page and dialog, as what is under them is wanted. */
  stepAside(): void
  decorate(id: string, styles: Record<string, unknown>[]): void
  undecorate(id: string): void
  refresh(id: string): void
  setCss(css: string): void
  notice(message: string): void
  openLink(url: string): void
  /** Ask the reader for the address of their own server. Gives the one there is afterwards. */
  chooseServer(): Promise<string | null>
  /** Ask the reader whether it may change this book, once for as long as the app runs. */
  mayChange(book: { id: string; title: string }): Promise<boolean>
}

type Call = [permission: string | null, run: (p: Plugin, host: Host, ...args: never[]) => unknown]

/** The permission each event takes (frame/runtime.js knows the same, to say so early). */
export const EVENTS: Record<string, string> = {
  'book-open': 'library:read',
  'book-close': 'library:read',
  page: 'library:read',
  library: 'library:read',
  section: 'reader:content',
  highlights: 'highlights:read',
  bookmarks: 'bookmarks:read',
  characters: 'characters:read',
  stats: 'stats:read',
}

// ---- Checking what is given

/** Whether a file can be of this format, by how it begins: a book must not become something that does not open. */
export function isFormat(format: string, bytes: Uint8Array): boolean {
  const begins = (words: string, within = 0) => {
    const start = String.fromCharCode(...bytes.subarray(0, within + words.length))
    return within ? start.includes(words) : start === words
  }
  if (format === 'pdf') return begins('%PDF-', 1024)
  if (['epub', 'cbz', 'docx', 'odt', 'pptx', 'odp'].includes(format)) return begins('PK')
  return bytes.length > 0
}

const text = (v: unknown, what: string, most = 200): string => {
  if (typeof v !== 'string') throw new TypeError(`${what} must be text`)
  if (v.length > most) throw new RangeError(`${what} is longer than ${most} characters`)
  return v
}
const filled = (v: unknown, what: string, most = 200): string => {
  const s = text(v, what, most).trim()
  if (!s) throw new TypeError(`${what} is empty`)
  return s
}
const optional = (v: unknown, what: string, most?: number) => (v == null ? '' : text(v, what, most))
const share = (v: unknown, what: string): number | null => {
  if (v == null) return null
  if (typeof v !== 'number' || !(v >= 0 && v <= 1)) throw new TypeError(`${what} must be from 0 to 1`)
  return v
}
const clamp = (v: unknown, what: string, least: number, most: number): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`${what} must be a number`)
  return Math.min(most, Math.max(least, v))
}
const record = (v: unknown, what: string): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new TypeError(`${what} must be an object`)
  return v as Record<string, unknown>
}
const place = (v: unknown): string => {
  const cfi = filled(v, 'cfi', 4000)
  if (!/^epubcfi\(.+\)$/.test(cfi)) throw new TypeError('cfi must be a place in the book, like epubcfi(…)')
  return cfi
}
const section = (v: unknown): number => {
  if (!Number.isInteger(v) || (v as number) < 0) throw new TypeError('section must be the number of the chapter the passage is in')
  return v as number
}

const cacheKey = (v: unknown): string => {
  const k = filled(v, 'The key', 120)
  if (!/^[A-Za-z0-9._-]+$/.test(k) || k.startsWith('.') || k.endsWith('.') || k.includes('..'))
    throw new TypeError('The cache key can use only letters, digits, ., _ and -')
  return k
}

async function bookOf(id: unknown): Promise<Book> {
  const book = (await listBooks()).find((b) => b.id === id)
  if (!book) throw new Error(`There is no book ${JSON.stringify(id)}`)
  return book
}

/** Keys the app has for itself, and those the system or a text field needs. */
const TAKEN = new Set(['ctrl+a', 'ctrl+c', 'ctrl+d', 'ctrl+f', 'ctrl+p', 'ctrl+s', 'ctrl+v', 'ctrl+x', 'ctrl+y', 'ctrl+z', 'ctrl+0', 'ctrl+-', 'ctrl+=', 'alt+arrowleft', 'alt+arrowright', 'alt+f4'])

/** 'Ctrl+Shift+B' in one form, to compare a key press with. */
export function hotkey(v: string): string {
  const parts = v.toLowerCase().split('+').map((s) => s.trim())
  const key = parts.pop() ?? ''
  const mods = ['ctrl', 'alt', 'shift'].filter((m) => parts.includes(m))
  if (!/^([a-z0-9]|f\d{1,2}|arrow(up|down|left|right)|enter|space)$/.test(key) || mods.length !== parts.length || !mods.some((m) => m !== 'shift'))
    throw new Error(`${JSON.stringify(v)} is not a hotkey: use Ctrl or Alt and a letter, digit or arrow, like Ctrl+Shift+B`)
  const whole = [...mods, key].join('+')
  if (TAKEN.has(whole)) throw new Error(`${v} is a key of the app's own`)
  return whole
}

/** The same for a key press; '' if it has no Ctrl or Alt. A letter goes by its place on a non-Latin keyboard. */
export function pressed(e: KeyboardEventInit): string {
  const ctrl = e.ctrlKey || e.metaKey
  if (!ctrl && !e.altKey) return ''
  const place = /^(?:Key|Digit)(.)$/.exec(e.code ?? '')?.[1]
  const typed = (e.key ?? '').toLowerCase()
  const key = /^[a-z0-9]$/.test(typed) ? typed : (place?.toLowerCase() ?? (typed === ' ' ? 'space' : typed))
  return [ctrl && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', key].filter(Boolean).join('+')
}

const where = (v: unknown): Where => {
  if (v == null) return ''
  if (v !== 'book' && v !== 'library') throw new TypeError("where must be 'book' or 'library'")
  return v
}

const thing = (v: unknown) => {
  const a = record(v, 'What is added')
  return {
    id: filled(a.id, 'id', 60),
    name: filled(a.name, 'name', 80),
    icon: optional(a.icon, 'icon', 40),
    hotkey: a.hotkey == null ? '' : hotkey(text(a.hotkey, 'hotkey', 40)),
    where: where(a.where),
  }
}
const tabKey = (v: unknown) => {
  if (typeof v !== 'string' || !/^[\w-]{1,80}$/.test(v)) throw new TypeError('key must be up to 80 letters, digits, - and _')
  return v
}
/** What a plugin says of a tab. What it is to open with is kept, so it is not much. */
const tab = (v: unknown) => {
  const a = record(v, 'The tab')
  const given = a.given ?? null
  if ((JSON.stringify(given) ?? '').length > 10_000) throw new Error('given can be up to 10 000 characters as JSON: keep the rest with api.items or api.data')
  return { key: tabKey(a.key), title: filled(a.title, 'title', 200), given, beside: a.beside === true }
}
/** The formats of the books a line in their menu is for; any, if it does not say. */
const formats = (v: unknown) => {
  const { formats: given } = record(v, 'What is added')
  return given == null ? {} : { formats: list(given, 'formats', 30).map((f) => filled(f, 'A format', 20).toLowerCase()) }
}

const list = (v: unknown, what: string, most: number): unknown[] => {
  if (v == null) return []
  if (!Array.isArray(v) || v.length > most) throw new TypeError(`${what} must be a list of up to ${most}`)
  return v
}
/** What a widget shows. The app draws it, so it is words and numbers, not a page. */
const widgetView = (v: unknown): WidgetView => {
  const w = record(v, 'What render gives back')
  const act = (n: unknown) => (typeof n === 'number' ? n : null)
  return {
    book: w.book == null ? null : filled(w.book, 'book'),
    icon: optional(w.icon, 'icon', 40),
    label: optional(w.label, 'label', 80),
    title: optional(w.title, 'title', 200),
    text: optional(w.text, 'text', 300),
    progress: share(w.progress, 'progress'),
    stats: list(w.stats, 'stats', 4).map((s) => {
      const { value, label } = record(s, 'One of the stats')
      return { value: filled(String(value ?? ''), 'value', 20), label: optional(label, 'label', 40) }
    }),
    bars: list(w.bars, 'bars', 31).map((b) => {
      const { value, label } = record(b, 'One of the bars')
      return { value: clamp(value, 'value', 0, 1e9), label: optional(label, 'label', 20) }
    }),
    buttons: list(w.buttons, 'buttons', 3).map((b) => {
      const { name, icon, run } = record(b, 'One of the buttons')
      return { name: filled(name, 'name', 40), icon: optional(icon, 'icon', 40), run: act(run) }
    }),
    open: act(w.open),
  }
}

const signs = (v: unknown): Sign[] =>
  list(v, 'What list gives back', 5000).map((s) => {
    const { bookId, cfi, section: at, label } = record(s, 'One of the signs')
    return { bookId: filled(bookId, 'bookId'), cfi: place(cfi), section: section(at), label: optional(label, 'label', 60) }
  })

// ---- What a plugin sees of the app's things: only fields that are described in the store's README

const bookFor = (b: Book) => ({
  id: b.id,
  title: b.title,
  author: b.author,
  format: b.format,
  addedAt: b.addedAt,
  lastReadAt: b.lastReadAt,
  location: b.location,
  progress: b.progress,
  page: b.page,
  totalPages: b.totalPages,
  read: b.read,
  tags: [...b.tags],
  folder: b.folderId,
  ...b.details,
})
export type PluginBook = ReturnType<typeof bookFor>
export { bookFor }

const lines = (v: string) => v.split('\n').map((s) => s.trim()).filter(Boolean)
const characterFor = (c: Character) => ({ ...c, aliases: lines(c.aliases), quotes: quotesOf(c) })

/** This window, among the app's: a plugin runs once in each. */
export const here = crypto.randomUUID()

/** A list of a book changed: every window that shows it reads it again, and every plugin that listens hears of it. */
const wrote = (kind: Kind, bookId: string) => emit('plugin-wrote', { kind, bookId })

const open = () => {
  const book = reading()
  if (!book) throw new Error('No book is open')
  return book
}

/**
 * CSS a plugin adds to the book's pages, as rules the browser has understood. A picture or a font in it would be fetched
 * from anywhere, telling that place what is read, so nothing with an address in it is taken.
 */
export function pageCss(css: string): string {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(text(css, 'The CSS', 50_000))
  const rules = [...sheet.cssRules].map((r) => r.cssText).join('\n')
  // What is written with escapes is spelled out by now, except where the browser keeps it as it was: there it is refused.
  if (/\\|url\s*\(|src\s*\(|image\s*\(|image-set|@import|@font-face|@namespace/i.test(rules))
    throw new Error('A plugin cannot use url(), @import, @font-face or backslashes in the CSS of a book')
  return rules
}

/** Sessions of the reader's, of one book or all, that began from `since` on and before `until`. Books they hide are left out. */
async function sessionsFor(given: unknown): Promise<Session[]> {
  const { bookId, since, until } = given == null ? {} : record(given, 'What to look for')
  const time = (v: unknown, what: string, usual: number) => (v == null ? usual : clamp(v, what, -8.64e15, 8.64e15))
  const [from, to] = [time(since, 'since', -Infinity), time(until, 'until', Infinity)]
  const book = bookId == null ? null : filled(bookId, 'bookId')
  return shownSessions(await listSessions()).filter((s) => (book === null || s.bookId === book) && s.startedAt >= from && s.startedAt < to)
}

const calls: Record<string, Call> = {
  // ---- The plugin's own things
  'command.add': [null, (_, host, about) => host.add('command', thing(about))],
  'command.remove': [null, (_, host, id: string) => host.remove('command', id)],
  'panel.add': [null, (_, host, about) => host.add('panel', thing(about))],
  'panel.remove': [null, (_, host, id: string) => host.remove('panel', id)],
  'panel.show': [null, (_, host, id: string) => host.showPanel(id, true)],
  'panel.hide': [null, (_, host, id: string) => host.showPanel(id, false)],
  'page.add': [null, (_, host, about) => host.add('page', thing(about))],
  'page.remove': [null, (_, host, id: string) => host.remove('page', id)],
  'page.show': [null, (_, host, id: string, given) => host.showPage(id, true, given)],
  'page.hide': [null, (_, host, id: string) => host.showPage(id, false)],
  'page.openTab': [null, (_, host, id: string, given) => host.openTab(id, tab(given))],
  'page.renameTab': [null, (_, host, id: string, key, title) => host.renameTab(id, tabKey(key), filled(title, 'title', 200))],
  'page.closeTab': [null, (_, host, id: string, key) => host.closeTab(id, tabKey(key))],
  'libraryView.add': [null, (_, host, about) => host.add('libraryView', thing(about))],
  'libraryView.remove': [null, (_, host, id: string) => host.remove('libraryView', id)],
  'widget.add': [null, (_, host, about) => host.add('widget', thing(about))],
  'widget.remove': [null, (_, host, id: string) => host.remove('widget', id)],
  'widget.draw': [null, (_, host, id: string, view) => host.drawWidget(id, view == null ? null : widgetView(view))],
  'action.add': ['reader:selection', (_, host, about) => host.add('action', thing(about))],
  'action.remove': ['reader:selection', (_, host, id: string) => host.remove('action', id)],
  'bookAction.add': ['library:read', (_, host, about) => host.add('bookAction', { ...thing(about), ...formats(about) })],
  'bookAction.remove': ['library:read', (_, host, id: string) => host.remove('bookAction', id)],
  'source.add': [null, (_, host, about) => host.add('source', { ...thing(about), about: optional(record(about, 'What is added').about, 'about', 120).trim() })],
  'source.remove': [null, (_, host, id: string) => host.remove('source', id)],
  'sign.add': ['highlights:write', (_, host, about) => host.add('sign', thing(about))],
  'sign.remove': ['highlights:write', (_, host, id: string) => host.remove('sign', id)],
  'sign.place': ['highlights:write', (_, host, id: string, all) => host.placeSigns(id, signs(all))],
  'dialog.open': [
    null,
    (_, host, about) => {
      const a = record(about, 'The dialog')
      host.openDialog(filled(a.title, 'title', 120), clamp(a.width ?? 440, 'width', 280, 900))
    },
  ],
  'dialog.size': [null, (_, host, height) => host.sizeDialog(clamp(height, 'height', 0, 4000))],
  'dialog.close': [null, (_, host) => host.closeDialog()],
  // The reader picks the place, or does not: nothing is written without them.
  'file.save': [
    null,
    async (_p, _h, given, content: unknown) => {
      const name = filled(given, 'The name', 120).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
      if (content instanceof Uint8Array) {
        if (!/\.(webm|ogg|m4a|aac|mp3|wav)$/.test(name)) throw new Error('The name of a sound must end in .webm, .ogg, .m4a, .aac, .mp3 or .wav')
        if (content.length > 20_000_000) throw new RangeError('The file is larger than 20 MB')
        return (await invoke('export_sound', { name, sound: toBase64(content) })) !== null
      }
      if (!/\.(md|txt|csv|json|xml)$/.test(name)) throw new Error('The name must end in .md, .txt, .csv, .json or .xml')
      return (await invoke('export_text', { name, text: text(content, 'The file', 20_000_000) })) !== null
    },
  ],
  notice: [null, (_, host, message) => host.notice(filled(message, 'The notice', 300))],
  'link.open': [
    null,
    (_, host, url) => {
      if (!/^https?:\/\//i.test(text(url, 'The link', 4000))) throw new Error('Only links to websites can be opened')
      host.openLink(url)
    },
  ],
  'settings.set': [
    null,
    (p, _, key: string, value) => {
      const s = p.manifest!.settings.find((x) => x.key === key)
      if (!s || !fits(s, value)) throw new Error(`${JSON.stringify(value)} cannot be the value of the setting ${key}`)
      p.settings = { ...valuesOf(p), [key]: value } // here at once, so the next one adds to it
      return savePluginSettings(p.id, p.settings)
    },
  ],
  'data.load': [null, (p) => invoke('plugin_data', { id: p.id })],
  'data.save': [
    null,
    async (p, _, data) => {
      await invoke('plugin_save_data', { id: p.id, data })
      await emit('plugin-data', { id: p.id, from: here })
    },
  ],
  'items.all': [null, (p) => invoke('plugin_items', { id: p.id })],
  'items.set': [
    null,
    async (p, _, key, value) => {
      await invoke('plugin_set_item', { id: p.id, key: text(key, 'The key', 200), value })
      await emit('plugin-items', { id: p.id, from: here })
    },
  ],
  'cache.list': [null, (p) => invoke<{ key: string; size: number }[]>('plugin_cache_list', { id: p.id })],
  'cache.get': [
    null,
    async (p, _, key) => {
      try {
        return new Uint8Array(await invoke<ArrayBuffer>('plugin_cache_get', { id: p.id, key: cacheKey(key) }))
      } catch (e) {
        if (String(e) === 'NOT_FOUND') return null
        throw e
      }
    },
  ],
  'cache.set': [
    null,
    async (p, _, key, bytes: unknown) => {
      if (!(bytes instanceof Uint8Array)) throw new TypeError('The value must be a Uint8Array')
      const k = cacheKey(key)
      await invoke('plugin_cache_set', bytes.slice(), { headers: { 'x-plugin-id': p.id, 'x-cache-key': k } })
    },
  ],
  'cache.remove': [null, (p, _, key) => invoke('plugin_cache_remove', { id: p.id, key: cacheKey(key) })],
  'cache.fetch': [
    null,
    (p, _, key, url, sha256) =>
      invoke<{ key: string; size: number }>('plugin_cache_fetch', {
        id: p.id,
        key: cacheKey(key),
        url: text(url, 'The URL', 4000),
        sha256: sha256 == null ? null : text(sha256, 'sha256', 128),
      }),
  ],

  // ---- The library
  'library.books': ['library:read', async () => (await listBooks()).map(bookFor)],
  'library.book': ['library:read', async (_p, _h, id) => bookFor(await bookOf(id))],
  'library.folders': ['library:read', async () => (await listFolders()).map(({ id, name, parentId }) => ({ id, name, parent: parentId }))],
  'library.cover': [
    'library:read',
    async (_p, _h, id) => {
      const url = coverUrl(await bookOf(id))
      const answer = url ? await fetch(url).catch(() => null) : null
      return answer?.ok ? answer.blob() : null
    },
  ],
  'library.open': [
    'library:read',
    async (_p, host, id, cfi) => {
      const book = await bookOf(id)
      const at = cfi == null ? null : place(cfi)
      host.stepAside()
      await openBook(book, at)
    },
  ],
  'library.show': [
    'library:read',
    async (_p, host, id) => {
      const book = await bookOf(id)
      host.stepAside()
      showBook(book)
    },
  ],
  'library.remove': ['library:read', async (_p, _h, id) => removeBookPrompt(await bookOf(id))],

  'library.file': ['library:files', async (_p, _h, id) => new Uint8Array(await readBookBytes(await bookOf(id)))],
  'library.add': [
    'library:add',
    async (_p, _h, given, content: unknown) => {
      const name = filled(given, 'The name', 200).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
      if (!SUPPORTED_EXTENSIONS.some((e) => name.toLowerCase().endsWith(`.${e}`))) throw new Error('The name must end in a format Readahead reads, such as .epub')
      if (!(content instanceof Uint8Array)) throw new TypeError('The book must be a Uint8Array')
      const { book, isNew } = await importBytes(name, content)
      // Its title, author and cover are in it.
      if (isNew) await readMetadata(book)
      await emit('library-changed')
      return { book: bookFor(await bookOf(book.id)), isNew }
    },
  ],
  // The reader is asked in the app's own dialog, so these need no permission of their own.
  'library.replace': [
    'library:add',
    async (_p, host, id, content: unknown) => {
      const book = await bookOf(id)
      if (!(content instanceof Uint8Array)) throw new TypeError('The book must be a Uint8Array')
      if (!isFormat(book.format, content)) throw new Error(`This is not a ${book.format} file`)
      if (!(await host.mayChange(book))) return false
      await changeBookFile(book, content)
      return true
    },
  ],
  'library.restore': [
    'library:add',
    async (_p, host, id) => {
      const book = await bookOf(id)
      return (await host.mayChange(book)) && restoreBookFile(book)
    },
  ],

  'highlights.list': ['highlights:read', async (_p, _h, id) => listHighlights((await bookOf(id)).id)],
  'highlights.save': [
    'highlights:write',
    async (_p, _h, id, given) => {
      const h = record(given, 'The highlight')
      const color = h.color ?? HIGHLIGHT_COLORS[0].id
      const style = h.style ?? 'highlight'
      if (!HIGHLIGHT_COLORS.some((c) => c.id === color)) throw new Error(`color must be one of ${HIGHLIGHT_COLORS.map((c) => c.id).join(', ')}`)
      if (style !== 'highlight' && style !== 'underline' && style !== 'squiggly') throw new Error('style must be highlight, underline or squiggly')
      const { id: bookId } = await bookOf(id)
      await saveHighlight(bookId, {
        cfi: place(h.cfi),
        section: section(h.section),
        color: color as HighlightColor,
        style,
        text: filled(h.text, 'text', 20_000),
        progress: share(h.progress, 'progress'),
        note: optional(h.note, 'note', 20_000),
      })
      await wrote('highlights', bookId)
    },
  ],
  'highlights.remove': [
    'highlights:write',
    async (_p, _h, id, cfi) => {
      const { id: bookId } = await bookOf(id)
      await deleteHighlight(bookId, place(cfi))
      await wrote('highlights', bookId)
    },
  ],

  'bookmarks.list': ['bookmarks:read', async (_p, _h, id) => listBookmarks((await bookOf(id)).id)],
  'bookmarks.save': [
    'bookmarks:write',
    async (_p, _h, id, given) => {
      const b = record(given, 'The bookmark')
      const { id: bookId } = await bookOf(id)
      await saveBookmark(bookId, {
        cfi: place(b.cfi),
        name: filled(b.name, 'name', 300),
        section: section(b.section),
        label: optional(b.label, 'label', 300),
        excerpt: optional(b.excerpt, 'excerpt', 500),
        progress: share(b.progress, 'progress') ?? 0,
      })
      await wrote('bookmarks', bookId)
    },
  ],
  'bookmarks.remove': [
    'bookmarks:write',
    async (_p, _h, id, cfi) => {
      const { id: bookId } = await bookOf(id)
      await deleteBookmark(bookId, place(cfi))
      await wrote('bookmarks', bookId)
    },
  ],

  'stats.sessions': ['stats:read', (_p, _h, given) => sessionsFor(given)],
  'stats.days': [
    'stats:read',
    async (_p, _h, given) => [...daysOf(await sessionsFor(given)).values()].map(({ day, ...sums }) => ({ date: day, ...sums })),
  ],

  'characters.list': ['characters:read', async (_p, _h, id) => (await listCharacters((await bookOf(id)).id)).map(characterFor)],
  'characters.save': [
    'characters:write',
    async (_p, _h, id, given) => {
      const c = record(given, 'The character')
      const { id: bookId } = await bookOf(id)
      const all = await listCharacters(bookId)
      const old = c.id == null ? undefined : all.find((x) => x.id === c.id)
      if (c.id != null && !old) throw new Error(`There is no character ${JSON.stringify(c.id)}. Leave the id out to add one`)
      const next: Character = { ...(old ?? newCharacter('')), name: filled(c.name ?? old?.name, 'name', 200), updatedAt: Date.now() }
      if (c.about != null) next.about = text(c.about, 'about', 20_000)
      if (c.cfi != null) next.cfi = place(c.cfi)
      if (c.progress != null) next.progress = share(c.progress, 'progress')
      if (c.aliases != null) {
        if (!Array.isArray(c.aliases)) throw new TypeError('aliases must be a list')
        next.aliases = c.aliases.map((a) => filled(a, 'An alias').replace(/\n/g, ' ')).join('\n')
      }
      if (c.quotes != null) {
        if (!Array.isArray(c.quotes)) throw new TypeError('quotes must be a list')
        const quotes = c.quotes.map((v) => {
          const q = record(v, 'A quote')
          return { cfi: place(q.cfi), text: filled(q.text, 'text', 20_000), progress: share(q.progress, 'progress') }
        })
        next.quotes = quotes.length ? JSON.stringify(quotes) : ''
      }
      await saveCharacter(bookId, next)
      await wrote('characters', bookId)
      return characterFor(next)
    },
  ],
  'characters.remove': [
    'characters:write',
    async (_p, _h, id, character) => {
      const { id: bookId } = await bookOf(id)
      await deleteCharacter(bookId, filled(character, 'id', 100))
      await wrote('characters', bookId)
    },
  ],

  // ---- The open book
  'reader.book': ['library:read', () => (reading() ? bookFor(reading()!.book) : null)],
  'reader.position': ['library:read', () => reading()?.position() ?? null],
  'reader.goTo': [null, (_p, _h, cfi) => open().goTo(place(cfi))],
  'reader.next': [null, () => open().next()],
  'reader.previous': [null, () => open().previous()],
  'reader.text': ['reader:content', () => open().pageText().slice(0, 200_000)],
  'reader.style': ['reader:content', (_, host, css: string) => host.setCss(pageCss(css))],
  'decoration.add': [
    'reader:content',
    (_, host, about) => {
      const a = record(about, 'The decoration')
      if (!Array.isArray(a.styles) || !a.styles.length || a.styles.length > 20) throw new TypeError('A decoration has from 1 to 20 styles')
      host.decorate(filled(a.id, 'id', 60), a.styles.map((s) => record(s, 'A style')))
    },
  ],
  'decoration.remove': ['reader:content', (_, host, id: string) => host.undecorate(id)],
  'decoration.refresh': ['reader:content', (_, host, id: string) => host.refresh(id)],

  // ---- The microphone: the app has it, and lets go of it when nothing of the plugin's is on screen
  'microphone.start': [
    'microphone',
    (p, host, options) => {
      const o = record(options, 'What to record')
      const format = o.format ?? 'opus'
      if (format !== 'opus' && format !== 'aac') throw new TypeError("format must be 'opus' or 'aac'")
      if (!host.isShown()) throw new Error('A plugin can record only while its dialog, panel or page is open')
      return startRecording(
        p.id,
        {
          format,
          bitrate: clamp(o.bitrate ?? 32_000, 'bitrate', 8000, 256_000),
          noiseReduction: o.noiseReduction !== false,
          most: clamp(o.most ?? 300, 'most', 1, 3600),
        },
        host.isShown,
      )
    },
  ],
  'microphone.now': ['microphone', (p) => recordingNow(p.id)],
  'microphone.pause': ['microphone', (p, _, on) => pauseRecording(p.id, on === true)],
  'microphone.stop': ['microphone', (p) => takeRecording(p.id)],
  'microphone.cancel': ['microphone', (p) => dropRecording(p.id)],

  // ---- Outside the app: Rust checks these again (plugins/net.rs, plugins/folder.rs, plugins/discord.rs)
  'discord.set': [
    'discord',
    (p, _, given) => {
      const a = record(given, 'What to show')
      return showOnDiscord(p.id, {
        details: filled(a.details, 'details', 1000),
        state: optional(a.state, 'state', 1000),
        since: a.since == null ? null : Math.round(clamp(a.since, 'since', 0, Date.now())),
        image: a.image == null ? null : filled(a.image, 'image', 256),
      })
    },
  ],
  'discord.clear': ['discord', (p) => leaveDiscord(p.id)],
  fetch: [null, (p, _, ask) => {
    const go = () => invoke('plugin_fetch', { id: p.id, ask })
    return p.server && String((ask as { url?: unknown })?.url).startsWith(p.server) ? reaching(p.server, go, false) : go()
  }],
  'server.address': ['server:own', (p) => p.server],
  'server.choose': ['server:own', (_, host) => host.chooseServer()],
  'folder.path': ['fs:folder', (p) => p.folder],
  'folder.choose': ['fs:folder', (p) => invoke('plugin_choose_folder', { id: p.id })],
  'folder.list': ['fs:folder', (p, _, path) => invoke('plugin_folder_list', { id: p.id, path: text(path, 'The path', 1000) })],
  'folder.read': ['fs:folder', (p, _, path) => invoke('plugin_folder_read', { id: p.id, path: text(path, 'The path', 1000) })],
  'folder.write': ['fs:folder', (p, _, path, content) => invoke('plugin_folder_write', { id: p.id, path: text(path, 'The path', 1000), text: content })],
}

/** Do what a plugin asks for, if it is something it may. */
export function answer(p: Plugin, host: Host, name: string, args: unknown[]): unknown {
  const call = Object.hasOwn(calls, name) ? calls[name] : undefined
  if (!call) throw new Error(`There is no ${name}`)
  const [permission, run] = call
  if (permission && !p.granted.includes(permission)) throw new Error(`${p.id} needs the permission ${permission} in manifest.json for this`)
  return run(p, host, ...(args as never[]))
}
