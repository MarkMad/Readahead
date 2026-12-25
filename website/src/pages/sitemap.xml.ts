// The sitemap, with every page in every language and its translations, at the address in site.config.mjs.
import { LANGS, ORIGIN, PAGES, file, type Page } from '../lib/site'

const PRIORITY: Partial<Record<Page, [string, string]>> = { index: ['weekly', '1.0'], 'whats-new': ['weekly', '0.6'], privacy: ['yearly', '0.2'], terms: ['yearly', '0.2'] }
const GUIDE = ['monthly', '0.8']

export function GET() {
  const urls = PAGES.flatMap((page) =>
    LANGS.map((lang) => {
      const alternates = LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${ORIGIN}${l}/${file(page)}"/>`).join('')
      const [freq, priority] = PRIORITY[page] ?? GUIDE
      return `  <url><loc>${ORIGIN}${lang}/${file(page)}</loc>${alternates}<changefreq>${freq}</changefreq><priority>${priority}</priority></url>`
    }),
  )
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } })
}
