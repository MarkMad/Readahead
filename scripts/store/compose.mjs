// The store images, from capture.mjs's screenshots: each laid out as a small HTML page (caption, screenshot, logo)
// and taken at the exact size the store asks for, into docs/store/. Then flatten.py makes them plain RGB PNGs.
//
//   node scripts/store/compose.mjs [phone] [tablet] [desktop] [art] [readme] [share]      all, or only those groups
//
// The captions are here; the listing text and each store's rules are in docs/store/.
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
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

// ------------------------------------------------------------------------------------ the README's pictures

/** A plain screenshot of the website's: its scenes (reading aloud, plugins, two books) are not in capture.mjs. */
const web = (name) => `website/public/shots/${name}.webp`

/** Ink and a red circle, with round corners over nothing, so it sits on GitHub's light and dark pages alike. */
const readmeHead = (w, h, css) => head(w, h, `
  html, body { background: none; }
  body { color: #fff; }
  .card { position: absolute; inset: 0; overflow: hidden; border-radius: 28px;
    background: radial-gradient(circle at 78% 42%, #a4202a 0 ${Math.round(w * 0.36)}px, #161616 ${Math.round(w * 0.36) + 1}px); }
  .device { position: absolute; background: #0b0b0b; box-shadow: 0 0 0 2px #4a4a4a, 0 34px 70px rgb(0 0 0 / 0.5); }
  .device img { display: block; width: 100%; }
  ${css}`)

