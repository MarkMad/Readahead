// The store images, from capture.mjs's screenshots: each laid out as a small HTML page (caption, screenshot, logo)
// and taken at the exact size the store asks for, into docs/store/. Then flatten.py makes them plain RGB PNGs.
//
//   node scripts/store/compose.mjs [phone] [tablet] [desktop] [art]      all, or only those groups
//
// The captions are here; the listing text and each store's rules are in docs/store/.
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, wait } from './browser.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')
const RAW = join(HERE, '.cache', 'raw')
const OUT = join(ROOT, 'docs', 'store')
const PORT = 8456
const DEBUG_PORT = 9352
const BASE = `http://127.0.0.1:${PORT}/`

// --------------------------------------------------------------------------------------------- captions

/** Google Play phone screenshots, in order (it shows 8 at most). */
const PHONE = [
  ['library', 'Your books, at a glance', 'EPUB, PDF, MOBI, FB2, comics, Word and more'],
  ['reading', 'Reading that stays out of the way', 'Pages or scrolling, with your font and margins'],
  ['selection', 'Highlight, note, look it up', 'Colours, notes, copy, read aloud, search, translate'],
  ['characters', 'Keep track of every character', 'Who they are, other names, the lines that matter'],
  ['notes', 'Your notes, a tap away', 'Every highlight and note, with its page'],
  ['themes', 'Make it yours', 'Light, dark, sepia and more, or your own colours'],
  ['picture', 'See every picture up close', 'Tap a picture, pinch to zoom, save it'],
  ['sync', 'On your phone and your PC', 'Books, places and notes through Google Drive'],
]

/** Google Play tablet screenshots, upright (7- and 10-inch: the same four). */
const TABLET = [
  ['library', 'Your books, at a glance', 'EPUB, PDF, MOBI, FB2, comics, Word and more'],
  ['reading', 'Reading that stays out of the way', 'Pages or scrolling, with your font and margins'],
  ['characters', 'Keep track of every character', 'Who they are, other names, the lines that matter'],
  ['themes', 'Make it yours', 'Light, dark, sepia and more, or your own colours'],
]

/** Microsoft Store screenshots (10 at most). */
const DESKTOP = [
  ['library', 'Your books, at a glance', 'EPUB, PDF, MOBI, FB2, comics, Word, PowerPoint and more'],
  ['reading', 'Reading that stays out of the way', 'One or two pages, or scrolling, with your font and margins'],
  ['selection', 'Highlight, note, look it up', 'Colours, notes, copy, read aloud, search and translate'],
  ['who', 'Who was that again?', 'Select a name to see who they are'],
  ['characters', 'Keep track of every character', 'Who they are, other names, the lines that matter'],
  ['notes', 'Your notes, a click away', 'Every highlight and note, with its page'],
  ['themes', 'Make it yours', 'Light, dark, sepia and more, or your own colours'],
  ['picture', 'See every picture up close', 'Zoom with the wheel or Ctrl and +, and save it'],
  ['sync', 'On your PC and your phone', 'Books, places and notes through Google Drive or a folder'],
]

const TAGLINE = 'Your way to read anything'

// ------------------------------------------------------------------------------------------------ pages

const COLORS = { paper: '#f5efe4', paper2: '#e9dcc5', ink: '#1d1d1b', muted: '#6b6a66', accent: '#a4202a' }

const head = (w, h, css = '') => `<!doctype html><html><head><meta charset="utf-8"><base href="${BASE}"><style>
  @font-face { font-family: Literata; font-weight: 200 900;
    src: url('node_modules/@fontsource-variable/literata/files/literata-latin-wght-normal.woff2') format('woff2'); }
  @font-face { font-family: Atkinson; font-weight: 400;
    src: url('node_modules/@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2') format('woff2'); }
  @font-face { font-family: Atkinson; font-weight: 700;
    src: url('node_modules/@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff2') format('woff2'); }
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${w}px; height: ${h}px; overflow: hidden; }
  body { position: relative; color: ${COLORS.ink}; font-family: Atkinson, sans-serif;
    background: linear-gradient(165deg, ${COLORS.paper}, ${COLORS.paper2}); }
  h1 { font-family: Literata, Georgia, serif; font-weight: 650; letter-spacing: -0.01em; }
  .sub { color: ${COLORS.muted}; }
  img.shot { position: absolute; display: block; background: #fff; }
  ${css}
</style></head><body>`

