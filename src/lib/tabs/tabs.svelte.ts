import { innerHeight, innerWidth } from 'svelte/reactivity/window'
import { listBooks, progressSaved, saveProgress, type Book } from '../library/library'
import { ownBook } from '../platform/bookWindows'
import { settings } from '../settings/settings.svelte'
import { countOf, LAYOUTS, mendSizes, shapeOf, USUAL, type Sizes } from './tabLayout'
import * as list from './tabList'
import { isPage, pageOf, prunePages } from './pageTabs.svelte'
import { another, bookIn, mend, MOST_PANES, openIn, paneOf, shownIn, tabOf, tabsOf, type TabGroup, type Tabs } from './tabList'

// The books open in tabs, and the groups of them that were saved. Kept on this device, so they are there after a restart.
// A book in a window of its own (a computer) can have tabs beside it too; those go with the window.
//
// With tabs turned off it is the same, with one book: turning them on while reading leaves the book as it is.

const TABS = 'rh.tabs'
const GROUPS = 'rh.tabGroups'
const LAYOUT = 'rh.tabLayouts'
const PLACES = 'rh.tabPlaces'

function saved(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
const savedGroups = () => {
  const all = saved(GROUPS)
  return (Array.isArray(all) ? (all as (Partial<TabGroup> & { books?: string[] })[]) : [])
    .filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string')
    .map((g): TabGroup => ({ id: g.id!, name: g.name!, panes: mend({ open: g.books, panes: g.panes }).panes }))
}
type Asking =
  /** Which book to open, in a new tab or in an empty place on the screen. */
  | { kind: 'pick'; place: boolean }
  | { kind: 'save' }
  | { kind: 'rename' | 'delete' | 'open'; group: TabGroup }

export const tabs = $state({
  now: ownBook ? list.NO_TABS : mend(saved(TABS)),
  groups: savedGroups(),
  /** The library is up. The tabs are only in a book. */
  library: true,
  /** Places on the screen, after the books, that have none yet. */
  empty: 0,
  /** What is being asked, about a new tab or a group (TabDialogs). */
  asking: null as Asking | null,
  /** The tab being read aloud: one at a time. */
  voice: '',
})

/** The windows whose top bar has no room for the tabs: they have a row of their own under it. */
export const TABS_BELOW = 'max-width: 900px'

/** Books open in tabs. */
export const tabbed = () => settings.tabs

/** What there is to show: the tabs, or without them the one book. */
const showing = $derived.by((): Tabs => {
  const id = tabs.now.active
  return settings.tabs || !id ? tabs.now : { panes: [{ open: [id], shown: id }], active: id }
})
export const view = () => showing
/** A book is on screen, not the library. */
export const isReading = () => !tabs.library && showing.panes.length > 0

/** Every book of the library by its id, as it was last looked at. */
let books = $state.raw(new Map<string, Book>())
/** The book with this id, or of this tab. */
export const bookOf = (id: string) => books.get(bookIn(id))
export const allBooks = () => [...books.values()]

function set(now: Tabs) {
  // A new pane takes an empty place, if there is one.
  const more = now.panes.length - tabs.now.panes.length
  const before = $state.snapshot(tabs.now)
  tabs.now = now
  if (!now.panes.length) tabs.library = true
  tabs.empty = now.panes.length ? Math.max(0, Math.min(tabs.empty - Math.max(0, more), MOST_PANES - now.panes.length)) : 0
  if (!ownBook) {
    localStorage.setItem(TABS, JSON.stringify(now))
    prunePages([now, ...tabs.groups].flatMap(openIn))
  }
  handOver(before, now)
}
const change = (f: (t: Tabs) => Tabs) => set(f($state.snapshot(tabs.now)))

/** Whether what a tab has in it is still there. A plugin's page is, also while the plugin is off. */
const isThere = (id: string) => (isPage(id) ? !!pageOf(id) : !!bookOf(id))

/** The library as it is now. The tabs of books that are gone from it go too. */
export function learn(all: Book[]) {
  books = new Map(all.map((b) => [b.id, b]))
  if (openIn(tabs.now).some((id) => !isThere(id))) change((t) => list.only(t, isThere))
}
/** Each book with the place it was left at, also one whose reader has only just gone. */
export async function learnAgain() {
  await progressSaved()
  learn(await listBooks())
}
// The names on the tabs, before the library has said what it holds.
if (tabs.now.panes.length && tabbed()) void learnAgain().catch(console.error)

// ---- Where each tab is in its book. The library keeps one place for a book: that of the tab it was last read in.

type Place = Parameters<typeof saveProgress>[1]
const placeOf = new Map(Object.entries((saved(PLACES) ?? {}) as Record<string, Place>))
/** The tab each book was last read in. */
const latest = new Map<string, string>()
function lastRead(t: Tabs, book: string) {
  const id = latest.get(book)
  return id && tabsOf(t, book).includes(id) ? id : tabOf(t, book)
}
const hasCopies = (t: Pick<Tabs, 'panes'>, id: string) => tabsOf(t, bookIn(id)).length > 1

/** Kept over a restart, for the tabs of a book that has several, open or in a group. The others go by the library. */
function keepPlaces() {
  if (ownBook) return
  const kept = [...placeOf].filter(([id]) => [tabs.now, ...tabs.groups].some((t) => openIn(t).includes(id) && hasCopies(t, id)))
  if (kept.length) localStorage.setItem(PLACES, JSON.stringify(Object.fromEntries(kept)))
  else localStorage.removeItem(PLACES)
}
/** The tabs changed. A book that is now read in another of its tabs, also when one was closed, is where that one is. */
function handOver(before: Tabs, now: Tabs) {
  const had = openIn(before)
  const last = new Map(had.map((id) => [bookIn(id), lastRead(before, bookIn(id))]))
  if (now.active) latest.set(bookIn(now.active), now.active)
  // Opened alone, a book is where the library says, whatever was left of an earlier tab.
  for (const id of openIn(now)) if (!had.includes(id) && !hasCopies(now, id)) placeOf.delete(id)
  for (const [book, was] of last) {
    const id = lastRead(now, book)
    const place = placeOf.get(id)
    if (id !== was && place && had.includes(id) && openIn(now).includes(id)) saveProgress(book, place).catch(console.error)
  }
  keepPlaces()
}
/** A tab's reader has moved. */
export const movedTo = (id: string, place: Place) => void placeOf.set(id, place)
/** Where a tab's reader is, for another one in its place. */
export const placeNow = (id: string) => placeOf.get(id)?.location ?? null
/** Save where a tab's reader is. Says whether it is the book's place too, and not just that of one of its copies. */
export function savePlace(id: string): boolean {
  const place = placeOf.get(id)
  keepPlaces()
  if (!place || (tabsOf(tabs.now, bookIn(id)).length && lastRead(tabs.now, bookIn(id)) !== id)) return false
  saveProgress(bookIn(id), place).catch(console.error)
  return true
}
/** A copy starts where the tab it is made from is. */
function copyPlace(from: string, to: string) {
  const book = bookOf(from)
  const place = placeOf.get(from) ?? (book?.location ? { location: book.location, progress: book.progress, page: book.page, totalPages: book.totalPages } : null)
  if (!place) return void placeOf.delete(to)
  placeOf.set(from, place)
  placeOf.set(to, place)
}

/** Places in books to open them at, for readers that are not there yet. */
const startAt = new Map<string, string>()
/** Where a tab's reader starts. Null: where the library says. */
export function takePlace(id: string): string | null {
  const at = startAt.get(id) ?? (hasCopies(tabs.now, id) ? placeOf.get(id)?.location : null) ?? null
  startAt.delete(id)
  return at
}
/** Goes to a place in a book whose reader is there (TabView); says whether it was. */
let goTo: ((id: string, at: string) => boolean) | null = null
export function setGoTo(f: NonNullable<typeof goTo>) {
  goTo = f
  return () => void (goTo === f && (goTo = null))
}

/** Open a book in a tab, or go to its tab; `copy`: in one more tab, if it has one. `beside`: next to the book in use, or in
 *  the first empty place on the screen, where a book that is on it already gets a copy. Without tabs, in place of the last
 *  one. */
export function openTab(book: Book, at: string | null = null, beside: boolean | 'place' = false, copy = false) {
  if (!books.has(book.id)) books = new Map(books).set(book.id, book)
  let id = tabOf(tabs.now, book.id)
  if (tabbed() && (copy || (beside === 'place' && shownIn(tabs.now).includes(id)))) {
    const from = id
    id = another(tabs.now, book.id)
    if (id !== from) copyPlace(from, id)
  }
  if (tabbed()) change((t) => (beside ? list.showBeside(t, id, beside === 'place') : list.show(t, id)))
  else set({ panes: [{ open: [id], shown: id }], active: id })
  if (at && !goTo?.(id, at)) startAt.set(id, at)
  tabs.library = false
}

/** Show the tab of a plugin's page (pageTabs.svelte.ts), which has just been kept there. */
export function openPageTab(id: string, beside = false) {
  change((t) => (beside ? list.showBeside(t, id) : list.show(t, id)))
  tabs.library = false
}

/** The bar was up when a tab was picked in it: it stays up over the book that comes. */
let barUp = false
export function takeBarUp() {
  const up = barUp
  barUp = false
  return up
}

/** What is done in the bar: it stays up. */
function inBar(f: (t: Tabs) => Tabs) {
  const was = tabs.now.active
  change(f)
  // Another book takes over the bar.
  barUp = tabs.now.active !== was
}
/** `beside`: in split view with the one in use (Alt+click). */
export const pickTab = (id: string, beside = false) => inBar((t) => (beside ? list.pickBeside(t, id) : list.show(t, id)))
/** This one of those on screen is the one in use. `keepBar`: it was picked by its tabs, which stay up. */
export function activate(id: string, keepBar = false) {
  if (!tabbed() || tabs.now.active === id || !shownIn(tabs.now).includes(id)) return
  barUp = keepBar
  change((t) => ({ ...t, active: id }))
}
/** One more tab of the same book, next to it or (`beside`) in a pane of its own, if there is room. */
export function copyTab(id: string, beside = false) {
  const copy = another(tabs.now, bookIn(id))
  copyPlace(id, copy)
  inBar((t) => {
    const next = beside ? list.split(t, copy, paneOf(t, id)) : t
    return next === t ? list.copy(t, id, copy) : next
  })
}
/** Out of its pane, into one of its own beside it. */
export const besideTab = (id: string) => inBar((t) => list.split(t, id, paneOf(t, id)))
/** Take a pane off the screen; its tabs go to the one before it. */
export const joinPane = (at: number) => inBar((t) => list.join(t, at))
export const onlyTab = (id: string) => inBar((t) => list.showAlone(t, id))
export const closeTab = (id: string) => inBar((t) => list.close(t, id))
/** Only this one is left, of all that are open. */
export function closeOthers(id: string) {
  tabs.empty = 0
  inBar((t) => list.only(t, (o) => o === id))
}
export const closeAll = () => set(list.NO_TABS)
export function stepTab(by: number) {
  change((t) => list.step(t, by))
}
/** Put a tab at a place in a pane's order. */
export const moveTab = (id: string, pane: number, at: number) => inBar((t) => list.move(t, id, pane, at))
/** The tabs as they are with one of them dropped (tabDrag). */
export const dropTab = (next: Tabs) => inBar(() => next)
/** Another book from the library, picked over this one. */
export const askForBook = (place = false) => void (tabs.asking = { kind: 'pick', place })

// ---- Layouts: one for each number of books, and for a wide window, a tall one and a narrow one (a phone held upright)

const laid = saved(LAYOUT) as { chosen?: Record<string, string>; sizes?: Record<string, Sizes> } | null
const layouts = $state({ chosen: { ...laid?.chosen }, sizes: { ...laid?.sizes } })
const keepLayouts = () => localStorage.setItem(LAYOUT, JSON.stringify(layouts))

const shapeNow = $derived(shapeOf(innerWidth.current ?? 1280, innerHeight.current ?? 720))
export const shape = () => shapeNow
/** The layout for so many books. */
export function layoutFor(count: number): string {
  if (count < 2) return 'x1'
  const id = layouts.chosen[shapeNow + count]
  return id && LAYOUTS[count]!.includes(id) ? id : USUAL[shapeNow][count]!
}
export function keepLayout(id: string) {
  if (countOf(id) < 2) return
  layouts.chosen[shapeNow + countOf(id)] = id
  keepLayouts()
}
export const sizesFor = (id: string): Sizes => mendSizes(id, layouts.sizes[`${shapeNow} ${id}`])
export function keepSizes(id: string, sizes: Sizes) {
  layouts.sizes[`${shapeNow} ${id}`] = sizes
  keepLayouts()
}

/** How many places there are on the screen, empty ones too. */
export const places = () => Math.max(1, showing.panes.length + (tabbed() ? tabs.empty : 0))
/** Lay the screen out like this. Tabs that do not show yet come out to the places there are more of. */
export function chooseLayout(id: string) {
  keepLayout(id)
  inBar((t) => list.fill(t, countOf(id)))
  tabs.empty = Math.max(0, countOf(id) - tabs.now.panes.length)
}
export const removePlace = () => void (tabs.empty = Math.max(0, tabs.empty - 1))

// ---- Groups

function keepGroups(groups: TabGroup[]) {
  tabs.groups = groups
  localStorage.setItem(GROUPS, JSON.stringify(groups))
}
// Saved in another window.
addEventListener('storage', (e) => {
  if (e.key === GROUPS) tabs.groups = savedGroups()
})
/** The group the tabs are just now, if they are one. */
export const groupNow = () => tabs.groups.find((g) => list.isGroup(tabs.now, g))
/** The group most of whose books are open: what "save the changes" is for, when the tabs are not just that group. */
export function groupChanged(): TabGroup | undefined {
  if (groupNow()) return undefined
  const open = openIn(tabs.now)
  const shared = (g: TabGroup) => openIn(g).filter((id) => open.includes(id)).length
  return tabs.groups.filter((g) => shared(g) >= Math.max(2, openIn(g).length / 2)).sort((a, b) => shared(b) - shared(a))[0]
}
const kept = () => ({ panes: $state.snapshot(tabs.now.panes) })
export const saveGroup = (name: string) =>
  keepGroups([...tabs.groups, { id: crypto.randomUUID(), name: name.trim(), ...kept() }])
export const updateGroup = (id: string) => keepGroups(tabs.groups.map((g) => (g.id === id ? { ...g, ...kept() } : g)))
export const renameGroup = (id: string, name: string) =>
  keepGroups(tabs.groups.map((g) => (g.id === id ? { ...g, name: name.trim() } : g)))
export const deleteGroup = (id: string) => keepGroups(tabs.groups.filter((g) => g.id !== id))
/** Whether anything of it is left to open. */
export const hasTabs = (g: TabGroup) => openIn(g).some(isThere)
/** Its books that are still in the library. */
export const groupBooks = (g: TabGroup) => [...new Set(openIn(g).map(bookIn))].filter((id) => books.has(id))

/** Open a group in place of the tabs. Asks first, if several are open that no group has. */
export function openGroup(g: TabGroup, sure = false) {
  if (!sure && openIn(tabs.now).length > 1 && !groupNow()) return void (tabs.asking = { kind: 'open', group: g })
  const now = list.openGroup($state.snapshot(g), isThere)
  if (!now.panes.length) return
  tabs.empty = 0
  inBar(() => now)
}
