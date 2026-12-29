import { settings, updateSettings } from '../settings/settings.svelte'
import { keeper } from './kept'

/** What a plugin's widget shows on the library's page (WidgetCard.svelte draws it). */
export interface WidgetView {
  /** The book it is about: its cover is shown, and it opens on a click if nothing else does. */
  book: string | null
  icon: string
  /** The small line on top. */
  label: string
  title: string
  text: string
  /** 0..1 */
  progress: number | null
  stats: { value: string; label: string }[]
  bars: { value: number; label: string }[]
  buttons: { name: string; icon: string; run: number | null }[]
  /** What a click on it does: the number the plugin's side has for it. */
  open: number | null
}

/** The app's first widget, the book that was last open. The others are in library/appWidgets.svelte.ts. */
export const CONTINUE = 'continue'
/** The app's own that wait in the list until the reader adds them; every other widget is there until hidden. */
const WAITING = ['streak', 'year', 'quote', 'next']
export const widgetKey = (w: { plugin: string; id: string }) => `${w.plugin}/${w.id}`

export const isShown = (key: string) => (key === CONTINUE ? settings.showContinue : WAITING.includes(key) ? settings.widgetsAdded.includes(key) : !settings.widgetsHidden.includes(key))

export function showWidget(key: string, on: boolean) {
  if (key === CONTINUE) return updateSettings({ showContinue: on })
  if (WAITING.includes(key)) {
    const added = settings.widgetsAdded.filter((k) => k !== key)
    return updateSettings({ widgetsAdded: on ? [...added, key] : added })
  }
  const others = settings.widgetsHidden.filter((k) => k !== key)
  updateSettings({ widgetsHidden: on ? others : [...others, key] })
}

/** The widgets in the reader's order; the ones not placed yet come last. */
export function inOrder<T>(all: T[], key: (w: T) => string): T[] {
  const at = (w: T) => {
    const i = settings.widgetOrder.indexOf(key(w))
    return i < 0 ? settings.widgetOrder.length : i
  }
  return [...all].sort((a, b) => at(a) - at(b))
}

/** Move a widget one place up (-1) or down (1) among `keys`, all of them as they are now. */
export function moveWidget(keys: string[], key: string, by: -1 | 1) {
  const next = [...keys]
  const from = next.indexOf(key)
  const to = from + by
  if (from < 0 || to < 0 || to >= next.length) return
  next.splice(to, 0, ...next.splice(from, 1))
  orderWidgets(next)
  // Where they have places in the grid, the two change them.
  const other = keys[to]!
  const swapped = Object.entries(settings.widgetSpots).map(([columns, at]) => [columns, at[key] && at[other] ? { ...at, [key]: at[other], [other]: at[key] } : at])
  updateSettings({ widgetSpots: Object.fromEntries(swapped) })
}

/** Put `keys` first, in this order. */
export function orderWidgets(keys: string[]) {
  // Widgets of plugins that are off now keep their place in the list.
  updateSettings({ widgetOrder: [...keys, ...settings.widgetOrder.filter((k) => !keys.includes(k))] })
}

// ---- Their places in the grid (library/widgetPlaces.ts), for each number of columns they were put in order for

/** The ones for a grid of so many columns, or the next narrower one there are any for. */
export function spotsFor(columns: number): Record<string, [number, number]> {
  const fitting = Object.keys(settings.widgetSpots).map(Number).filter((n) => n <= columns)
  return fitting.length ? settings.widgetSpots[Math.max(...fitting)]! : {}
}
/** Those of widgets that are not on show now are kept. */
export const placeWidgets = (columns: number, at: Record<string, [number, number]>) =>
  updateSettings({ widgetSpots: { ...settings.widgetSpots, [columns]: { ...spotsFor(columns), ...at } } })

/** All there is to widgets as it is now: what is called later puts it back. */
export function rememberWidgets(): () => void {
  const { showContinue, widgetOrder, widgetsHidden, widgetsAdded, widgetSizes, widgetSpots, widgetsPacked } = settings
  const was = JSON.stringify({ showContinue, widgetOrder, widgetsHidden, widgetsAdded, widgetSizes, widgetSpots, widgetsPacked })
  return () => updateSettings(JSON.parse(was))
}

// ---- Their size, in columns and rows of the grid they are in

export type Size = [columns: number, rows: number]
export const LEAST_COLUMNS = 2
export const MOST_ROWS = 3
const USUAL: Size = [4, 1]
export const sizeOf = (key: string): Size => settings.widgetSizes[key] ?? USUAL
export const resizeWidget = (key: string, size: Size) => updateSettings({ widgetSizes: { ...settings.widgetSizes, [key]: size } })
/** The ones to choose by name; any other comes from dragging the corner. */
export const SIZES = [
  { name: 'arrange.small', size: [2, 1] },
  { name: 'arrange.medium', size: USUAL },
  { name: 'arrange.large', size: [4, 2] },
  { name: 'arrange.wide', size: [8, 2] },
] as const

// ---- What was on them last, so the page does not jump at every start while the plugins get ready

const kept = keeper<{ name: string; icon: string; view: WidgetView }>('plugin-widgets')
export const keptWidgets = kept.read
export const keepWidgets = kept.change
export const keepWidgetsOf = kept.onlyOf
