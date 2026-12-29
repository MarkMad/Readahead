import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { settings, updateSettings } from '../settings/settings.svelte'
import type { Session } from './session'

/** Every session kept, oldest first (src-tauri/src/stats.rs). */
export const listSessions = () => invoke<Session[]>('list_sessions')

/** Said to every window when sessions were added, changed or deleted. */
export const CHANGED = 'stats-changed'
const changed = () => void emit(CHANGED).catch(console.error)

export async function saveSession(session: Session): Promise<boolean> {
  const there = await invoke<boolean>('save_session', { session })
  if (there) changed()
  return there
}
export async function deleteSessions(ids: string[]) {
  await invoke('delete_sessions', { ids })
  changed()
}
export async function clearSessions() {
  await invoke('clear_sessions')
  changed()
}

export const statsSync = () => invoke<boolean>('stats_syncs')
export const setStatsSync = (on: boolean) => invoke('set_stats_sync', { on })

/** Without the books the reader hides: they are not shown, exported, or given to plugins. */
export const shownSessions = (all: Session[]) => all.filter((s) => !settings.statsHiddenBooks.includes(s.bookId))
export function hideBook(id: string, hidden: boolean) {
  const others = settings.statsHiddenBooks.filter((b) => b !== id)
  updateSettings({ statsHiddenBooks: hidden ? [...others, id] : others })
}

/** The parts of the page, in order. */
export const CARDS = ['totals', 'calendar', 'clock', 'pace', 'books', 'lengths', 'records', 'log'] as const
export type Card = (typeof CARDS)[number]
export function showCard(card: Card, on: boolean) {
  const others = settings.statsCardsHidden.filter((c) => c !== card)
  updateSettings({ statsCardsHidden: on ? others : [...others, card] })
}
