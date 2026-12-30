// Screenshots of the app for the stores, taken in headless Edge or Chrome over the DevTools protocol.
//
// The app runs from the Vite dev server (`npm run dev`, port 1420) with fake-backend.js in place of the Rust side,
// and the demo library from books.py. Each scene sets up a screen and is saved as a PNG in .cache/raw/<device>/,
// at the exact size the stores want; compose.py adds the captions.
//
//   node scripts/store/capture.mjs [--lang=ru] [scene ...]        all scenes, or the named ones (e.g. phone-library)
//
// In Russian the app is in Russian, with the books of books-ru.py, and the pictures go to .cache/raw/ru/<device>/. The two
// languages can be taken at the same time.
//
// Set BROWSER to the browser's path if it is not found.
import { createServer } from 'node:http'
import { existsSync, readFileSync, createReadStream } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, wait } from './browser.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const LANG = process.argv.find((a) => a.startsWith('--lang='))?.slice(7) ?? 'en'
const RU = LANG === 'ru'
const BOOKS = join(HERE, '.cache', RU ? 'books-ru' : 'books')
const RAW = join(HERE, '.cache', 'raw', RU ? 'ru' : '')
const APP = 'http://127.0.0.1:1420/'
/** Set SLOT to 1, 2 … to take several sets of scenes at the same time. */
const SLOT = Number(process.env.SLOT ?? 0)
const FILES_PORT = (RU ? 8465 : 8455) + SLOT * 20
const DEBUG_PORT = (RU ? 9361 : 9351) + SLOT * 20
const VERSION = JSON.parse(readFileSync(join(HERE, '..', '..', 'package.json'), 'utf8')).version

/** What a button is called in the app's language. */
const words = readFileSync(join(HERE, '..', '..', 'src', 'lib', 'i18n', `${LANG}.ts`), 'utf8')
const word = (key) => {
  const found = words.match(new RegExp(`"${key.replaceAll('.', '\\.')}": "([^"]*)"`))
  if (!found) throw new Error(`No words for ${key}`)
  return found[1]
}
const button = (key) => `button[aria-label="${word(key)}"]`

// ------------------------------------------------------------------------------------------- the demo data

const DAY = 86_400_000
const now = Date.now()

function demoLibrary() {
  const list = JSON.parse(readFileSync(join(BOOKS, 'books.json'), 'utf8'))
  // Most recently read first, with how far each one is; the last few not started.
  const progress = [RU ? 0.67 : 0.34, 0.62, 0.18, 0.47, 0.88, 0.09, 0.25, 1, 0, 0, 0, 0]
  return list.map((b, i) => ({
    id: `demo-${i}`,
    title: b.title,
    author: b.author,
    format: 'epub',
    coverPath: `http://127.0.0.1:${FILES_PORT}/${encodeURIComponent(b.cover)}`,
    file: `http://127.0.0.1:${FILES_PORT}/${encodeURIComponent(b.file)}`,
    addedAt: now - (40 - i) * DAY,
    lastReadAt: progress[i] ? now - i * DAY * 0.7 - 3_600_000 : null,
    location: null,
    progress: progress[i],
    page: null,
    totalPages: null,
    syncEnabled: true,
    syncedAt: now - 2 * 60_000,
    folderId: null,
    tags: [],
    details: {},
  }))
}

/** Reading on most days of the last year, the same every time, for the statistics and their widgets. */
function demoSessions(books) {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const sessions = []
  for (let day = 0; day < 365; day++) {
    if (day > 11 && random() < 0.3) continue
    const book = books[Math.floor(day / 45) % books.length]
    const seconds = Math.round(600 + random() * 4200)
    const endedAt = now - day * DAY - 3_600_000
    const words = Math.round((seconds / 60) * (225 + random() * 50))
    sessions.push({
      id: `demo-session-${day}`, bookId: book.id, title: book.title, author: book.author, mode: 'read',
      startedAt: endedAt - seconds * 1000, endedAt, seconds, words, pages: Math.round(words / 280), from: 0.1, to: 0.12,
      offset: -new Date(endedAt).getTimezoneOffset(),
    })
  }
  return sessions
}

