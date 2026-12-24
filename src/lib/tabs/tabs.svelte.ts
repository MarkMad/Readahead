import { listBooks, progressSaved, type Book } from '../library/library'
import { ownBook } from '../platform/bookWindows'
import { settings } from '../settings/settings.svelte'
import * as list from './tabList'
import { mend, type TabGroup, type Tabs } from './tabList'

// The books open in tabs, and the groups of them that were saved. Kept on this device, so they are there after a restart.
// A book in a window of its own (a computer) can have tabs beside it too; those go with the window.
//
// With tabs turned off it is the same, with one book: turning them on while reading leaves the book as it is.

const TABS = 'rh.tabs'
const GROUPS = 'rh.tabGroups'
const SIZES = 'rh.tabSizes'

function saved(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : [])
const savedGroups = () => {
  const all = saved(GROUPS)
  return (Array.isArray(all) ? (all as Partial<TabGroup>[]) : [])
    .filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string')
    .map((g): TabGroup => ({ id: g.id!, name: g.name!, books: strings(g.books), panes: strings(g.panes) }))
}
/** How much of the width and of the height the first of two gets. */
export const EVEN = { x: 0.5, y: 0.5 }
const share = (n: unknown) => (typeof n === 'number' && n >= 0.2 && n <= 0.8 ? n : 0.5)
const sizes = saved(SIZES) as Partial<typeof EVEN> | null

type Asking =
  /** Which book to open, in a new tab or beside those on screen. */
  | { kind: 'pick'; beside: boolean }
  | { kind: 'save' }
  | { kind: 'rename' | 'delete' | 'open'; group: TabGroup }

export const tabs = $state({
  now: ownBook ? list.NO_TABS : mend(saved(TABS)),
  groups: savedGroups(),
  /** The library is up, with the tabs in its bar. */
  library: true,
  sizes: { x: share(sizes?.x), y: share(sizes?.y) },
  /** What is being asked, about a new tab or a group (TabDialogs). */
  asking: null as Asking | null,
  /** The book being read aloud: one at a time. */
  voice: '',
})

/** The windows whose top bar has no room for the tabs: they have a row of their own under it. */
export const TABS_BELOW = 'max-width: 900px'

/** Books open in tabs. */
export const tabbed = () => settings.tabs

/** What there is to show: the tabs, or without them the one book. */
const showing = $derived.by((): Tabs => {
  const id = tabs.now.active
  return settings.tabs || !id ? tabs.now : { open: [id], panes: [id], active: id }
})
export const view = () => showing
/** A book is on screen, not the library. */
export const isReading = () => !tabs.library && showing.panes.length > 0

/** Every book of the library by its id, as it was last looked at. */
let books = $state.raw(new Map<string, Book>())
export const bookOf = (id: string) => books.get(id)
export const allBooks = () => [...books.values()]

function set(now: Tabs) {
  tabs.now = now
  if (!now.open.length) tabs.library = true
  if (!ownBook) localStorage.setItem(TABS, JSON.stringify(now))
}
const change = (f: (t: Tabs) => Tabs) => set(f($state.snapshot(tabs.now)))

/** The library as it is now. The tabs of books that are gone from it go too. */
export function learn(all: Book[]) {
  books = new Map(all.map((b) => [b.id, b]))
  if (tabs.now.open.some((id) => !books.has(id))) change((t) => list.only(t, (id) => books.has(id)))
}
/** Each book with the place it was left at, also one whose reader has only just gone. */
export async function learnAgain() {
  await progressSaved()
  learn(await listBooks())
}
// The names on the tabs, before the library has said what it holds.
if (tabs.now.open.length && tabbed()) void learnAgain().catch(console.error)

