/**
 * The app's words in the reader's language: English, Russian, Romanian, French or Spanish, as the device is set, unless the
 * reader picked one in Settings. The language is chosen once, when the app starts; picking another reloads the page.
 *
 * `t('library.markRead')` gives the words; `{name}` in them is filled from the second argument. An entry with forms for
 * numbers (`{ one, few, many, other }`) picks one by `n`, with the rules of the language ("1 книга", "3 книги", "5 книг").
 */
import en, { type Key, type Messages, type Plural } from './en'
import ru from './ru'
import ro from './ro'
import fr from './fr'
import es from './es'

export type Lang = 'en' | 'ru' | 'ro' | 'fr' | 'es'
/** The languages, each named in itself, for the picker in Settings. */
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'ru', name: 'Русский' },
  { id: 'ro', name: 'Română' },
  { id: 'fr', name: 'Français' },
  { id: 'es', name: 'Español' },
]

const DICTS: Record<Lang, Messages> = { en, ru, ro, fr, es }
const STORE = 'readahead.language'

/** The language the reader picked in Settings, or null to follow the device. */
export const chosenLang = (): Lang | null => {
  const saved = localStorage.getItem(STORE)
  return saved && saved in DICTS ? (saved as Lang) : null
}

/** The device's first language that the app speaks, or English. */
export function deviceLang(): Lang {
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const code = tag.split('-')[0]!.toLowerCase()
    if (code in DICTS) return code as Lang
    if (code === 'mo') return 'ro' // the old code for Moldovan
  }
  return 'en'
}

export const lang: Lang = chosenLang() ?? deviceLang()
/** For Intl: dates, numbers, sorting. */
export const locale = lang
document.documentElement.lang = lang

const REOPEN = 'readahead.reopen-settings'

/** Pick a language, or null for the device's, and start again in it, on the Settings page it was picked on. */
export function setLang(next: Lang | null) {
  if (next) localStorage.setItem(STORE, next)
  else localStorage.removeItem(STORE)
  restart()
}

/** Start the app again, on the Settings page. */
export function restart() {
  sessionStorage.setItem(REOPEN, '1')
  location.reload()
}

/** Whether the app has just started again from Settings (`restart`), so it opens Settings again. Asked once. */
export function reopenSettings(): boolean {
  const again = sessionStorage.getItem(REOPEN) === '1'
  sessionStorage.removeItem(REOPEN)
  return again
}

const dict = DICTS[lang]
const plurals = new Intl.PluralRules(lang)

export function t(key: Key, vars?: Record<string, string | number>): string {
  const entry = (dict[key] ?? en[key]) as string | Plural
  let text: string
  if (typeof entry === 'string') text = entry
  else {
    const n = Number(vars?.n ?? 0)
    text = entry[plurals.select(n) as keyof Plural] ?? entry.other
  }
  return vars ? text.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name]) : all)) : text
}
