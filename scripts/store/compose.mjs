// The store images, from capture.mjs's screenshots: each laid out as a small HTML page (caption, screenshot, logo)
// and taken at the exact size the store asks for, into docs/store/. Then flatten.py makes them plain RGB PNGs.
//
//   node scripts/store/compose.mjs [--lang=ru] [phone] [tablet] [desktop] [art] [readme] [share]      all, or only those groups
//
// The stores' pictures are made in one language at a time; the icons, the README's and the shared links' only in English.
// The captions are here; the listing text and each store's rules are in docs/store/.
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, wait } from './browser.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')
const LANG = process.argv.find((a) => a.startsWith('--lang='))?.slice(7) ?? 'en'
const RU = LANG === 'ru'
const RAW = join(HERE, '.cache', 'raw', RU ? 'ru' : '')
const OUT = join(ROOT, 'docs', 'store')
const PORT = RU ? 8466 : 8456
const DEBUG_PORT = RU ? 9362 : 9352
const BASE = `http://127.0.0.1:${PORT}/`

// --------------------------------------------------------------------------------------------- captions

/** What each screen is said to be: a headline and a line under it. */
const CAPTIONS = RU
  ? {
      library: ['Вся библиотека под рукой', 'EPUB, PDF, FB2, MOBI, комиксы, Word и не только'],
      reading: ['Только вы и книга', 'Страницы или прокрутка, ваш шрифт и ваши поля'],
      selection: ['Выделяйте и\u00a0записывайте', 'Пять цветов, заметки, поиск и перевод'],
      themes: ['Тема под любое настроение', 'Тёмная, светлая, сепия и другие или ваши цвета'],
      characters: ['Помните, кто есть кто', 'Имена, прозвища и цитаты рядом с текстом'],
      aloud: ['Слушайте книгу вслух', 'Предложение, которое звучит, подсвечено'],
      stats: ['Следите, сколько вы читаете', 'Время, страницы и весь ваш год'],
      notes: ['Все заметки в одном месте', 'Выделения и мысли с номерами страниц'],
      sync: ['Продолжайте с того же места', 'На телефоне, планшете и компьютере'],
    }
  : {
      library: ['Your whole library, close at hand', 'EPUB, PDF, FB2, MOBI, comics, Word and more'],
      reading: ['Just you and the book', 'Pages or scrolling, with your font and margins'],
      selection: ['Highlight it. Note\u00a0it. Look\u00a0it\u00a0up.', 'Five colours, notes, search and translation'],
      themes: ['A theme for every mood', 'Dark, light, sepia and more, or your own colours'],
      characters: ['Remember who everyone is', 'Names, nicknames and quotes beside the text'],
      aloud: ['Listen as you read', 'The sentence being read is marked'],
      stats: ['Watch your reading add up', 'Time, pages, streaks and your whole year'],
      notes: ['Every note in one place', 'Highlights and thoughts, each with its page'],
      sync: ['Pick up where you left off', 'On your phone, tablet and computer'],
    }

/** Google Play's phone screenshots, in order (it shows 8 at most), its tablet ones, and the Microsoft Store's (10 at most). */
const PHONE = ['library', 'themes', 'selection', 'characters', 'aloud', 'notes', 'stats', 'sync']
const TABLET = ['library', 'themes', 'selection', 'characters', 'stats']
const DESKTOP = ['library', 'themes', 'reading', 'selection', 'characters', 'aloud', 'notes', 'stats', 'sync']

const TAGLINE = RU ? 'Читайте что угодно, как удобно вам' : 'Your way to read anything'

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

/** The stores' pictures: ink with the app's red behind the screen, big letters, the app in its dark theme. */
const storeHead = (w, h, css) => head(w, h, `
  body { background: #0f0f11; color: #ebe7e0; font-family: 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif; }
  .circle { position: absolute; border-radius: 50%; background: radial-gradient(circle at 40% 32%, #641219, #4a0e14 50%, #2b0a0e); }
  h1 { font-family: inherit; font-weight: 700; letter-spacing: -0.025em; text-wrap: balance; }
  .sub { color: #a19c95; }
  img.shot, .shot { background: #121212; box-shadow: 0 0 0 2px rgb(255 255 255 / 0.13), 0 40px 90px rgb(0 0 0 / 0.6); }
  ${css}`)

