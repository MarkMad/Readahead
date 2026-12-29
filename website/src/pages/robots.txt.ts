// Allows all search crawlers and points directly to the generated sitemap.
import { ORIGIN } from '../lib/site'

export function GET() {
  const body = `User-agent: *
Allow: /

Sitemap: ${ORIGIN}sitemap.xml
`
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
