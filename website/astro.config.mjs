import { defineConfig } from 'astro/config'

// Served by GitHub Pages at https://timurcravtov.github.io/Readahead/. Pages keep the old addresses: en/, en/privacy.html...
export default defineConfig({
  site: 'https://timurcravtov.github.io',
  base: '/Readahead',
  build: { format: 'preserve' },
  trailingSlash: 'ignore',
  devToolbar: { enabled: false },
})