/** Serve the demo books and covers to the page. */
function serveBooks() {
  const types = { '.epub': 'application/epub+zip', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' }
  const server = createServer((req, res) => {
    const file = join(BOOKS, decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    if (!file.startsWith(BOOKS) || !existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'access-control-allow-origin': '*' })
    createReadStream(file).pipe(res)
  })
  return new Promise((resolve) => server.listen(FILES_PORT, '127.0.0.1', () => resolve(server)))
}

// ---------------------------------------------------------------------------------------------- devices

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

/** Google Play wants 9:16 (or 16:9) shots at least 1080 wide; Microsoft's desktop shots are 16:9. */
const DEVICES = {
  phone: { width: 432, height: 768, deviceScaleFactor: 2.5, mobile: true },
  // As tall as phones are, for the README, where it is shown as one.
  'phone-tall': { width: 412, height: 916, deviceScaleFactor: 2.5, mobile: true },
  // Upright: on Android the reader has one column of text, which a tablet held sideways stretches too wide.
  tablet: { width: 720, height: 1280, deviceScaleFactor: 1.5, mobile: true },
  // A small window, so that its words can be read in the store.
  desktop: { width: 1120, height: 630, deviceScaleFactor: 1920 / 1120, mobile: false },
}

async function setDevice(tab, name) {
  const d = DEVICES[name]
  await tab.send('Emulation.setDeviceMetricsOverride', {
    width: d.width,
    height: d.height,
    deviceScaleFactor: d.deviceScaleFactor,
    mobile: d.mobile,
    screenWidth: d.width,
    screenHeight: d.height,
  })
  await tab.send('Emulation.setTouchEmulationEnabled', d.mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false })
  await tab.send('Network.setUserAgentOverride', {
    userAgent: d.mobile ? ANDROID_UA : (await tab.send('Browser.getVersion')).userAgent.replace('HeadlessChrome', 'Chrome'),
  })
}

/** Start the app afresh: an empty localStorage but for the given settings, and the demo data. */
async function start(tab, device, { settings = {}, extra = {} } = {}) {
  await setDevice(tab, device)
  await tab.send('Page.navigate', { url: 'about:blank' })
  await wait(100)
  await tab.send('Storage.clearDataForOrigin', { origin: APP.slice(0, -1), storageTypes: 'local_storage' })
  settings = { ...DEVICES[device].settings, ...settings }
  const books = demoLibrary()
  const demo = { version: VERSION, books, sessions: demoSessions(books), characters: extra.characters ?? {}, places: extra.places }
  const setup = `
    if (location.href.startsWith(${JSON.stringify(APP)}) && !localStorage.getItem('demo.started')) {
      localStorage.setItem('demo.started', '1')
      localStorage.setItem('readahead.language', ${JSON.stringify(LANG)})
      localStorage.setItem('readahead:whatsNew:seen', ${JSON.stringify(VERSION)})
      localStorage.setItem('readahead:update:lastCheck', String(Date.now()))
      localStorage.setItem('readahead.settings', ${JSON.stringify(JSON.stringify(settings))})
    }
    if (location.href.startsWith(${JSON.stringify(APP)})) {
      window.__DEMO__ = ${JSON.stringify(demo)};
      ${readFileSync(join(HERE, 'fake-backend.js'), 'utf8')}
    }
  `
  if (tab.setupId) await tab.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: tab.setupId })
  tab.setupId = (await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: setup })).identifier
  await tab.send('Page.navigate', { url: APP })
  await tab.until(() => document.querySelector('.book-card, .card, [data-book]'), 'the library')
  await wait(800)
}

// ------------------------------------------------------------------------------------------ in the reader

