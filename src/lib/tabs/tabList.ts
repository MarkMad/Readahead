/**
 * Which books have a tab, and where on the screen: in one pane, or in up to four side by side. Each pane has tabs of its
 * own and shows one of them. A book has one tab at most, so a tab is known by its book's id. Nothing here changes what it
 * is given.
 */
export interface Pane {
  /** Its tabs, in order. */
  open: string[]
  /** The one that shows. */
  shown: string
}
export interface Tabs {
  panes: Pane[]
  /** The shown tab of the pane in use: the one the bar, the keys and the next book opened are for. */
  active: string | null
}

/** Books kept together under a name, as they were side by side. */
export interface TabGroup {
  id: string
  name: string
  panes: Pane[]
}

export const MOST_PANES = 4
export const NO_TABS: Tabs = { panes: [], active: null }

/** Every open tab, pane after pane. */
export const openIn = (t: Pick<Tabs, 'panes'>) => t.panes.flatMap((p) => p.open)
/** The ones on screen. */
export const shownIn = (t: Pick<Tabs, 'panes'>) => t.panes.map((p) => p.shown)
/** The pane a book's tab is in, or -1. */
export const paneOf = (t: Tabs, id: string | null) => t.panes.findIndex((p) => p.open.includes(id!))

const put = (list: string[], at: number, id: string) => [...list.slice(0, at), id, ...list.slice(at)]
const setPane = (panes: Pane[], i: number, pane: Pane) => panes.map((p, n) => (n === i ? pane : p))

/** A pane without a tab. The next tab shows in its place (after the last, the one before); without any the pane is empty. */
function without(p: Pane, id: string): Pane {
  const open = p.open.filter((o) => o !== id)
  return { open, shown: p.shown === id ? (open[Math.min(p.open.indexOf(id), open.length - 1)] ?? '') : p.shown }
}
/** Without the empty panes. If the active one is no longer on screen, the pane at `near` is the one in use. */
function settle(panes: Pane[], active: string | null, near: number): Tabs {
  const left = panes.filter((p) => p.open.length)
  if (!left.length) return NO_TABS
  if (left.some((p) => p.shown === active)) return { panes: left, active }
  const at = panes.slice(0, near).filter((p) => p.open.length).length
  return { panes: left, active: left[Math.min(at, left.length - 1)]!.shown }
}

/** Show a book. Its tab is where it is; without one it gets one in the pane in use, next to the tab that shows there. */
export function show(t: Tabs, id: string): Tabs {
  const at = paneOf(t, id)
  if (at >= 0) return { panes: setPane(t.panes, at, { ...t.panes[at]!, shown: id }), active: id }
  if (!t.panes.length) return { panes: [{ open: [id], shown: id }], active: id }
  const here = Math.max(0, paneOf(t, t.active))
  const p = t.panes[here]!
  return { panes: setPane(t.panes, here, { open: put(p.open, p.open.indexOf(p.shown) + 1, id), shown: id }), active: id }
}

/** Show a book in a pane of its own before or after pane `at`, taking its tab along. As it was, if there is no room. */
export function split(t: Tabs, id: string, at: number, after = true): Tabs {
  const from = paneOf(t, id)
  const alone = from >= 0 && t.panes[from]!.open.length === 1
  if (!t.panes[at] || (alone && from === at) || (!alone && t.panes.length >= MOST_PANES)) return t
  const panes = t.panes.map((p) => without(p, id))
  panes.splice(at + (after ? 1 : 0), 0, { open: [id], shown: id })
  return settle(panes, id, 0)
}
/** Show a book beside the one in use. With no room for another, or beside it already, it only shows. */
export function showBeside(t: Tabs, id: string): Tabs {
  if (t.panes[paneOf(t, id)]?.open.length === 1) return show(t, id)
  const beside = split(t, id, paneOf(t, t.active))
  return beside === t ? show(t, id) : beside
}

/** Put a tab at a place in a pane's order. Coming from another pane, it shows in the new one. */
export function move(t: Tabs, id: string, to: number, at: number): Tabs {
  const from = paneOf(t, id)
  if (from < 0 || !t.panes[to]) return t
  const place = Math.max(0, at)
  if (from === to) {
    const p = t.panes[to]!
    return { ...t, panes: setPane(t.panes, to, { ...p, open: put(p.open.filter((o) => o !== id), place, id) }) }
  }
  const panes = t.panes.map((p, i) => (i === to ? { open: put(p.open, place, id), shown: id } : without(p, id)))
  return settle(panes, id, to)
}

