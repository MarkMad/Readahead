import { settings, updateSettings } from '../settings/settings.svelte'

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

/** The app's own widget, the book that was last open. */
export const CONTINUE = 'continue'
export const widgetKey = (w: { plugin: string; id: string }) => `${w.plugin}/${w.id}`

export const isShown = (key: string) => (key === CONTINUE ? settings.showContinue : !settings.widgetsHidden.includes(key))

export function showWidget(key: string, on: boolean) {
  if (key === CONTINUE) return updateSettings({ showContinue: on })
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
  // Widgets of plugins that are off now keep their place in the list.
  updateSettings({ widgetOrder: [...next, ...settings.widgetOrder.filter((k) => !next.includes(k))] })
}

// ---- What was on them last, so the page does not jump at every start while the plugins get ready

const KEPT = 'plugin-widgets'
export type Kept = Record<string, { name: string; icon: string; view: WidgetView }>

export function keptWidgets(): Kept {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Kept
  } catch {
    return {}
  }
}
export function keepWidgets(change: (kept: Kept) => void) {
  const kept = keptWidgets()
  change(kept)
  try {
    localStorage.setItem(KEPT, JSON.stringify(kept))
  } catch {
    // No room: they come a moment later at the next start.
  }
}
