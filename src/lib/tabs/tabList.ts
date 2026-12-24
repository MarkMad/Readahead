/**
 * Which books have a tab, and which are on screen: one, or up to four side by side. A book has one tab at most, so a tab
 * is known by its book's id. Nothing here changes what it is given.
 */
export interface Tabs {
  /** Every open tab, in order. */
  open: string[]
  /** The ones on screen, in order. */
  panes: string[]
  /** The one on screen that the bar, the keys and the next tab picked are for. */
  active: string | null
}

/** Books kept together under a name, as they were side by side. */
export interface TabGroup {
  id: string
  name: string
  books: string[]
  panes: string[]
}

export const MOST_PANES = 4
export const NO_TABS: Tabs = { open: [], panes: [], active: null }

/** Show a book where the active one is. Without a tab it gets one, next to the active one's. */
export function show(t: Tabs, id: string): Tabs {
  if (t.panes.includes(id)) return { ...t, active: id }
  const open = [...t.open]
  if (!open.includes(id)) open.splice(t.active ? open.indexOf(t.active) + 1 : open.length, 0, id)
  const panes = t.panes.length ? t.panes.map((p) => (p === t.active ? id : p)) : [id]
  return { open, panes, active: id }
}

/** Show a book beside those on screen. With no room for another, where the active one is. */
export function showBeside(t: Tabs, id: string): Tabs {
  if (t.panes.includes(id) || !t.panes.length || t.panes.length >= MOST_PANES) return show(t, id)
  const { open } = show(t, id)
  const panes = [...t.panes]
  panes.splice(t.panes.indexOf(t.active!) + 1, 0, id)
  return { open, panes, active: id }
}

/** Show a book in the place of another on screen. If it is on screen itself, the two change places. */
export function swap(t: Tabs, here: string, id: string): Tabs {
  if (!t.panes.includes(here) || here === id) return t
  if (!t.panes.includes(id)) return show({ ...t, active: here }, id)
  return { ...t, panes: t.panes.map((p) => (p === here ? id : p === id ? here : p)), active: id }
}

/** The one that is active once `id` is no longer on screen. */
const activeWithout = (t: Tabs, id: string, panes: string[]) =>
  t.active === id ? (panes[Math.min(t.panes.indexOf(id), panes.length - 1)] ?? null) : t.active

/** Take a book off the screen and keep its tab. The last one stays. */
export function hide(t: Tabs, id: string): Tabs {
  if (!t.panes.includes(id) || t.panes.length < 2) return t
  const panes = t.panes.filter((p) => p !== id)
  return { ...t, panes, active: activeWithout(t, id, panes) }
}

/** Only this book on screen. */
export const showAlone = (t: Tabs, id: string): Tabs => ({ ...show(t, id), panes: [id], active: id })

/** Close a tab. Alone on screen, the next tab takes its place (after the last, the one before). */
export function close(t: Tabs, id: string): Tabs {
  const at = t.open.indexOf(id)
  if (at < 0) return t
  const open = t.open.filter((o) => o !== id)
  if (!t.panes.includes(id)) return { ...t, open }
  let panes = t.panes.filter((p) => p !== id)
  if (!panes.length && open.length) panes = [open[Math.min(at, open.length - 1)]!]
  return { open, panes, active: activeWithout(t, id, panes) }
}

/** The tab `by` places after the active one, going round. */
export function step(t: Tabs, by: number): Tabs {
  if (!t.active || t.open.length < 2) return t
  const n = t.open.length
  return show(t, t.open[(t.open.indexOf(t.active) + by + n) % n]!)
}

/** Put a tab at another place in the order. */
export function move(t: Tabs, id: string, to: number): Tabs {
  if (!t.open.includes(id)) return t
  const open = t.open.filter((o) => o !== id)
  open.splice(Math.max(0, to), 0, id)
  return { ...t, open }
}

/** Without the books that are gone from the library. */
export const only = (t: Tabs, has: (id: string) => boolean): Tabs =>
  t.open.filter((id) => !has(id)).reduce((now, id) => close(now, id), t)

/** What was saved, made whole: each tab once, and on screen only what has a tab. */
export function mend(saved: unknown): Tabs {
  const s = (saved ?? {}) as Partial<Tabs>
  const ids = (list: unknown) =>
    Array.isArray(list) ? [...new Set(list.filter((id): id is string => typeof id === 'string'))] : []
  const open = ids(s.open)
  if (!open.length) return NO_TABS
  const panes = ids(s.panes).filter((id) => open.includes(id)).slice(0, MOST_PANES)
  if (!panes.length) panes.push(open[0]!)
  return { open, panes, active: panes.includes(s.active!) ? s.active! : panes[0]! }
}

/** The tabs there is room for, and the rest. Those on screen always show, the active one before the others. */
export function fit(t: Tabs, room: number): { shown: string[]; rest: string[] } {
  const most = Math.max(1, room)
  if (t.open.length <= most) return { shown: t.open, rest: [] }
  const first = [...new Set([...(t.active ? [t.active] : []), ...t.panes, ...t.open])].slice(0, most)
  return { shown: t.open.filter((id) => first.includes(id)), rest: t.open.filter((id) => !first.includes(id)) }
}

/** The tabs of a group, without the books that are gone. */
export function openGroup(g: TabGroup, has: (id: string) => boolean): Tabs {
  return mend({ open: g.books.filter(has), panes: g.panes.filter(has), active: null })
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
/** Whether these tabs are just what the group holds. */
export const isGroup = (t: Tabs, g: TabGroup) => same(t.open, g.books) && same(t.panes, g.panes)

/** Where the books on screen go. `rows`: one under another, for a screen held upright. */
export interface Place {
  row: string
  column: string
}
export function places(count: number, rows: boolean): Place[] {
  const at = (row: string, column: string) => ({ row, column })
  if (count < 2) return [at('1', '1')]
  if (rows) return Array.from({ length: count }, (_, i) => at(`${i + 1}`, '1'))
  if (count === 2) return [at('1', '1'), at('1', '2')]
  // Three: the first is as tall as the two others together.
  if (count === 3) return [at('1 / span 2', '1'), at('1', '2'), at('2', '2')]
  return [at('1', '1'), at('1', '2'), at('2', '1'), at('2', '2')]
}