/** Where the red circle is: it goes from one picture on into the next, as the store shows them side by side. */
const circleAt = (i, w) => (i % 2 ? 0 : w)

const upright = (i, css) => storeHead(1080, 1920, `
  .circle { width: 1240px; height: 1240px; top: 560px; left: ${circleAt(i, 1080) - 620}px; }
  header { position: absolute; top: 0; left: 76px; right: 76px; height: 334px; display: flex; flex-direction: column; justify-content: flex-end; }
  h1 { font-size: 82px; line-height: 1.04; }
  .sub { margin-top: 18px; font-size: 37px; line-height: 1.25; }
  ${css}`)
const caption = ([title, sub]) => `<header><h1>${title}</h1><p class="sub">${sub}</p></header>`

/** A phone or tablet screenshot under its caption, 1080 × 1920; the caption keeps to the top fifth. */
const phonePage = (device, name, i) => name === 'themes' ? themesPage(device, i) : `${upright(i, `
  img.shot { left: 122px; top: 384px; width: 836px; border-radius: 48px; }`)}
  <div class="circle"></div>${caption(CAPTIONS[name])}
  <img class="shot" src="${raw(device, name)}">`

/** The themes: the picker over a dark page, and behind it the same page in others. */
const themesPage = (device, i) => `${upright(i, `
  img.shot { left: 50%; top: 50%; width: 600px; border-radius: 38px; transform-origin: 50% 130%; }
  .stage { position: absolute; left: 0; right: 0; top: 340px; height: 1480px; }
  .stage img.shot { margin: -533px 0 0 -300px; }
  .stage img.back { filter: brightness(0.78); }
  .stage img.main { width: 740px; margin: -696px 0 0 -370px; border-radius: 44px; }`)}
  <div class="circle"></div>${caption(CAPTIONS.themes)}
  <div class="stage">
    <img class="shot back" style="rotate: -17deg" src="${raw(device, 'theme-light')}"><img class="shot back" style="rotate: 17deg" src="${raw(device, 'theme-mint')}">
    <img class="shot back" style="rotate: -9deg" src="${raw(device, 'theme-sepia')}"><img class="shot" style="rotate: 9deg" src="${raw(device, 'theme-nord')}">
    <img class="shot main" src="${raw(device, 'themes')}">
  </div>`

/** A computer's screenshot under its caption, 1920 × 1080. For the themes, one page with a slice in each. */
const widePage = (name, i) => `${storeHead(1920, 1080, `
  .circle { width: 1300px; height: 1300px; top: 150px; left: ${circleAt(i, 1920) - 650}px; }
  header { position: absolute; top: 42px; left: 0; right: 0; text-align: center; }
  h1 { font-size: 64px; line-height: 1.1; }
  .sub { margin-top: 8px; font-size: 31px; }
  .shot { position: absolute; left: 220px; top: 206px; width: 1480px; height: 832.5px; border-radius: 18px; overflow: hidden; }
  .shot img { position: absolute; left: 0; top: 0; width: 100%; }`)}
  <div class="circle"></div>${caption(CAPTIONS[name])}
  <div class="shot">${name === 'themes' ? slices('desktop', '', DARK_FIRST, DARK_EDGES) : `<img src="${raw('desktop', name)}">`}</div>`

/** Google Play's feature graphic, 1024 × 500: name and tagline, and phones in three themes. Dark, with a little red behind
 *  the phones. (Google advises against black and dark gray, as they can run into the store's own page.) */