/** Helpers put in the page: finding a phrase in the open book, selecting it, keeping a highlight on it. */
const HELPERS = `window.__shots ??= (() => {
  const view = () => document.querySelector('foliate-view')
  // Curly quotes and dashes count as plain ones, one character for one, so places in the text stay the same.
  const plain = (s) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u00a0/g, ' ')
  /** A phrase in the open chapter, also across italics and other breaks in the text. */
  function find(phrase) {
    for (const { doc, index } of view().renderer.getContents()) {
      const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      const nodes = []
      let text = ''
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        nodes.push({ n, from: text.length })
        text += n.data
      }
      const at = plain(text).indexOf(plain(phrase))
      if (at < 0) continue
      const point = (offset) => {
        const i = nodes.findLastIndex((x) => x.from <= offset)
        return [nodes[i].n, offset - nodes[i].from]
      }
      const range = doc.createRange()
      range.setStart(...point(at))
      range.setEnd(...point(at + phrase.length - 1))
      range.setEnd(range.endContainer, range.endOffset + 1)
      return { doc, index, range }
    }
    throw new Error('Not on the page: ' + phrase)
  }
  return {
    view,
    find,
    async section(part) {
      const i = view().book.sections.findIndex((s) => s.id.includes(part))
      if (i < 0) throw new Error('No section ' + part)
      await view().goTo(i)
    },
    /** Where a phrase is, as the reader keeps it. */
    place(phrase) {
      const { index, range } = find(phrase)
      return { cfi: view().getCFI(index, range), section: index, text: range.toString() }
    },
    select(phrase, mouse) {
      const { doc, range } = find(phrase)
      const sel = doc.getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      if (mouse) {
        const r = range.getBoundingClientRect()
        doc.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: r.right, clientY: r.bottom }))
      }
    },
  }
})()`

/** The book's page in the library (a tap on its cover there). */
async function bookPage(tab, title) {
  await tab.run((t) => {
    const card = [...document.querySelectorAll('article[data-book]')].find((c) => c.textContent.includes(t))
    card.querySelector('button.cover').click()
  }, title)
  await tab.until(() => document.querySelector('section.book button.read'), 'the book page')
  await wait(500)
}

async function openBook(tab, title) {
  await bookPage(tab, title)
  await tab.click('section.book button.read')
  await tab.until(() => document.querySelector('foliate-view')?.renderer?.getContents?.().length, 'the book to open')
  await tab.run(HELPERS)
  await wait(900)
}

/** Out of the book (to its page) and into it again: the reader then draws what was stored meanwhile. */
async function reopen(tab, title) {
  await wait(500)
  await tab.click(button('reader.library'))
  await tab.until(() => !document.querySelector('foliate-view') && document.querySelector('section.book button.read'), 'the book page')
  await wait(400)
  await tab.click('section.book button.read')
  await tab.until(() => document.querySelector('foliate-view')?.renderer?.getContents?.().length, 'the book to open')
  await tab.run(HELPERS)
  await wait(900)
}

async function goTo(tab, section, phrase) {
  await tab.run(async (s) => window.__shots.section(s), section)
  await wait(400)
  if (phrase)
    await tab.run(async (p) => {
      const { index, range } = window.__shots.find(p)
      await window.__shots.view().goTo(window.__shots.view().getCFI(index, range))
    }, phrase)
  await wait(700)
}

/** A real tap (or click) at a point of the window, in CSS pixels. */
async function tapAt(tab, x, y) {
  for (const type of ['mousePressed', 'mouseReleased'])
    await tab.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  await wait(500)
}

async function tapMiddle(tab, device) {
  const d = DEVICES[device]
  await tapAt(tab, d.width / 2, d.height / 2)
}

/**
 * Store highlights (with notes) and characters (with quotes) for the open book, at the places of their phrases
 * in the chapter on screen, the way the app stores them.
 */
async function seed(tab, bookId, { highlights = [], characters = [] }) {
  await tab.run(
    async (bookId, highlights, characters, here) => {
      const call = window.__TAURI_INTERNALS__.invoke
      const at = Date.now() - 86_400_000
      for (const [i, h] of highlights.entries()) {
        const p = window.__shots.place(h.phrase)
        await call('save_highlight', {
          bookId, cfi: p.cfi, section: p.section, color: h.color ?? 'yellow', style: h.style ?? 'highlight',
          text: p.text, progress: here, createdAt: at + i * 60_000, note: h.note ?? null,
        })
      }
      for (const [i, c] of characters.entries()) {
        const quotes = (c.quotes ?? []).map((q) => ({ ...window.__shots.place(q), progress: here }))
        const first = c.at ? window.__shots.place(c.at) : null
        await call('save_character', {
          bookId,
          character: {
            id: `demo-character-${i}`, name: c.name, aliases: (c.aliases ?? []).join('\n'), about: c.about ?? '',
            quotes: quotes.length ? JSON.stringify(quotes.map(({ cfi, text, progress }) => ({ cfi, text, progress }))) : '',
            cfi: first?.cfi ?? null, progress: first ? 0.01 + i * 0.002 : null, createdAt: at + i * 60_000, updatedAt: at + i * 60_000,
          },
        })
      }
    },
    bookId, highlights, characters, STORY.at,
  )
}

