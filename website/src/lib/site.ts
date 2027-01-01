import config from '../../site.config.mjs'
import en from '../i18n/en.json'
import ru from '../i18n/ru.json'
import ro from '../i18n/ro.json'
import fr from '../i18n/fr.json'
import { TOYS, type Toy } from './toys'
import { TOOL_PAGES, type ToolPage } from './tools'

export const LANGS = ['en', 'ru', 'ro', 'fr'] as const
export type Lang = (typeof LANGS)[number]
export const LANG_NAMES: Record<Lang, string> = { en: 'English', ru: 'Русский', ro: 'Română', fr: 'Français' }

// The addresses, all from site.config.mjs.
/** The site's address, ending in a slash. */
export const ORIGIN = config.url.replace(/\/?$/, '/')
export const REPO = `https://github.com/${config.repo}`
export const RELEASES_API = `https://api.github.com/repos/${config.repo}/releases/latest`
export const WEB_APP = config.webApp
export const PLUGINS_SITE = config.plugins
export const GOOGLE_SITE_VERIFICATION = config.googleSiteVerification

const PLACEHOLDERS: Record<string, string> = {
  site: ORIGIN.replace(/\/$/, ''),
  repo: REPO,
  issues: `${REPO}/issues`,
  sponsor: config.sponsor,
  webApp: config.webApp,
  plugins: config.plugins,
}
/** Fills in {{site}}, {{repo}} and the rest in text from src/i18n and src/fragments. */
export const fill = (text: string) =>
  text.replace(/\{\{(\w+)\}\}/g, (all, name) => {
    if (!(name in PLACEHOLDERS)) throw new Error(`Unknown placeholder ${all}`)
    return PLACEHOLDERS[name]
  })
const fillAll = <T>(value: T): T => JSON.parse(fill(JSON.stringify(value)))

const STRINGS = { en: fillAll(en), ru: fillAll(ru), ro: fillAll(ro), fr: fillAll(fr) }
export type Strings = typeof en
export const strings = (lang: Lang): Strings => STRINGS[lang] as Strings

/** A page about one thing the app does, for people who search for that (src/pages/[lang]/[guide].astro). Its address
 *  says what it is about, in English in every language. Its picture is in public/shots. */
/** The front page's sections that are linked to: tabs in the header, and on a phone a line under the headline. */
export const SECTIONS = ['formats', 'reading', 'notes', 'sync', 'plugins', 'faq', 'changes'] as const

export const GUIDES = [
  { id: 'character-tracker', shot: [1600, 900] },
  { id: 'tabs-split-view', shot: [1600, 800] },
  { id: 'infinite-canvas', shot: [1600, 900] },
  { id: 'save-web-articles', shot: [1600, 800] },
  { id: 'koreader-sync', shot: [1100, 550] },
  { id: 'pdf-to-epub', shot: [1600, 950] },
  { id: 'read-aloud', shot: [1600, 896] },
  { id: 'readahead-readest-calibre', shot: null },
] as const
export type Guide = (typeof GUIDES)[number]['id']

/** The pages each language has, and the file each is served as. */
export type Page = 'index' | 'themes' | 'privacy' | 'terms' | 'whats-new' | Guide | Toy | ToolPage
export const PAGES: Page[] = ['index', ...GUIDES.map((g) => g.id), ...TOOL_PAGES, ...TOYS, 'themes', 'whats-new', 'privacy', 'terms']
export const file = (page: Page) => (page === 'index' ? '' : `${page}.html`)

/** For pages built once per language: src/pages/[lang]/... */
export const langPaths = () => LANGS.map((lang) => ({ params: { lang } }))