const featurePage = () => `${storeHead(1024, 500, `
  body { background: linear-gradient(115deg, #111013, #171114); }
  .circle { width: 760px; height: 760px; left: 560px; top: -110px; background: radial-gradient(circle, rgb(110 22 32 / 0.42), rgb(74 14 20 / 0.2) 45%, transparent 70%); }
  .text { position: absolute; left: 60px; top: 0; bottom: 0; width: 450px; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; }
  .mark { width: 104px; margin: 0 0 12px -4px; }
  .tag { margin-top: 22px; font-size: 30px; line-height: 1.25; font-weight: 600; text-wrap: balance; }
  img.shot { width: 216px; border-radius: 22px; }
  .one { left: 552px; top: 96px; rotate: -9deg; filter: brightness(0.78); }
  .two { left: 792px; top: 96px; rotate: 9deg; }
  .three { left: 664px; top: 46px; width: 232px; }`)}
  <div class="circle"></div>
  <img class="shot one" src="${raw('phone', 'theme-sepia')}"><img class="shot two" src="${raw('phone', 'theme-nord')}"><img class="shot three" src="${raw('phone', 'library')}">
  <div class="text"><img class="mark" src="src/assets/logo.svg" alt="">${wordmark(54)}<p class="tag">${TAGLINE}</p></div>`

/** The logo in the red circle: Microsoft Store box art (1:1), with the name, and the small tile icon. */
const logoPage = (size, withName) => `${storeHead(size, size, `
  .circle { width: ${size * 1.04}px; height: ${size * 1.04}px; left: ${size * -0.02}px; top: ${size * (withName ? -0.34 : -0.02)}px; ${withName ? '' : 'display: none;'} }
  .in { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${size * 0.09}px; }
  .in img { width: ${size * (withName ? 0.5 : 0.74)}px; }`)}
  <div class="circle"></div><div class="in"><img src="src/assets/logo.svg" alt="">${withName ? wordmark(size * 0.092) : ''}</div>`

/** Microsoft Store poster art (2:3): the logo over a wall of the demo covers. */
const posterPage = (covers) => `${storeHead(1440, 2160, `
  .wall { position: absolute; inset: -120px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 22px; rotate: -7deg; }
  .wall img { width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 14px; }
  .veil { position: absolute; inset: 0; background: linear-gradient(180deg, rgb(19 19 21 / 0.35), rgb(19 19 21 / 0.62)); }
  .circle { width: 1180px; height: 1180px; left: 130px; top: 490px; box-shadow: 0 40px 120px rgb(0 0 0 / 0.6); }
  .card { position: absolute; left: 130px; width: 1180px; top: 490px; height: 1180px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .card img { width: 400px; margin-bottom: 44px; }
  .tag { margin-top: 48px; width: 800px; text-align: center; font-size: 56px; line-height: 1.2; font-weight: 600; text-wrap: balance; }`)}
  <div class="wall">${covers.map((c) => `<img src="${c}" alt="">`).join('')}</div>
  <div class="veil"></div><div class="circle"></div>
  <div class="card"><img src="src/assets/logo.svg" alt="">${wordmark(124)}<p class="tag">${TAGLINE}</p></div>`

/** Google Play's icon, 512 × 512: the Android launcher icon's layers, white behind the book (Play rounds it). */
const playIconPage = () => `${head(512, 512, `body { background: #fff; } img { width: 512px; height: 512px; }`)}
  <img src="src-tauri/icons/android/mipmap-xxxhdpi/ic_launcher_foreground.png" alt="">`

// ------------------------------------------------------------------------------------ the README's pictures

/** A plain screenshot of the website's: its scenes (reading aloud, plugins, two books) are not in capture.mjs. */
const web = (name) => `website/public/shots/${name}-dark.webp`

/** Ink and a deep red circle, with round corners over nothing, so it sits on GitHub's light and dark pages alike. */
const readmeHead = (w, h, css) => head(w, h, `
  html, body { background: none; }
  body { color: #fff; }
  .card { position: absolute; inset: 0; overflow: hidden; border-radius: 28px;
    background: radial-gradient(circle at 78% 42%, #5c1118, #4a0e14 ${Math.round(w * 0.2)}px, #330c11 ${Math.round(w * 0.36)}px, #111113 ${Math.round(w * 0.36) + 1}px); }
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
/** In the pictures the dark theme comes first, with the most room; where each slice starts, in percent. */
const DARK_FIRST = ['dark', 'nord', 'mint', 'sepia', 'light']
const DARK_EDGES = [0, 40, 60, 74, 88]

/** One page, a slice of it in each theme, with slanted edges. */
const slices = (device, style, themes = PALETTE, edges = themes.map((_, i) => (i * 100) / themes.length)) => themes.map((t, i) => {
  const at = (k) => (k <= 0 ? -10 : k >= themes.length ? 110 : edges[k])
  return `<img src="${raw(device, `theme-${t}`)}" style="${style} clip-path: polygon(${at(i) + 2}% 0, ${at(i + 1) + 2}% 0, ${at(i + 1) - 2}% 100%, ${at(i) - 2}% 100%)">`
}).join('')

const featuresPage = () => `${readmeHead(1680, 1580, `
  section { position: absolute; }
  h2 { font: 700 38px/1.15 Atkinson, sans-serif; }
  section p { margin-top: 4px; font-size: 27px; color: rgb(255 255 255 / 0.82); }
  .pic { position: relative; overflow: hidden; margin-top: 18px; height: 380px; border-radius: 18px; background: #121212; box-shadow: 0 0 0 2px rgb(255 255 255 / 0.14), 0 20px 50px rgb(0 0 0 / 0.5); }
  .pic img { position: absolute; }`)}
  <div class="card">
    <section style="left: 56px; top: 44px; width: 1568px">
      <h2>Themes</h2><p>Dark, light, sepia and more, or your own colours</p>
      <div class="pic">${slices('desktop', 'width: 1568px; top: -130px;', DARK_FIRST, DARK_EDGES)}</div>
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

const missing = [
  ...['phone', 'tablet', 'desktop'].flatMap((d) => PALETTE.map((t) => raw(d, `theme-${t}`))),
  ...PHONE.map((n) => raw('phone', n)), ...TABLET.map((n) => raw('tablet', n)), ...DESKTOP.filter((n) => n !== 'themes').map((n) => raw('desktop', n)),
  ...(RU ? [] : [raw('phone-tall', 'themes'), raw('phone', 'reading'), raw('desktop', 'library-dark')]),
]
  .filter((f) => !existsSync(join(ROOT, f)))
if (missing.length) throw new Error(`Run capture.mjs first; missing:\n${missing.join('\n')}`)

const BOOKS = join(HERE, '.cache', RU ? 'books-ru' : 'books')
const covers = JSON.parse(readFileSync(join(BOOKS, 'books.json'), 'utf8'))
  .map((b) => relative(ROOT, join(BOOKS, b.cover)).replaceAll('\\', '/'))

const server = await serveRepo()
const { tab, close } = await launch(join(HERE, '.cache', RU ? 'browser-compose-ru' : 'browser-compose'), DEBUG_PORT)
const made = []
const readme = []
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const doing = (group) => (!only.length || only.includes(group)) && !(RU && ['readme', 'share'].includes(group))
const play = join(OUT, 'google-play', LANG)
const microsoft = join(OUT, 'microsoft-store', LANG)
const n = (i) => String(i + 1).padStart(2, '0')
try {
  if (doing('phone')) for (const [i, name] of PHONE.entries())
    made.push(await render(tab, phonePage('phone', name, i), 1080, 1920, join(play, 'phone', `${n(i)}-${name}.png`)))
  if (doing('tablet')) for (const [i, name] of TABLET.entries())
    made.push(await render(tab, phonePage('tablet', name, i), 1080, 1920, join(play, 'tablet', `${n(i)}-${name}.png`)))
  if (doing('desktop')) for (const [i, name] of DESKTOP.entries())
    made.push(await render(tab, widePage(name, i), 1920, 1080, join(microsoft, 'screenshots', `${n(i)}-${name}.png`)))
  if (doing('art')) {
    made.push(await render(tab, featurePage(), 1024, 500, join(play, 'feature-graphic.png')))
    made.push(await render(tab, posterPage([...covers, ...covers, ...covers].slice(0, 28)), 1440, 2160, join(microsoft, 'poster-art.png')))
    if (!RU) {
      made.push(await render(tab, playIconPage(), 512, 512, join(OUT, 'google-play', 'icon.png')))
      made.push(await render(tab, logoPage(2160, true), 2160, 2160, join(OUT, 'microsoft-store', 'box-art.png')))
      made.push(await render(tab, logoPage(300, false), 300, 300, join(OUT, 'microsoft-store', 'tile-icon.png')))
    }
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
