import { defineConfig } from 'astro/config'
import site from './site.config.mjs'

// The address comes from site.config.mjs: its origin is `site`, its folder (if any) is `base`. The dev server serves
// the site at the root (http://localhost:4321/en/) whatever the folder.
const url = new URL(site.url)
const dev = process.argv.includes('dev')

export default defineConfig({
  site: url.origin,
  base: dev ? '/' : url.pathname.replace(/\/$/, '') || '/',
  build: { format: 'preserve' },
  trailingSlash: 'ignore',
  devToolbar: { enabled: false },
  // Shares src/lib/catalogs/freeBooks.json with the web app in the folder above.
  vite: { server: { fs: { allow: ['..'] } } },
})
