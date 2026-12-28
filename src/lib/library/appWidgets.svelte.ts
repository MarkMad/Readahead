import { t } from '../i18n'
import type { Key } from '../i18n/en'
import { iconOf, plugins, type Added } from '../plugins/plugins.svelte'
import { CONTINUE, inOrder, isShown, widgetKey, type WidgetView } from '../plugins/widgets'
import { listAllHighlights, type NoteEntry } from '../reader/highlights'
import { settings } from '../settings/settings.svelte'
import { daysOf, levels, plusDays, streaks, today, totalsOf, weekday, weeksOf, type Day } from '../stats/compute'
import { dayName, duration, number } from '../stats/format'
import type { Session } from '../stats/session'
import { listSessions, shownSessions } from '../stats/stats.svelte'
import type { IconName } from '../ui/Icon.svelte'
import type { Book } from './library'
import { currentBook, isFinished } from './libraryView'

// The app's own widgets at the top of the library, and the list of all of them with the plugins'. They are drawn as a
// plugin's are (WidgetCard.svelte).

/** Where a click on one can go. */
export interface Ways {
  open: (book: Book, at?: string) => void
  stats: () => void
}
export interface AppView extends Omit<WidgetView, 'bars'> {
  /** `tip`: what is said under the pointer, in place of the label and the value. */
  bars: { value: number; label: string; tip?: string }[]
  /** A year of weeks of days, of which the last ones are shown that fit. Each day is 0 to 4 for how much was read on
   *  it, or null if it is still to come. */
  weeks?: (number | null)[][]
}
interface AppWidget {
  key: string
  name: Key
  /** What it shows, for the list to pick from. */
  about: Key
  icon: IconName
  /** Its color; the theme's accent if left out. */
  hue?: string
  /** It shows reading statistics, so it goes when the reader hides those. */
  stats?: boolean
  /** null: it has nothing to show. */
  view: (books: Book[]) => AppView | null
  /** What a click does: `at` is what the view gave for it. */
  run: (at: number, books: Book[], go: Ways) => void
}

let sessions = $state.raw<Session[]>([])
let notes = $state.raw<NoteEntry[]>([])
let thisDay = $state(today())
/** How many times the reader asked for another, by widget. */
const turns = $state<Record<string, number>>({})

const byDay = $derived(daysOf(shownSessions(sessions)))
const read = (day: string) => byDay.get(day)?.seconds ?? 0
const daysBack = (n: number) => Array.from({ length: n }, (_, i) => plusDays(thisDay, i - n + 1))

/** Read again what the ones on show need, and those with these keys. */
export async function loadWidgets(also: string[] = []) {
  thisDay = today()
  const wanted = APP_WIDGETS.filter((w) => isShown(w.key) || also.includes(w.key))
  try {
    await Promise.all([
      settings.statsShown && wanted.some((w) => w.stats) && listSessions().then((s) => (sessions = s)),
      wanted.some((w) => w.key === 'quote') && listAllHighlights().then((n) => (notes = n)),
    ])
  } catch (e) {
    console.error('Could not read what the widgets show', e)
  }
}

/** Another one of a list each day, or when asked for. */
function pick<T>(key: string, list: T[]): T | undefined {
  const day = Date.parse(thisDay) / 86_400_000
  return list[(day * 7919 + (turns[key] ?? 0)) % list.length]
}
const another = (key: string) => (turns[key] = (turns[key] ?? 0) + 1)
const againButton = (more: boolean) => (more ? [{ name: t('chip.another'), icon: 'refresh', run: 1 }] : [])

const EMPTY: AppView = { book: null, icon: '', label: '', title: '', text: '', progress: null, stats: [], bars: [], buttons: [], open: null }

const quotes = (books: Book[]) => {
  const here = new Set(books.map((b) => b.id))
  return notes.filter((n) => here.has(n.bookId) && n.text.trim().length > 20)
}
const unread = (books: Book[]) => books.filter((b) => !b.lastReadAt && !isFinished(b))

