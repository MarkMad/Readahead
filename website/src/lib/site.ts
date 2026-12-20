import en from '../i18n/en.json'
import ru from '../i18n/ru.json'
import ro from '../i18n/ro.json'
import fr from '../i18n/fr.json'

export const LANGS = ['en', 'ru', 'ro', 'fr'] as const
export type Lang = (typeof LANGS)[number]
export const LANG_NAMES: Record<Lang, string> = { en: 'English', ru: 'Русский', ro: 'Română', fr: 'Français' }

const STRINGS = { en, ru, ro, fr }
export type Strings = typeof en
export const strings = (lang: Lang): Strings => STRINGS[lang] as Strings

export const ORIGIN = 'https://timurcravtov.github.io/Readahead/'
export const REPO = 'https://github.com/TimurCravtov/Readahead'
export const WEB_APP = 'https://readahead.someshelf.com'

/** The pages each language has, and the file each is served as. */
export type Page = 'index' | 'privacy' | 'terms' | 'whats-new'
export const file = (page: Page) => (page === 'index' ? '' : `${page}.html`)

/** For pages built once per language: src/pages/[lang]/... */
export const langPaths = () => LANGS.map((lang) => ({ params: { lang } }))