// ----------------------------------------------------------------------------------------------- the demo


/** Pride and Prejudice, chapter 3: highlights and notes. */
const PRIDE_NOTES = [
  { phrase: 'She is tolerable; but not handsome enough to tempt me', color: 'pink', note: 'Darcy, at the Meryton ball. Ouch.' },
  { phrase: 'He was the proudest, most disagreeable man in the world', color: 'yellow' },
  { phrase: 'His sisters were fine women, with an air of decided fashion', color: 'blue', style: 'underline' },
  { phrase: 'Mr. Bingley was good looking and gentleman-like', color: 'green', note: 'First impressions, chapter 3' },
]

/** Its people, in the reader's own words. */
const PRIDE_PEOPLE = [
  { name: 'Elizabeth Bennet', aliases: ['Lizzy', 'Eliza', 'Miss Elizabeth'], at: 'Elizabeth Bennet had been obliged',
    about: 'Second of the five Bennet sisters. Quick, witty, and sure of her first impressions, of Mr. Darcy above all.' },
  { name: 'Mr. Darcy', aliases: ['Darcy', 'Fitzwilliam Darcy'], at: 'Mr. Darcy soon drew the attention',
    about: 'Bingley’s friend: very rich, very proud. Owns Pemberley in Derbyshire.',
    quotes: ['She is tolerable; but not handsome enough to tempt me'] },
  { name: 'Jane Bennet', aliases: ['Jane', 'Miss Bennet'], about: 'The eldest sister, gentle, who thinks well of everyone.' },
  { name: 'Mr. Bingley', aliases: ['Bingley', 'Charles Bingley'], at: 'Mr. Bingley was good looking',
    about: 'Young, rich and friendly. Has taken Netherfield Park.' },
  { name: 'Mrs. Bennet', aliases: [], about: 'Their mother, set on marrying her daughters well.' },
  { name: 'Mr. Bennet', aliases: [], about: 'Their father: dry, ironic, happiest in his library.' },
]

/** Anna Karenina, part 1, chapter 22: the ball. */
const RUSSIAN = {
  title: 'Анна Каренина', section: 'chapter-22', top: 'Кити видела каждый день Анну', at: 0.671,
  notes: [
    { phrase: 'Анна умышленно не ответила на поклон Вронского', color: 'pink', note: 'Бал. Заметила и сделала вид, что нет.' },
    { phrase: 'Она стояла, как и всегда, чрезвычайно прямо держась', color: 'yellow' },
    { phrase: 'это была только рамка, и была видна только она', color: 'blue', style: 'underline' },
    { phrase: 'Кити видела каждый день Анну, была влюблена в нее', color: 'green', note: 'Кити ещё восхищается ею' },
  ],
  people: [
    { name: 'Анна Каренина', aliases: ['Анна Аркадьевна', 'Каренина'], at: 'Каренина тут, кажется',
      about: 'Сестра Стивы, жена петербургского сановника. Приехала в Москву мирить брата с Долли.',
      quotes: ['Я не танцую, когда можно не танцевать'] },
    { name: 'Кити Щербацкая', aliases: ['Кити', 'Княжна'], at: 'Кити с матерью входила',
      about: 'Младшая сестра Долли. Ждёт предложения от Вронского, отказала Левину.' },
    { name: 'Алексей Вронский', aliases: ['Вронский'], at: 'В это время подходил Вронский', about: 'Молодой граф, блестящий офицер.' },
    { name: 'Константин Левин', aliases: ['Левин', 'Костя'], about: 'Помещик, старый друг Стивы. Любит Кити.' },
    { name: 'Стива Облонский', aliases: ['Степан Аркадьич'], about: 'Брат Анны: добродушный, легкомысленный, всеми любимый.' },
    { name: 'Долли', aliases: ['Дарья Александровна'], about: 'Жена Стивы, старшая сестра Кити.' },
  ],
  selected: 'туалет никогда не мог быть виден на ней', selectedWide: 'На точеной крепкой шее была нитка жемчугу', person: 'Анна Каренина',
}