const APP_WIDGETS: AppWidget[] = [
  {
    key: CONTINUE, name: 'lib.continueReading', about: 'chip.continueAbout', icon: 'play',
    view: (books) => {
      const book = currentBook(books)
      return book ? { ...EMPTY, book: book.id, title: book.title, progress: book.progress, buttons: [{ name: t('page.continue'), icon: 'play', run: 0 }] } : null
    },
    run: (_, books, go) => go.open(currentBook(books)!),
  },
  {
    key: 'today', name: 'chip.today', about: 'chip.todayAbout', icon: 'stats', hue: '#338ced', stats: true,
    view: () => {
      if (!sessions.length) return null
      const week = daysBack(7)
      return {
        ...EMPTY,
        title: duration(read(thisDay)),
        text: t('chip.week', { time: duration(week.reduce((sum, d) => sum + read(d), 0)) }),
        bars: week.map((d) => ({ value: Math.round(read(d) / 60), label: dayName(weekday(d)), tip: `${dayName(weekday(d))}: ${duration(read(d))}` })),
        open: 0,
      }
    },
    run: (_, __, go) => go.stats(),
  },
  {
    key: 'streak', name: 'chip.streak', about: 'chip.streakAbout', icon: 'star', hue: '#e76624', stats: true,
    view: () => {
      const { now, longest } = streaks(byDay, thisDay)
      if (!longest) return null
      const waiting = now > 0 && streaks(new Map([...byDay].filter(([d]) => d === thisDay)), thisDay).now === 0
      return {
        ...EMPTY,
        title: `${number(now)} ${t('stats.streak', { n: now })}`,
        text: waiting ? t('chip.keep') : t('chip.longest', { n: number(longest) }),
        open: 0,
      }
    },
    run: (_, __, go) => go.stats(),
  },
  {
    key: 'year', name: 'chip.year', about: 'chip.yearAbout', icon: 'grid', hue: '#0aac23', stats: true,
    view: () => {
      const from = plusDays(thisDay, -364)
      const days = [...byDay.values()].filter((d: Day) => d.day >= from)
      if (!days.length) return null
      const level = levels(days.map((d) => d.seconds))
      return {
        ...EMPTY,
        title: duration(days.reduce((sum, d) => sum + d.seconds, 0)),
        text: `${number(days.length)} ${t('stats.days', { n: days.length })}`,
        weeks: weeksOf(from, thisDay).map((week) => week.map((d) => (d ? level(read(d)) : null))),
        open: 0,
      }
    },
    run: (_, __, go) => go.stats(),
  },
  {
    key: 'quote', name: 'chip.quote', about: 'chip.quoteAbout', icon: 'marker',
    view: (books) => {
      const all = quotes(books)
      const note = pick('quote', all)
      if (!note) return null
      return { ...EMPTY, book: note.bookId, label: books.find((b) => b.id === note.bookId)!.title, text: note.text.trim(), buttons: againButton(all.length > 1), open: 0 }
    },
    run: (at, books, go) => {
      if (at === 1) return void another('quote')
      const note = pick('quote', quotes(books))
      const book = note && books.find((b) => b.id === note.bookId)
      if (book) go.open(book, note.cfi)
    },
  },
  {
    key: 'next', name: 'chip.next', about: 'chip.nextAbout', icon: 'book',
    view: (books) => {
      const all = unread(books)
      const book = pick('next', all)
      return book ? { ...EMPTY, book: book.id, title: book.title, text: book.author, buttons: againButton(all.length > 1) } : null
    },
    run: () => void another('next'),
  },
]

export interface HomeWidget {
  key: string
  name: string
  /** The plugin it is from, or what the app's own shows. */
  note: string
  icon: IconName
  app?: AppWidget
  added?: Added
}

/** Every widget there is for the library's page, in the reader's order. */
export const allWidgets = (): HomeWidget[] =>
  inOrder(
    [
      ...APP_WIDGETS.filter((w) => !w.stats || settings.statsShown).map((app) => ({ key: app.key, name: t(app.name), note: t(app.about), icon: app.icon, app })),
      ...plugins.widgets.map((added) => ({ key: widgetKey(added), name: added.name, note: added.from, icon: iconOf(added), added })),
    ],
    (w: HomeWidget) => w.key,
  )

/** What is on one now, or null if it has nothing to show. */
export const viewOf = (w: HomeWidget, books: Book[]): AppView | null =>
  w.added ? (plugins.views[w.key] ?? null) : w.app!.view(books)

/** The ones to show now. */
export const homeWidgets = (books: Book[]) =>
  allWidgets().filter((w) => isShown(w.key)).map((w) => ({ ...w, view: viewOf(w, books) })).filter((w): w is HomeWidget & { view: AppView } => !!w.view)
