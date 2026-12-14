import { t } from '../i18n'
// Looking up selected words: web search (with a preview from Wikipedia) and translation, by the phone's own
// translator or a web one. Which of each is the reader's choice (Settings).
import { openLink } from '../platform/links'
import { settings } from '../settings/settings.svelte'

/** In an address, %s is the words, %l the language to translate into and %b the book's language. */
export interface Engine {
  id: string
  label: string
  url: string
}

export const SEARCH_ENGINES: Engine[] = [
  { id: 'google', label: 'Google', url: 'https://www.google.com/search?q=%s' },
  { id: 'duckduckgo', label: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  { id: 'bing', label: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  { id: 'yandex', label: 'Yandex', url: 'https://yandex.com/search/?text=%s' },
  { id: 'wikipedia', label: 'Wikipedia', url: 'https://%b.wikipedia.org/w/index.php?search=%s' },
  { id: 'wiktionary', label: 'Wiktionary', url: 'https://%b.wiktionary.org/w/index.php?search=%s' },
]

export const TRANSLATORS: Engine[] = [
  { id: 'google', label: 'Google', url: 'https://translate.google.com/?sl=auto&tl=%l&text=%s&op=translate' },
  { id: 'deepl', label: 'DeepL', url: 'https://www.deepl.com/translator#auto/%l/%s' },
  { id: 'yandex', label: 'Yandex', url: 'https://translate.yandex.com/?target_lang=%l&text=%s' },
]

export const LANGUAGES = [
  ['en', 'English'], ['ro', 'Română'], ['ru', 'Русский'], ['uk', 'Українська'], ['de', 'Deutsch'], ['fr', 'Français'],
  ['es', 'Español'], ['it', 'Italiano'], ['pt', 'Português'], ['pl', 'Polski'], ['nl', 'Nederlands'], ['tr', 'Türkçe'],
  ['zh', '中文'], ['ja', '日本語'], ['ko', '한국어'], ['ar', 'العربية'], ['hi', 'हिन्दी'],
] as const

/** An address the reader typed in can be used. */
export const usableAddress = (url: string) => /^https?:\/\/.+%s/i.test(url.trim())

/** "ru-RU" as "ru"; the device's language if there is none to go by. */
export function baseLanguage(tag?: unknown): string {
  const own = String(Array.isArray(tag) ? tag[0] : (tag ?? ''))
  const code = own.split(/[-_]/)[0]!.toLowerCase()
  return /^[a-z]{2,3}$/.test(code) ? code : navigator.language.split('-')[0]!.toLowerCase()
}

function address(url: string, words: string, bookLanguage: string): string {
  let text = encodeURIComponent(words)
  if (url.includes('deepl.com')) text = text.replaceAll('%2F', '%5C%2F') // a slash would end its text
  const to = settings.translateTo || baseLanguage()
  // The words go in last, so nothing in them is read as a placeholder.
  return url.trim().replaceAll('%l', to).replaceAll('%b', bookLanguage).replace('%s', () => text)
}

/** The search engines on offer, the reader's own included, with the usual one first. */
export function searchEngines(): Engine[] {
  const own = usableAddress(settings.searchCustom) ? [{ id: 'custom', label: t('look.myEngine'), url: settings.searchCustom }] : []
  return [...SEARCH_ENGINES, ...own].sort((a, b) => Number(b.id === settings.searchEngine) - Number(a.id === settings.searchEngine))
}

export const searchWith = (engine: Engine, words: string, bookLanguage: string) =>
  openLink(address(engine.url, words, bookLanguage))

export interface Preview {
  title: string
  text: string
  image?: string
  url: string
}

/** What Wikipedia, in the book's language, has about the words. */
export async function previews(words: string, language: string, signal: AbortSignal): Promise<Preview[]> {
  const query = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: words, gsrlimit: '5',
    prop: 'extracts|pageimages|info', exintro: '1', explaintext: '1', exsentences: '2', exlimit: '5',
    piprop: 'thumbnail', pithumbsize: '120', inprop: 'url',
  })
  const response = await fetch(`https://${language}.wikipedia.org/w/api.php?${query}`, { signal })
  if (!response.ok) throw new Error(t('look.answered', { status: response.status }))
  type Page = { index: number; title: string; extract?: string; fullurl: string; thumbnail?: { source: string } }
  const pages = Object.values(((await response.json()) as { query?: { pages: Record<string, Page> } }).query?.pages ?? {})
  return pages
    .sort((a, b) => a.index - b.index)
    .map((p) => ({ title: p.title, text: p.extract ?? '', image: p.thumbnail?.source, url: p.fullurl }))
}

interface TranslateBridge {
  /** The apps on the phone that take selected text, as a JSON list of {id, name}. */
  apps(): string
  /** False if there is no app to take it. */
  translate(text: string, app: string): boolean
}

/** Android only (MainActivity.kt). */
export const phoneTranslator = (window as unknown as { ReadaheadTranslate?: TranslateBridge }).ReadaheadTranslate

export function textApps(): { id: string; name: string }[] {
  return phoneTranslator ? JSON.parse(phoneTranslator.apps()) : []
}

export function translate(words: string, bookLanguage: string) {
  const text = words.slice(0, 5000)
  if (settings.translator === 'phone' && phoneTranslator?.translate(text, settings.translateApp)) return
  const own = settings.translator === 'custom' && usableAddress(settings.translateCustom)
  const url = own ? settings.translateCustom : (TRANSLATORS.find((t) => t.id === settings.translator) ?? TRANSLATORS[0]!).url
  openLink(address(url, text, bookLanguage))
}