/** The book that is read, the chapter on screen, how far into the book that is, and what is picked out in it. */
const ENGLISH = {
  title: 'Pride and Prejudice', section: 'chapter-3', top: 'Mr. Bingley was good looking', at: 0.026,
  notes: PRIDE_NOTES, people: PRIDE_PEOPLE, selected: 'by his fine, tall person, handsome features, noble mien', person: 'Mr. Darcy',
}

const STORY = RU ? RUSSIAN : ENGLISH
const STORY_ID = 'demo-0'

const READING = { margins: 5, marginsChosen: true, font: 'literata', fontSize: 18 }

/** The book open at its chapter, with its notes and characters stored and drawn. */
async function story(tab, device, settings) {
  await start(tab, device, { settings: { ...READING, ...settings } })
  await openBook(tab, STORY.title)
  await goTo(tab, STORY.section)
  await seed(tab, STORY_ID, { highlights: STORY.notes, characters: STORY.people })
  await reopen(tab, STORY.title)
  await goTo(tab, STORY.section, STORY.top)
}

// ----------------------------------------------------------------------------------------------- scenes

const shot = (device, name) => join(RAW, device, `${name}.png`)

/** Show the reader's bars: a tap in the middle on a touch screen, the mouse along the bottom on a computer. */
async function showBars(tab, device) {
  const d = DEVICES[device]
  if (d.mobile) return tapMiddle(tab, device)
  for (const y of [d.height - 4, d.height - 20])
    await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: d.width - 40, y })
  await wait(500)
}

async function library(tab, device, theme, name = 'library') {
  // Not synced: the sign for it would be over the titles on the covers.
  await start(tab, device, { settings: { theme }, extra: { places: [] } })
  await tab.shoot(shot(device, name))
}

/** Reading with highlights; the menu over a selection; the characters; the notes. */
async function reading(tab, device, theme) {
  const mouse = !DEVICES[device].mobile
  // A computer's two pages end sooner than a phone's one does.
  const selected = (mouse && STORY.selectedWide) || STORY.selected
  await story(tab, device, { theme })
  await tab.shoot(shot(device, 'reading'))
  await tab.run((p, m) => window.__shots.select(p, m), selected, mouse)
  await wait(700)
  await tab.shoot(shot(device, 'selection'))
  await tab.run((p) => window.__shots.find(p).doc.getSelection().removeAllRanges(), selected)
  await wait(500)
  if (DEVICES[device].mobile) await tapMiddle(tab, device)
  await tab.click(button('reader.characters'))
  await wait(700)
  // The first of them is open already.
  await tab.run((name) => [...document.querySelectorAll('.characters button.head')].find((b) => b.textContent.includes(name) && b.ariaExpanded !== 'true')?.click(), STORY.person)
  // "Edit" there is not translated yet (CharacterList.svelte).
  if (RU) await tab.run(() => document.head.insertAdjacentHTML('beforeend', '<style>.characters .actions { display: none !important; }</style>'))
  await wait(600)
  await tab.shoot(shot(device, 'characters'))
  await tab.click(button('reader.notes'))
  await wait(700)
  await tab.shoot(shot(device, 'notes'))
}

async function themes(tab, device, theme) {
  await story(tab, device, { theme })
  await showBars(tab, device)
  await tab.click(button('reader.settings'))
  await wait(900)
  await tab.shoot(shot(device, 'themes'))
}

/** The same page in several themes, for the pictures of them. */
async function palette(tab, device) {
  for (const theme of ['light', 'sepia', 'mint', 'nord', 'dark']) {
    await story(tab, device, { theme })
    await tab.shoot(shot(device, `theme-${theme}`))
  }
}