/** Places in books to open them at, for readers that are not there yet. */
const places = new Map<string, string>()
export function takePlace(id: string) {
  const at = places.get(id) ?? null
  places.delete(id)
  return at
}
/** Goes to a place in a book whose reader is there (TabView); says whether it was. */
let goTo: ((id: string, at: string) => boolean) | null = null
export function setGoTo(f: NonNullable<typeof goTo>) {
  goTo = f
  return () => void (goTo === f && (goTo = null))
}

/** Open a book in a tab, or go to its tab. `beside`: next to the books on screen. Without tabs, in place of the last one. */
export function openTab(book: Book, at: string | null = null, beside = false) {
  if (!books.has(book.id)) books = new Map(books).set(book.id, book)
  if (tabbed()) change((t) => (beside ? list.showBeside(t, book.id) : list.show(t, book.id)))
  else closeOthers(book.id)
  if (at && !goTo?.(book.id, at)) places.set(book.id, at)
  tabs.library = false
}

/** The bar was up when a tab was picked in it: it stays up over the book that comes. */
let barUp = false
export function takeBarUp() {
  const up = barUp
  barUp = false
  return up
}

export function pickTab(id: string) {
  barUp = !tabs.library
  change((t) => list.show(t, id))
  tabs.library = false
}
/** This one of those on screen is the one in use. */
export function activate(id: string) {
  if (tabbed() && tabs.now.active !== id && tabs.now.panes.includes(id)) change((t) => ({ ...t, active: id }))
}
export function besideTab(id: string) {
  barUp = true
  change((t) => list.showBeside(t, id))
  tabs.library = false
}
export function hideTab(id: string) {
  barUp = true
  change((t) => list.hide(t, id))
}
export function onlyTab(id: string) {
  barUp = true
  change((t) => list.showAlone(t, id))
}
export function closeTab(id: string) {
  barUp = !tabs.library
  change((t) => list.close(t, id))
}
export const closeOthers = (id: string) => set({ open: [id], panes: [id], active: id })
export const closeAll = () => set(list.NO_TABS)
export function stepTab(by: number) {
  change((t) => list.step(t, by))
}
export const moveTab = (id: string, to: number) => change((t) => list.move(t, id, to))
/** Another book from the library, picked over this one. */
export const askForBook = (beside = false) => void (tabs.asking = { kind: 'pick', beside })

/** The size the first of two gets, from 0 to 1, across (`x`) or down (`y`). */
export function resize(which: 'x' | 'y', to: number) {
  tabs.sizes[which] = Math.min(0.8, Math.max(0.2, to))
  localStorage.setItem(SIZES, JSON.stringify(tabs.sizes))
}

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
  const shared = (g: TabGroup) => g.books.filter((id) => tabs.now.open.includes(id)).length
  return tabs.groups.filter((g) => shared(g) >= Math.max(2, g.books.length / 2)).sort((a, b) => shared(b) - shared(a))[0]
}
const kept = () => ({ books: [...tabs.now.open], panes: [...tabs.now.panes] })
export const saveGroup = (name: string) =>
  keepGroups([...tabs.groups, { id: crypto.randomUUID(), name: name.trim(), ...kept() }])
export const updateGroup = (id: string) => keepGroups(tabs.groups.map((g) => (g.id === id ? { ...g, ...kept() } : g)))
export const renameGroup = (id: string, name: string) =>
  keepGroups(tabs.groups.map((g) => (g.id === id ? { ...g, name: name.trim() } : g)))
export const deleteGroup = (id: string) => keepGroups(tabs.groups.filter((g) => g.id !== id))
/** Its books that are still in the library. */
export const groupBooks = (g: TabGroup) => g.books.filter((id) => books.has(id))

/** Open a group in place of the tabs. Asks first, if several are open that no group has. */
export function openGroup(g: TabGroup, sure = false) {
  if (!sure && tabs.now.open.length > 1 && !groupNow()) return void (tabs.asking = { kind: 'open', group: g })
  const now = list.openGroup($state.snapshot(g), (id) => books.has(id))
  if (!now.open.length) return
  barUp = !tabs.library
  set(now)
  tabs.library = false
}
