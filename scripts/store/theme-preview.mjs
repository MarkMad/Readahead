// The live preview on the website's themes page: the app's own HTML and styles, taken from the running app, in one
// page that any theme file can restyle (website/public/themes/preview.html, with small covers beside it).
//
// Run it again when the app's library or settings look changes. As capture.mjs, it needs `npm run dev` (port 1420)
// and the demo books (python scripts/store/books.py).
//
//   node scripts/store/theme-preview.mjs
import { createServer } from 'node:http'
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, wait } from './browser.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const BOOKS = join(HERE, '.cache', 'books')
const OUT = join(HERE, '..', '..', 'website', 'public', 'themes')
const APP = 'http://127.0.0.1:1420/'
const FILES = 'http://127.0.0.1:8455/'
const VERSION = JSON.parse(readFileSync(join(HERE, '..', '..', 'package.json'), 'utf8')).version
/** The size the preview is laid out at; the page scales it to fit. */
const SIZE = { width: 960, height: 600 }

const PROGRESS = [0.34, 0.62, 0.18, 0.47, 0.88, 0.09, 0.25, 1, 0, 0, 0, 0]
const now = Date.now()
const books = JSON.parse(readFileSync(join(BOOKS, 'books.json'), 'utf8')).map((b, i) => ({
  id: `demo-${i}`, title: b.title, author: b.author, format: 'epub', coverPath: FILES + encodeURIComponent(b.cover),
  file: FILES + encodeURIComponent(b.file), addedAt: now - (40 - i) * 86_400_000,
  lastReadAt: PROGRESS[i] ? now - i * 60_000_000 - 3_600_000 : null, location: null, progress: PROGRESS[i], page: null,
  totalPages: null, syncEnabled: true, syncedAt: now - 120_000, folderId: null, tags: [], details: {},
}))

const server = createServer((req, res) => {
  const file = join(BOOKS, decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
  if (!file.startsWith(BOOKS) || !existsSync(file)) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': extname(file) === '.jpg' ? 'image/jpeg' : 'application/epub+zip', 'access-control-allow-origin': '*' })
  createReadStream(file).pipe(res)
})
await new Promise((resolve) => server.listen(8455, '127.0.0.1', resolve))
const { tab, close } = await launch(join(HERE, '.cache', 'browser'), 9351)
try {
  await tab.send('Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: false })
  await tab.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `if (location.href.startsWith(${JSON.stringify(APP)})) {
      localStorage.setItem('readahead:whatsNew:seen', ${JSON.stringify(VERSION)})
      localStorage.setItem('readahead:update:lastCheck', String(Date.now()))
      localStorage.setItem('readahead.settings', JSON.stringify({ theme: 'light' }))
      window.__DEMO__ = ${JSON.stringify({ version: VERSION, books, characters: {} })};
      ${readFileSync(join(HERE, 'fake-backend.js'), 'utf8')}
    }`,
  })
  await tab.send('Page.navigate', { url: APP })
  await tab.until(() => document.querySelector('article[data-book]'), 'the library')
  await wait(3000)

  const grab = () => tab.run(() => {
    const body = document.body.cloneNode(true)
    for (const e of body.querySelectorAll('script, iframe, style')) e.remove()
    return {
      html: body.innerHTML,
      css: [...document.querySelectorAll('style')].filter((s) => s.id !== 'readahead-app-css').map((s) => s.textContent).join('\n'),
    }
  })
  const library = await grab()
  await tab.click('[aria-label="Settings"], [title="Settings"]')
  await wait(1500)
  const settings = await grab()

  // The covers, small, as files of their own.
  rmSync(join(OUT, 'covers'), { recursive: true, force: true })
  mkdirSync(join(OUT, 'covers'), { recursive: true })
  for (const [i, book] of books.entries()) {
    const data = await tab.run(async (url) => {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob())
      const canvas = new OffscreenCanvas(200, Math.round((200 * bitmap.height) / bitmap.width))
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const small = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })
      return new Promise((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.readAsDataURL(small)
      })
    }, book.coverPath)
    writeFileSync(join(OUT, 'covers', `${i}.webp`), Buffer.from(data.split(',')[1], 'base64'))
  }

  const local = (html) => books.reduce((h, b, i) => h.replaceAll(b.coverPath, `covers/${i}.webp`), html)
    .replaceAll('/src/assets/logo.svg', '../logo.svg').replaceAll('/favicon.svg', '../logo.svg')
  // The book fonts are left out; Literata, which a theme may ask for, is the website's own copy.
  const css = (library.css.length > settings.css.length ? library.css : settings.css)
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/@font-face\s*\{[^}]*\}/g, '').replace(/\n\s+/g, '\n').replace(/\n{2,}/g, '\n')
  const page = `<!doctype html>
<!-- Made by scripts/store/theme-preview.mjs from the running app: do not edit. -->
<html lang="en">
<meta charset="utf-8">
<meta name="robots" content="noindex">
<meta name="viewport" content="width=${SIZE.width}">
<title>Readahead theme preview</title>
<style>
@font-face { font-family: 'Literata'; src: url('../fonts/literata-latin-wght-normal.woff2') format('woff2'); font-weight: 200 900; }
${css}
html, body { overflow: hidden; }
</style>
<link rel="stylesheet" id="theme">
<template id="screen-library">${local(library.html)}</template>
<template id="screen-settings">${local(settings.html)}</template>
<body></body>
<script>
  // What to show is in the address, after the #: view, the app theme's id and colours, and a theme file's name.
  const THEMES = ['e-ink', 'liquid-glass', 'netscape']
  let view
  function show() {
    const p = new URLSearchParams(location.hash.slice(1))
    const root = document.documentElement
    const next = p.get('view') === 'settings' ? 'settings' : 'library'
    if (next !== view) document.body.replaceChildren(document.getElementById('screen-' + (view = next)).content.cloneNode(true))
    root.dataset.theme = p.get('id') || 'light'
    for (const name of ['bg', 'fg', 'muted', 'accent']) {
      const value = p.get(name)
      if (/^[0-9a-f]{6}$/i.test(value)) root.style.setProperty('--' + name, '#' + value)
    }
    root.style.colorScheme = p.get('dark') ? 'dark' : 'light'
    const link = document.getElementById('theme')
    if (THEMES.includes(p.get('css'))) link.setAttribute('href', p.get('css') + '.css')
    else link.removeAttribute('href')
  }
  addEventListener('hashchange', show)
  addEventListener('click', (e) => e.preventDefault(), true)
  show()
</script>
`
  if (page.includes('127.0.0.1')) throw new Error('The preview still points at the dev server.')
  writeFileSync(join(OUT, 'preview.html'), page)
  console.log('preview.html', Math.round(page.length / 1024), 'KB,', books.length, 'covers')
} finally {
  close()
  server.close()
}
