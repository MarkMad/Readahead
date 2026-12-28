// The sitemap, with every page (including those of each translation language, OCR language and PDF tool) in every language.
import { LANGS, ORIGIN, PAGES } from '../lib/site'
import { PDF_TOOL_PAGES } from '../lib/pdfTools'
import { OCR_LANG_PAGES, TRANSLATE_LANG_PAGES } from '../lib/toolLanguages'

const PRIORITY: Record<string, [string, string]> = {
  index: ['weekly', '1.0'],
  tools: ['weekly', '0.9'],
  'tools/pdf-to-epub': ['weekly', '0.9'],
  'tools/translate-epub': ['weekly', '0.9'],
  'tools/edit-epub': ['weekly', '0.9'],
  'tools/pdf-tools': ['weekly', '0.9'],
  themes: ['monthly', '0.7'],
  'whats-new': ['weekly', '0.6'],
  privacy: ['yearly', '0.2'],
  terms: ['yearly', '0.2'],
}
const GUIDE: [string, string] = ['monthly', '0.8']
const LANG_TOOL: [string, string] = ['monthly', '0.7']

const ALL_PAGES: string[] = [...PAGES, ...TRANSLATE_LANG_PAGES, ...OCR_LANG_PAGES, ...PDF_TOOL_PAGES]
const htmlOf = (page: string) => (page === 'index' ? '' : `${page}.html`)

export function GET() {
  const urls = ALL_PAGES.flatMap((page) =>
    LANGS.map((lang) => {
      const target = htmlOf(page)
      const alternates = LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${ORIGIN}${l}/${target}"/>`).join('')
      const isLangSub = page.startsWith('tools/translate-epub/') || page.startsWith('tools/pdf-to-epub/')
      const [freq, priority] = PRIORITY[page] ?? (page.startsWith('tools/pdf-tools/') ? GUIDE : isLangSub ? LANG_TOOL : GUIDE)
      return `  <url><loc>${ORIGIN}${lang}/${target}</loc>${alternates}<changefreq>${freq}</changefreq><priority>${priority}</priority></url>`
    }),
  )
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } })
}