const raw = (device, name) => relative(ROOT, join(RAW, device, `${name}.png`)).replaceAll('\\', '/')

/** A phone or tablet screenshot under its caption, 1080 × 1920; the caption keeps to the top fifth. */
const phonePage = (shot, title, sub) => `${head(1080, 1920, `
  header { position: absolute; top: 92px; left: 70px; right: 70px; text-align: center; }
  h1 { font-size: 74px; line-height: 1.08; }
  .sub { margin-top: 20px; font-size: 36px; line-height: 1.3; }
  img.shot { left: 110px; top: 372px; width: 860px; border-radius: 46px;
    box-shadow: 0 0 0 2px rgb(0 0 0 / 0.08), 0 30px 80px rgb(60 40 10 / 0.28); }`)}
  <header><h1>${title}</h1><p class="sub">${sub}</p></header>
  <img class="shot" src="${shot}">`

/** A 16:9 screenshot (computer or tablet) under its caption, 1920 × 1080. */
const widePage = (shot, title, sub) => `${head(1920, 1080, `
  header { position: absolute; top: 50px; left: 120px; right: 120px; text-align: center; }
  h1 { font-size: 58px; line-height: 1.1; }
  .sub { margin-top: 12px; font-size: 30px; }
  img.shot { left: 218px; top: 204px; width: 1484px; border-radius: 20px;
    box-shadow: 0 0 0 2px rgb(0 0 0 / 0.07), 0 26px 70px rgb(60 40 10 / 0.26); }`)}
  <header><h1>${title}</h1><p class="sub">${sub}</p></header>
  <img class="shot" src="${shot}">`

/** Google Play's feature graphic, 1024 × 500: name and tagline, and two phones. No white, black or dark gray. */
const featurePage = () => `${head(1024, 500, `
  .text { position: absolute; left: 64px; top: 0; bottom: 0; width: 470px; display: flex; flex-direction: column; justify-content: center; }
  .name { display: flex; align-items: center; gap: 18px; }
  .name img { width: 76px; height: 76px; }
  h1 { font-size: 66px; }
  .tag { margin-top: 18px; font-size: 27px; line-height: 1.3; color: ${COLORS.ink}; }
  .formats { margin-top: 16px; font-size: 19px; letter-spacing: 0.04em; color: ${COLORS.accent}; font-weight: 700; }
  img.shot { width: 226px; border-radius: 26px; box-shadow: 0 0 0 1.5px rgb(0 0 0 / 0.1), 0 20px 50px rgb(60 40 10 / 0.32); }
  .one { right: 228px; top: 46px; rotate: -5deg; }
  .two { right: 40px; top: 86px; rotate: 4deg; }`)}
  <div class="text">
    <div class="name"><img src="icon-bw.svg" alt=""><h1>Readahead</h1></div>
    <p class="tag">${TAGLINE}</p>
    <p class="formats">EPUB · PDF · MOBI · FB2 · COMICS · MORE</p>
  </div>
  <img class="shot one" src="${raw('phone', 'library')}">
  <img class="shot two" src="${raw('phone', 'reading')}">`

/** The logo and name on paper: Microsoft Store box art (1:1) and the small tile icon. */
const logoPage = (size, withName) => `${head(size, size, `
  body { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${size * 0.02}px; }
  img { width: ${size * (withName ? 0.56 : 0.78)}px; }
  h1 { font-size: ${size * 0.105}px; }`)}
  <img src="icon-bw.svg" alt="">${withName ? '<h1>Readahead</h1>' : ''}`

/** Microsoft Store poster art (2:3): the logo over a wall of the demo covers. */
const posterPage = (covers) => `${head(1440, 2160, `
  .wall { position: absolute; inset: -60px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; rotate: -6deg; }
  .wall img { width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 12px; }
  .veil { position: absolute; inset: 0; background: linear-gradient(180deg, rgb(245 239 228 / 0.55), rgb(245 239 228 / 0.92) 42%, rgb(245 239 228 / 0.92) 64%, rgb(245 239 228 / 0.5)); }
  .card { position: absolute; left: 0; right: 0; top: 760px; text-align: center; }
  .card img { width: 380px; }
  h1 { margin-top: 10px; font-size: 150px; }
  .tag { margin: 26px auto 0; width: 1000px; font-size: 52px; line-height: 1.3; }`)}
  <div class="wall">${covers.map((c) => `<img src="${c}" alt="">`).join('')}</div>
  <div class="veil"></div>
  <div class="card"><img src="icon-bw.svg" alt=""><h1>Readahead</h1><p class="tag">${TAGLINE}</p></div>`