/** Take a pane away; its tabs go to the end of the one before it (the first: before those of the next). */
export function join(t: Tabs, at: number): Tabs {
  const gone = t.panes[at]
  if (!gone || t.panes.length < 2) return t
  const to = at ? at - 1 : 1
  const p = t.panes[to]!
  const panes = setPane(t.panes, to, { ...p, open: at ? [...p.open, ...gone.open] : [...gone.open, ...p.open] })
  return settle(setPane(panes, at, { open: [], shown: '' }), t.active, to)
}

/** Only this book on screen, with every tab in one pane. */
export const showAlone = (t: Tabs, id: string): Tabs => show({ panes: t.panes.length ? [{ open: openIn(t), shown: t.panes[0]!.shown }] : [], active: t.panes[0]?.shown ?? null }, id)

/** Close a tab. A pane goes with its last one. */
export function close(t: Tabs, id: string): Tabs {
  const at = paneOf(t, id)
  if (at < 0) return t
  const panes = setPane(t.panes, at, without(t.panes[at]!, id))
  return settle(panes, t.active, at)
}

/** The tab `by` places after the active one in its pane, going round. Alone in its pane, the next pane. */
export function step(t: Tabs, by: number): Tabs {
  const at = paneOf(t, t.active)
  if (at < 0) return t
  const round = (list: string[], now: number) => list[(now + by + list.length) % list.length]!
  const { open, shown } = t.panes[at]!
  return open.length > 1 ? show(t, round(open, open.indexOf(shown))) : { ...t, active: round(shownIn(t), at) }
}

/** Without the books that are gone from the library. */
export const only = (t: Tabs, has: (id: string) => boolean): Tabs =>
  openIn(t).filter((id) => !has(id)).reduce((now, id) => close(now, id), t)

/** What was saved, made whole: each tab once, no pane without tabs, and in each one that shows. */
export function mend(saved: unknown): Tabs {
  const s = (saved ?? {}) as { panes?: unknown; open?: unknown; active?: unknown }
  const words = (list: unknown) => (Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [])
  let from: Partial<Pane>[] = Array.isArray(s.panes) ? s.panes.filter((p) => p && typeof p === 'object') : []
  // Before each pane had its own tabs: one list, and those of it on screen.
  if (words(s.open).length) {
    const shown = words(s.panes)
    from = shown.length ? shown.map((id, i) => ({ open: i ? [id] : words(s.open).filter((o) => o === id || !shown.includes(o)), shown: id })) : [{ open: words(s.open) }]
  }
  const seen = new Set<string>()
  const panes: Pane[] = []
  for (const p of from) {
    const open = words(p.open).filter((id) => !seen.has(id) && seen.add(id))
    if (!open.length) continue
    if (panes.length < MOST_PANES) panes.push({ open, shown: open.includes(p.shown!) ? p.shown! : open[0]! })
    else panes[MOST_PANES - 1]!.open.push(...open)
  }
  return settle(panes, typeof s.active === 'string' ? s.active : null, 0)
}

/** The tabs of a pane there is room for, and the rest. The one that shows is always among them. */
export function fit(open: string[], shown: string | null, room: number): { shown: string[]; rest: string[] } {
  const first = [...new Set([...(shown && open.includes(shown) ? [shown] : []), ...open])].slice(0, Math.max(1, room))
  return { shown: open.filter((id) => first.includes(id)), rest: open.filter((id) => !first.includes(id)) }
}

/** The tabs of a group, without the books that are gone. */
export const openGroup = (g: TabGroup, has: (id: string) => boolean): Tabs => only(mend({ panes: g.panes }), has)

/** Whether these tabs are just what the group holds. */
export const isGroup = (t: Tabs, g: TabGroup) =>
  t.panes.length === g.panes.length &&
  t.panes.every((p, i) => p.shown === g.panes[i]!.shown && p.open.join('\n') === g.panes[i]!.open.join('\n'))

/** Where the panes go. `rows`: one under another, for a screen held upright. */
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

/** The same as parts of the whole, from 0 to 1. `sizes`: what the first of two gets. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}
export function boxes(count: number, rows: boolean, sizes: { x: number; y: number }): Box[] {
  const part = (place: string, n: number, first: number) => {
    if (place.includes('span')) return [0, 1] as const
    const i = Number(place) - 1
    if (n === 1) return [0, 1] as const
    return n === 2 ? ([i ? first : 0, i ? 1 - first : first] as const) : ([i / n, 1 / n] as const)
  }
  return places(count, rows).map((p) => {
    const [x, width] = part(p.column, rows || count < 2 ? 1 : 2, sizes.x)
    const [y, height] = part(p.row, rows ? Math.max(1, count) : count > 2 ? 2 : 1, sizes.y)
    return { x, y, width, height }
  })
}
