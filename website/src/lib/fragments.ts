// The text of each page, as HTML, one folder per language (src/fragments/<lang>/<page>.html).
import { fill, type Guide, type Lang } from './site'

const files = import.meta.glob<string>('../fragments/*/*.html', { query: '?raw', import: 'default', eager: true })

export const fragment = (lang: Lang, page: 'home' | 'privacy' | 'terms' | Guide) => {
  const html = files[`../fragments/${lang}/${page}.html`]
  if (html === undefined) throw new Error(`No fragment ${lang}/${page}.html`)
  return fill(html)
}

const words = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

/** The questions at the end of a page, as search engines read them (schema.org's FAQPage). None if it has no questions. */
export function questions(html: string): object[] {
  const found = [...html.matchAll(/<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)]
  if (!found.length) return []
  return [{
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: found.map(([, name, text]) => ({ '@type': 'Question', name: words(name!), acceptedAnswer: { '@type': 'Answer', text: words(text!) } })),
  }]
}
