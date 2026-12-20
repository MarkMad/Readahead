import { defineConfig } from 'astro/config'

// Served by GitHub Pages at https://timurcravtov.github.io/Readahead/. Pages keep the old addresses: en/, en/privacy.html...
// The dev server serves it at the root (http://localhost:4321/en/), so the addresses match the old preview.
const dev = process.argv.includes('dev')

export default defineConfig({
  site: 'https://timurcravtov.github.io',
  base: dev ? '/' : '/Readahead',
  build: { format: 'preserve' },
  trailingSlash: 'ignore',
  devToolbar: { enabled: false },
})