/** Read aloud from the page on screen, the sentence being said marked. */
async function aloud(tab, device, theme) {
  await story(tab, device, { theme })
  // In English the chapter starts with "Mrs.", which the marking takes for the end of a sentence.
  if (RU) await goTo(tab, STORY.section)
  await showBars(tab, device)
  await tab.click(button('reader.readAloud'))
  await wait(700)
  // Its buttons are where the bar at the bottom was.
  if (DEVICES[device].mobile) await tapMiddle(tab, device)
  else await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: DEVICES[device].width / 2, y: DEVICES[device].height / 2 })
  await wait(3200)
  await tab.shoot(shot(device, 'aloud'))
}

async function stats(tab, device, theme) {
  await start(tab, device, { settings: { theme } })
  await tab.click(button('stats.title'))
  await wait(1800)
  await tab.shoot(shot(device, 'stats'))
}

async function sync(tab, device, theme) {
  await start(tab, device, { settings: { theme } })
  await tab.click(button('home.settings'))
  await wait(700)
  await tab.click('[role="tab"], button', word('set.tabSync')).catch(() => {})
  await wait(700)
  await tab.shoot(shot(device, 'sync'))
}

const SCENES = {
  'phone-library': (tab) => library(tab, 'phone', 'dark'),
  'phone-reading': (tab) => reading(tab, 'phone', 'dark'),
  'phone-themes': (tab) => themes(tab, 'phone', 'dark'),
  'phone-palette': (tab) => palette(tab, 'phone'),
  'phone-aloud': (tab) => aloud(tab, 'phone', 'dark'),
  'phone-stats': (tab) => stats(tab, 'phone', 'dark'),
  'phone-sync': (tab) => sync(tab, 'phone', 'dark'),
  // For the README.
  'phone-tall-themes': (tab) => themes(tab, 'phone-tall', 'nord'),
  'tablet-library': (tab) => library(tab, 'tablet', 'dark'),
  'tablet-reading': (tab) => reading(tab, 'tablet', 'dark'),
  'tablet-themes': (tab) => themes(tab, 'tablet', 'dark'),
  'tablet-palette': (tab) => palette(tab, 'tablet'),
  'tablet-stats': (tab) => stats(tab, 'tablet', 'dark'),
  'desktop-library': (tab) => library(tab, 'desktop', 'dark'),
  // For the online reader's share image.
  'desktop-library-dark': (tab) => library(tab, 'desktop', 'dark', 'library-dark'),
  'desktop-reading': (tab) => reading(tab, 'desktop', 'dark'),
  'desktop-palette': (tab) => palette(tab, 'desktop'),
  'desktop-aloud': (tab) => aloud(tab, 'desktop', 'dark'),
  'desktop-stats': (tab) => stats(tab, 'desktop', 'dark'),
  'desktop-sync': (tab) => sync(tab, 'desktop', 'dark'),
}

// ------------------------------------------------------------------------------------------------- main

const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const names = wanted.length ? wanted : Object.keys(SCENES)
const unknown = names.filter((n) => !SCENES[n])
if (unknown.length) throw new Error(`No scene called ${unknown.join(', ')}. Scenes: ${Object.keys(SCENES).join(', ')}`)
if (!existsSync(join(BOOKS, 'books.json'))) throw new Error(`No demo books: run python scripts/store/${RU ? 'books-ru' : 'books'}.py first.`)
await fetch(APP).catch(() => {
  throw new Error(`The app is not being served at ${APP}: run npm run dev first.`)
})

const files = await serveBooks()
const { tab, close } = await launch(join(HERE, '.cache', `browser${RU ? '-ru' : ''}${SLOT || ''}`), DEBUG_PORT)
try {
  for (const name of names) {
    console.log(name)
    // Opening a book in the headless browser now and then stops on a page laid out before it loaded: try again.
    for (let attempt = 1; ; attempt++) {
      try {
        await SCENES[name](tab)
        break
      } catch (e) {
        // What the screen showed when it went wrong.
        await tab.shoot(join(RAW, `failed${SLOT || ''}.png`)).catch(() => {})
        if (attempt === 3) throw e
        console.log(`  again (${e.message})`)
      }
    }
  }
} finally {
  close()
  files.close()
}