/** Readahead on a computer, a tablet and a phone. */
const devicesPage = () => `${readmeHead(1680, 960, `
  .laptop { left: 116px; top: 72px; width: 1090px; padding: 16px 16px 20px; border-radius: 24px 24px 6px 6px; }
  .laptop img { border-radius: 8px; }
  .base { position: absolute; left: 46px; top: 713px; width: 1230px; height: 26px; border-radius: 4px 4px 22px 22px;
    background: linear-gradient(#cfcfcf, #8b8b8b); box-shadow: 0 26px 50px rgb(0 0 0 / 0.5); }
  .base::after { content: ''; position: absolute; left: 50%; top: 0; width: 170px; height: 10px; translate: -50% 0; border-radius: 0 0 10px 10px; background: #7d7d7d; }
  .tablet { left: 1010px; top: 176px; width: 372px; padding: 16px; border-radius: 34px; }
  .tablet img { border-radius: 20px; }
  .phone { left: 1346px; top: 262px; width: 250px; padding: 9px; border-radius: 38px; }
  .phone img { border-radius: 30px; }
  .on { position: absolute; left: 0; right: 0; bottom: 38px; text-align: center; font-size: 34px; }
  .on i { margin: 0 14px; font-style: normal; opacity: 0.55; }`)}
  <div class="card">
    <div class="device laptop"><img src="${web('desktop-library')}"></div><div class="base"></div>
    <div class="device tablet"><img src="${raw('tablet', 'characters')}"></div>
    <div class="device phone"><img src="${raw('phone-tall', 'themes')}"></div>
    <p class="on">${['Windows', 'macOS', 'Linux', 'Android', 'iPhone and iPad', 'the web'].join('<i>·</i>')}</p>
  </div>`

/** What it does besides showing a book. Each picture is cut to the part that says it: how wide it is drawn, and from where. */
const FEATURES = [
  ['Characters', 'Who is who, beside the text', web('character-tracker'), 1130, -362, -4],
  ['Read aloud', 'Follow the sentence being read', web('read-aloud'), 768, 0, -90],
  ['Plugins', 'Here, PDF to EPUB makes a book of a scan', web('pdf-to-epub'), 900, -92, -66],
  ['Tabs and split view', 'Up to four books side by side', web('tabs-split-view'), 768, 0, 0],
]
const PALETTE = ['light', 'sepia', 'mint', 'nord', 'dark']

const featuresPage = () => `${readmeHead(1680, 1580, `
  section { position: absolute; }
  h2 { font: 700 38px/1.15 Atkinson, sans-serif; }
  section p { margin-top: 4px; font-size: 27px; color: rgb(255 255 255 / 0.82); }
  .pic { position: relative; overflow: hidden; margin-top: 18px; height: 380px; border-radius: 18px; background: #fff; box-shadow: 0 20px 50px rgb(0 0 0 / 0.42); }
  .pic img { position: absolute; }`)}
  <div class="card">
    <section style="left: 56px; top: 44px; width: 1568px">
      <h2>Themes</h2><p>Light, dark, sepia and more, or your own colours</p>
      <div class="pic">${PALETTE.map((t, i) => {
        // One page, a slice of it in each theme, with slanted edges.
        const at = (k) => (k <= 0 ? -10 : k >= PALETTE.length ? 110 : (k * 100) / PALETTE.length)
        return `<img src="${raw('desktop', `theme-${t}`)}" style="width: 1568px; top: -130px; clip-path: polygon(${at(i) + 2}% 0, ${at(i + 1) + 2}% 0, ${at(i + 1) - 2}% 100%, ${at(i) - 2}% 100%)">`
      }).join('')}</div>
    </section>
    ${FEATURES.map(([title, sub, src, width, x, y], i) => `<section style="left: ${i % 2 ? 856 : 56}px; top: ${i < 2 ? 572 : 1074}px; width: 768px">
      <h2>${title}</h2><p>${sub}</p><div class="pic" style="height: 340px"><img src="${src}" style="width: ${width}px; left: ${x}px; top: ${y}px"></div>
    </section>`).join('')}
  </div>`

// ------------------------------------------------------------------------- the pictures shown with a shared link

/** The app's name as it is written beside the logo (Wordmark.svelte), its capitals `size` pixels high. */
function wordmark(size) {
  const [, box, d] = readFileSync(join(ROOT, 'src', 'lib', 'ui', 'Wordmark.svelte'), 'utf8').match(/viewBox="([^"]*)"[^>]*><path d="([^"]*)"/)
  const [, , w, h] = box.split(' ').map(Number)
  return `<svg class="word" viewBox="${box}" width="${(w * size) / 681}" height="${(h * size) / 681}"><path fill="currentColor" d="${d}"/></svg>`
}

const shareHead = (css) => head(1200, 630, `
  body { background: #18181a; color: #f3efe7; font-family: system-ui, sans-serif; }
  .circle { position: absolute; border-radius: 50%; background: ${COLORS.accent}; }
  .text { position: absolute; left: 80px; top: 0; bottom: 0; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; }
  .mark { width: 124px; margin: 0 0 14px -4px; }
  .word { display: block; margin-left: -2px; }
  .tag { margin-top: 22px; font-size: 37px; line-height: 1.35; color: #b9b5ad; }
  .pill { display: inline-block; margin: 26px 12px 0 0; padding: 9px 23px; border-radius: 30px; background: ${COLORS.accent}; font-size: 25px; font-weight: 600; }
  img.shot { position: absolute; outline: 9px solid #2b2b2e; box-shadow: 0 26px 60px rgb(0 0 0 / 0.5); }
  ${css}`)

/** The website's: two phones. */
const sharePage = () => `${shareHead(`
  .circle { left: 520px; top: -230px; width: 850px; height: 850px; }
  img.shot { width: 262px; border-radius: 22px; }
  .one { left: 672px; top: 66px; rotate: -6deg; }
  .two { left: 922px; top: 112px; rotate: 6deg; }`)}
  <div class="circle"></div>
  <img class="shot one" src="${raw('phone', 'library')}"><img class="shot two" src="${raw('phone', 'reading')}">
  <div class="text"><img class="mark" src="src/assets/logo.svg" alt="">${wordmark(62)}
    <p class="tag">Your way to read anything<br>on computers and phones</p><span class="pill">Open source</span></div>`

/** The online reader's: its library in a window. */
const shareWebPage = () => `${shareHead(`
  .circle { left: 640px; top: -190px; width: 900px; height: 900px; }
  img.shot { left: 610px; top: 96px; width: 780px; border-radius: 12px; outline-width: 6px; }
  .tag { font-size: 34px; }`)}
  <div class="circle"></div><img class="shot" src="${raw('desktop', 'library-dark')}">
  <div class="text"><img class="mark" src="src/assets/logo.svg" alt="">${wordmark(62)}
    <p class="tag">${TAGLINE}<br>in your browser</p><span class="pill">Syncs with Google Drive</span></div>`

// ------------------------------------------------------------------------------------------------- main

function serveRepo() {
  const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.html': 'text/html' }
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

const missing = [raw('phone-tall', 'themes'), ...PALETTE.map((t) => raw('desktop', `theme-${t}`)), ...PHONE.map(([n]) => raw('phone', n)), ...TABLET.map(([n]) => raw('tablet', n)), ...DESKTOP.map(([n]) => raw('desktop', n))]
  .filter((f) => !existsSync(join(ROOT, f)))
if (missing.length) throw new Error(`Run capture.mjs first; missing:\n${missing.join('\n')}`)

const covers = JSON.parse(readFileSync(join(HERE, '.cache', 'books', 'books.json'), 'utf8'))
  .map((b) => relative(ROOT, join(HERE, '.cache', 'books', b.cover)).replaceAll('\\', '/'))

const server = await serveRepo()
const { tab, close } = await launch(join(HERE, '.cache', 'browser-compose'), DEBUG_PORT)
const made = []
const readme = []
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
  if (doing('share'))
    for (const [html, file] of [[sharePage(), 'website/public/og.jpg'], [shareWebPage(), 'docs/assets/og-image.jpg']]) {
      await render(tab, html, 1200, 630, join(HERE, '.cache', 'share.png'))
      const { data } = await tab.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 })
      writeFileSync(join(ROOT, file), Buffer.from(data, 'base64'))
    }
  if (doing('readme')) {
    await tab.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    readme.push(await render(tab, devicesPage(), 1680, 960, join(HERE, '.cache', 'readme', 'devices.png')))
    readme.push(await render(tab, featuresPage(), 1680, 1580, join(HERE, '.cache', 'readme', 'features.png')))
  }
} finally {
  close()
  server.close()
}

// No alpha channel, as Google asks, and smaller files.
const flat = !made.length ? { status: 0 } : spawnSync('python', [join(HERE, 'flatten.py'), ...made], { stdio: 'inherit' })
// The README's keep it, for their corners.
const webp = !readme.length ? { status: 0 } : spawnSync('python', [join(HERE, 'webp.py'), join(ROOT, 'docs', 'readme'), ...readme], { stdio: 'inherit' })
if (flat.status !== 0 || webp.status !== 0) throw new Error('flatten.py or webp.py failed (they need Python with Pillow)')