/** Google Play's icon, 512 × 512: the Android launcher icon's layers, white behind the book (Play rounds it). */
const playIconPage = () => `${head(512, 512, `body { background: #fff; } img { width: 512px; height: 512px; }`)}
  <img src="src-tauri/icons/android/mipmap-xxxhdpi/ic_launcher_foreground.png" alt="">`

// ------------------------------------------------------------------------------------------------- main

function serveRepo() {
  const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.html': 'text/html' }
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, BASE).pathname.slice(1))
    const file = resolve(ROOT, path)
    if (!path) return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>')
    if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(res)
  })
  return new Promise((done) => server.listen(PORT, '127.0.0.1', () => done(server)))
}

async function render(tab, html, width, height, file) {
  await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await tab.send('Page.navigate', { url: BASE })
  await tab.until(() => document.readyState === 'complete', 'a blank page')
  const { frameTree } = await tab.send('Page.getFrameTree')
  await tab.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html })
  await tab.until(
    async () => {
      await document.fonts.ready
      const images = [...document.images]
      return images.every((i) => i.complete) && (images.some((i) => !i.naturalWidth) ? 'broken' : true)
    },
    'images and fonts',
  ).then((ok) => {
    if (ok === 'broken') throw new Error(`A picture did not load for ${file}`)
  })
  await wait(200)
  await tab.shoot(file)
  return file
}

const missing = [...PHONE.map(([n]) => raw('phone', n)), ...TABLET.map(([n]) => raw('tablet', n)), ...DESKTOP.map(([n]) => raw('desktop', n))]
  .filter((f) => !existsSync(join(ROOT, f)))
if (missing.length) throw new Error(`Run capture.mjs first; missing:\n${missing.join('\n')}`)

const covers = JSON.parse(readFileSync(join(HERE, '.cache', 'books', 'books.json'), 'utf8'))
  .map((b) => relative(ROOT, join(HERE, '.cache', 'books', b.cover)).replaceAll('\\', '/'))

const server = await serveRepo()
const { tab, close } = await launch(join(HERE, '.cache', 'browser-compose'), DEBUG_PORT)
const made = []
const only = process.argv.slice(2)
const doing = (group) => !only.length || only.includes(group)
const n = (i) => String(i + 1).padStart(2, '0')
try {
  if (doing('phone')) for (const [i, [name, title, sub]] of PHONE.entries())
    made.push(await render(tab, phonePage(raw('phone', name), title, sub), 1080, 1920, join(OUT, 'google-play', 'phone', `${n(i)}-${name}.png`)))
  if (doing('tablet')) for (const [i, [name, title, sub]] of TABLET.entries())
    made.push(await render(tab, phonePage(raw('tablet', name), title, sub), 1080, 1920, join(OUT, 'google-play', 'tablet', `${n(i)}-${name}.png`)))
  if (doing('desktop')) for (const [i, [name, title, sub]] of DESKTOP.entries())
    made.push(await render(tab, widePage(raw('desktop', name), title, sub), 1920, 1080, join(OUT, 'microsoft-store', 'screenshots', `${n(i)}-${name}.png`)))
  if (doing('art')) {
    made.push(await render(tab, featurePage(), 1024, 500, join(OUT, 'google-play', 'feature-graphic.png')))
  made.push(await render(tab, playIconPage(), 512, 512, join(OUT, 'google-play', 'icon.png')))
  made.push(await render(tab, logoPage(2160, true), 2160, 2160, join(OUT, 'microsoft-store', 'box-art.png')))
  made.push(await render(tab, posterPage([...covers, ...covers, ...covers].slice(0, 28)), 1440, 2160, join(OUT, 'microsoft-store', 'poster-art.png')))
  made.push(await render(tab, logoPage(300, false), 300, 300, join(OUT, 'microsoft-store', 'tile-icon.png')))
  }
} finally {
  close()
  server.close()
}

// No alpha channel, as Google asks, and smaller files.
const flat = spawnSync('python', [join(HERE, 'flatten.py'), ...made], { stdio: 'inherit' })
if (flat.status !== 0) throw new Error('flatten.py failed (it needs Python with Pillow)')
