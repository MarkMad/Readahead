// The text of each page, as HTML, one folder per language (src/fragments/<lang>/<page>.html).
import { fill, type Guide, type Lang } from './site'

const files = import.meta.glob<string>('../fragments/*/*.html', { query: '?raw', import: 'default', eager: true })

export const fragment = (lang: Lang, page: 'home' | 'privacy' | 'terms' | Guide) => {
  const html = files[`../fragments/${lang}/${page}.html`]
  if (html === undefined) throw new Error(`No fragment ${lang}/${page}.html`)
  return fill(html)
}
