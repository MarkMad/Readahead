import { t } from '../i18n'
import type { Book } from '../library/library'
import { isFinished } from '../library/libraryView'

interface Bridge {
  set(minutes: number): void
  clear(): void
  say(title: string): void
  allowed(): boolean
  ask(): void
  openSettings(): void
}

/** The daily reading reminder (Reminder.kt). Only Android has it. */
export const bridge = (window as unknown as { ReadaheadReminder?: Bridge }).ReadaheadReminder

export interface Reminder {
  on: boolean
  /** "HH:MM", 24-hour. */
  time: string
}

const KEY = 'readahead.reminder'
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function loadReminder(): Reminder {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Reminder>
    return { on: saved.on === true, time: TIME.test(saved.time ?? '') ? saved.time! : '20:00' }
  } catch {
    return { on: false, time: '20:00' }
  }
}

function apply({ on, time }: Reminder) {
  if (!on) return bridge?.clear()
  const [hours, minutes] = time.split(':').map(Number)
  bridge?.set(hours * 60 + minutes)
}

export function saveReminder(reminder: Reminder) {
  localStorage.setItem(KEY, JSON.stringify(reminder))
  apply(reminder)
}

/** Name the book being read in the next reminder. */
export function remindAbout(book: Pick<Book, 'title' | 'progress'> | undefined) {
  bridge?.say(book && !isFinished(book as Book) ? t('rem.continue', { title: book.title }) : t('rem.timeToRead'))
}

// Set the alarm again on every start: Android drops it when the app is force-stopped.
apply(loadReminder())
