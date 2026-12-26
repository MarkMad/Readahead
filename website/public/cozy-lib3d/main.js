// The library as a room one can walk in. scene.js has what happens there, stage.js draws it, and this has the reader's books.
import { canvasOf, clothOf, colourOf, drawCover, drawPlate, drawSpine, drawTitlePage, drawnPictures, linear } from './art.js'
import { groupsOf, matches, ranksOf } from './books.js'
import { createBuilder } from './build.js'
import { createPanel, createStick, tool } from './controls.js'
import { createEffects } from './effects.js'
import { icon } from './icons.js'
import { lookOf } from './light.js'
import { LOOK } from './look.js'
import { plan, sizeOf } from './plan.js'
import { createScene, newItem } from './scene.js'
import { createSound } from './sound.js'
import { createStage } from './stage.js'
import { wordsIn } from './words.js'

/** The book that was opened from here, to see it go back to its place. */
let opened = null
/** The keys that do something in the room, wherever the reader is. */
const KEYS = { chair: 'X', lamp: 'L', fire: 'F', cat: 'C' }
const WEATHERS = ['clear', 'rain', 'storm', 'snow']

export default {
  async onload(api) {
    const words = wordsIn(api.app.language)
    document.head.append(api.el('style', {}, LOOK))
    /** covers: what was seen of each, its shape and its colour, by the book's id. room: what is lit there. */
    const kept = (await api.data.load()) ?? {}
    kept.covers ??= {}
    kept.room = { lamp: true, bright: 0.8, fire: true, shelves: true, wire: true, candles: true, sound: false, loud: 0.6, ...kept.room }
    let room = null
    const place = {
      id: 'room',
      name: words.name,
      icon: 'library',
      open: (element) => {
        element.classList.add('full')
        room = createRoom(api, words, kept, element)
      },
      close: () => {
        room?.close()
        room = null
      },
    }
    // Before Readahead 0.18 a plugin could not take the place of the shelf: there it is a page of its own.
    if (api.addLibraryView) api.addLibraryView(place)
    else api.addPage({ ...place, where: 'library' })
  },
}

function createRoom(api, words, kept, element) {
  const { el, settings, library } = api
  const { mobile } = api.app
  const state = kept.room
  const motion = () => !document.documentElement.classList.contains('no-motion')

  let items = new Map()
  let folders = []
  let layout = null
  let furnished = null
  let stage = null
  let shapes = null
  let closed = false
  let time = 0
  const effects = createEffects()
  const sound = createSound()
  effects.onThunder = () => sound.thunder()

  // ---- What lies over it

  const canvas = el('canvas', { tabindex: 0, role: 'application', 'aria-label': words.shelves })
  const search = el('input', { type: 'search', placeholder: words.search, 'aria-label': words.search, oninput: () => find(), onkeydown: (e) => nextFound(e) })
  const count = el('span', { class: 'count ra-quiet', hidden: true, 'aria-live': 'polite' })
  const groups = el('select', { 'aria-label': words.goTo, onchange: () => goTo(groups.value) })
  const toGroup = el('label', {}, el('span', {}, words.goTo), groups)
  const bar = el('div', { class: 'bar glass' }, search, count, toGroup)
  const loud = tool(api, state.sound ? 'sound' : 'silent', words.sound, () => {
    state.sound = !state.sound
    changed()
  })
  const more = tool(api, 'room', words.room, () => (panel ? closePanel() : openPanel()), { 'aria-expanded': 'false' })
  const tools = el('div', { class: 'tools glass' }, loud, more)
  const chair = tool(api, 'chair', `${words.sit} (X)`, () => press('chair'))
  const dock = el('div', { class: 'dock glass' },
    tool(api, 'left', words.previous, () => scene.beside(-1)),
    tool(api, 'whole', words.whole, () => scene.start()),
    chair,
    tool(api, 'lamp', `${words.things.lamp} (L)`, () => press('lamp')),
    tool(api, 'right', words.next, () => scene.beside(1)))
  const tip = el('div', { class: 'tip glass', hidden: true, 'aria-live': 'polite' })
  const note = el('div', { class: 'note glass gone' })
  /** What a key does here, such as X to sit down. */
  const prompt = el('div', { class: 'prompt glass gone' })
  const veil = el('div', { class: 'veil dark on' })
  const root = el('div', { class: 'room' }, canvas, bar, tools, dock, tip, note, prompt, veil)
  let card = null
  let panel = null

  const scene = createScene(canvas, {
    hover(what, at) {
      tip.hidden = !what || !at
      if (tip.hidden) return
      const { book } = what
      const text = book ? book.title : tipOf(what.id)
      if (!text) return void (tip.hidden = true)
      const key = `${book?.id ?? what.id}${text}`
      if (tip.dataset.key !== key) {
        tip.dataset.key = key
        tip.replaceChildren(text, book ? el('span', {}, book.author) : '')
      }
      const half = tip.offsetWidth / 2 + 6
      const x = Math.min(root.clientWidth - half, Math.max(half, at.x))
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(tip.offsetHeight + 6, at.y))}px) translate(-50%, -100%)`
    },
    take(item) {
      hush()
      closePanel()
      for (const over of [bar, tools, stick]) over?.classList.add('gone')
      showCard(item)
      dress(item)
      sound.book()
    },
    back() {
      card?.remove()
      card = null
      for (const over of [bar, tools, dock, stick]) over?.classList.remove('gone')
      measure()
      sound.book()
    },
    open() {
      card?.classList.add('gone')
      dock.classList.add('gone')
      sound.page()
    },
    burnStart() {
      card?.remove()
      card = null
      for (const over of [bar, tools, dock, stick]) over?.classList.remove('gone')
      measure()
      sound.toss()
    },
    ignite(at) {
      if (!state.fire) {
        state.fire = true
        changed()
      }
      effects.ignite(at)
      sound.burn()
      scene.stir()
    },
    async done({ book }) {
      veil.classList.remove('dark')
      veil.classList.add('on')
      if (motion()) await new Promise((r) => setTimeout(r, 430))
      opened = book.id
      try {
        await library.open(book.id)
      } catch (e) {
        opened = null
        veil.classList.remove('on')
        scene.putBack()
        api.notice(`${words.notOpened}: ${e.message}`)
      }
    },
    press,
    actions(list, sitting) {
      chair.title = `${sitting ? words.stand : words.sit} (X)`
      chair.setAttribute('aria-label', sitting ? words.stand : words.sit)
      chair.setAttribute('aria-pressed', sitting)
      const shown = list.filter((id) => id !== 'burn' || library.remove)
      prompt.classList.toggle('gone', !shown.length)
      if (!shown.length) return
      prompt.replaceChildren(...shown.map((id) => actionButton(id)))
    },
    need: paint,
  }, { mobile, motion, state, effects })
  const stick = mobile
    ? createStick(api, (x, y) => {
        Object.assign(scene.walker.stick, { x, y })
        scene.stir()
      })
    : null
  if (stick) root.insertBefore(stick, tip)
  element.append(root)

  // ---- Things in the room

  let burningAsk = false
  async function burnHeld() {
    const item = scene.held
    if (!item || !library.remove || burningAsk) return
    burningAsk = true
    let removed = false
    try {
      removed = await library.remove(item.book.id)
    } catch (e) {
      api.notice(e.message)
    } finally {
      burningAsk = false
    }
    if (removed && !closed) scene.burn(item)
    canvas.focus({ preventScroll: true })
  }

  function actionButton(id) {
    const book = scene.held?.book
    const reading = book && Math.round(book.progress * 100) > 0 && Math.round(book.progress * 100) < 99
    const meta = {
      read: ['↵', reading ? words.goOn : words.read, () => scene.open()],
      burn: ['F', words.burn, burnHeld],
      back: ['Esc', words.back, () => scene.putBack()],
      take: ['↵', words.take, () => scene.hover && scene.take(scene.hover)],
      seat: ['X', words.stand, () => press('chair')],
      chair: ['X', words.tips.chair, () => press('chair')],
      fire: ['F', state.fire ? words.tips.fire : words.tips.light, () => press('fire')],
      lamp: ['L', words.tips.lamp, () => press('lamp')],
      cat: ['C', words.tips.cat, () => press('cat')],
    }[id]
    const [key, label, run] = meta
    return el('button', {
      type: 'button',
      class: id === 'burn' ? 'act burn' : 'act',
      onclick: () => {
        run()
        canvas.focus({ preventScroll: true })
      },
    }, el('kbd', {}, key), label)
  }

  function tipOf(id) {
    const { tips } = words
    if (id === 'fire') return scene.held && library.remove ? words.burn : state.fire ? tips.fire : tips.light
    if (id === 'chair') return scene.walker.sitting ? '' : tips.chair
    return tips[id]
  }
  function press(id) {
    const { room } = scene
    if (id === 'lamp') {
      const [x, y, z] = room.chain
      scene.touch([x, y - 0.14, z], () => {
        state.lamp = !state.lamp
        changed()
        sound.click()
      })
    } else if (id === 'fire') {
      if (scene.held && library.remove) return void burnHeld()
      if (state.fire) {
        effects.stoke(room.fire)
        sound.stoke()
        scene.stir()
      } else {
        state.fire = true
        changed()
      }
    } else if (id === 'candles') {
      state.candles = !state.candles
      changed()
    } else if (id === 'cat') {
      const [x, , z] = room.cat.at
      scene.touch([x, 0.16, z], () => {
        scene.pet()
        sound.purr()
      })
    } else if (id === 'chair') scene.walker.sitting ? scene.stand() : scene.sit()
    else if (id === 'window') {
      const next = WEATHERS[(WEATHERS.indexOf(settings.get('weather')) + 1) % WEATHERS.length]
      settings.set('weather', next)
      say(words.weathers[next], 1600)
    } else if (id === 'clock') say(new Date().toLocaleTimeString(api.app.language, { hour: '2-digit', minute: '2-digit' }), 2500)
    else if (id === 'mug') say(words.tea, 2500)
  }
  /** Something is lit, put out, or sounds: keep it for the next time. */
  let saving = 0
  function changed() {
    hearing()
    scene.stir()
    clearTimeout(saving)
    saving = setTimeout(() => api.data.save(kept), 500)
  }
  function hearing() {
    loud.replaceChildren(icon(state.sound ? 'sound' : 'silent'))
    loud.setAttribute('aria-pressed', state.sound)
    const weather = settings.get('weather')
    sound.set(state.sound && !document.hidden ? { rain: weather === 'rain' || weather === 'storm', fire: state.fire } : null, state.loud)
  }
  function openPanel() {
    panel = createPanel(api, words, state, changed, () => {
      closePanel()
      more.focus()
    })
    more.setAttribute('aria-expanded', 'true')
    root.insertBefore(panel, veil)
  }
  function closePanel() {
    panel?.remove()
    panel = null
    more.setAttribute('aria-expanded', 'false')
  }

  // ---- Pictures of the books

  const spineCanvas = canvasOf(512, 96)
  const coverCanvas = canvasOf(256, 384)
  const asked = new Set()
  let coming = 0

  /** The pictures for the books in sight, the nearest first: a few spines each time, and the covers as they come. */
  function paint(seen) {
    time++
    const until = performance.now() + (mobile ? 5 : 8)
    let [spines, covers] = [stage.spines.most * 0.9, stage.covers.most * 0.9]
    for (const item of seen) {
      const { book, place } = item
      const front = place.front || place.table
      // Beyond what there is room for, a picture is used only if it is still there.
      const wanted = (front ? covers-- : spines--) > 0
      item.spine = stage.spines.at(book.id, wanted && time)
      if (item.spine < 0 && wanted && (!front || item.taken) && performance.now() < until) {
        drawSpine(spineCanvas, book, item.size, item.rgb)
        if (stage.spines.put(book.id, spineCanvas, time)) item.spine = stage.spines.at(book.id, time)
      }
      if (item.spine < 0 && wanted && !front) scene.stir()
      item.cover = front ? stage.covers.at(book.id, wanted && time) : -1
      if (front && wanted && item.cover < 0) askCover(item)
    }
  }
  function askCover(item) {
    const { id } = item.book
    if (asked.has(id) || coming >= 4) return
    asked.add(id)
    coming++
    coverOf(item)
      .then((picture) => {
        if (closed || !stage) return
        if (picture) coverCanvas.getContext('2d').drawImage(picture, 0, 0, 256, 384)
        else drawCover(coverCanvas, item.book, item.rgb)
        picture?.close()
        stage.covers.put(id, coverCanvas, time)
      })
      .finally(() => {
        coming--
        asked.delete(id)
        scene.stir()
      })
  }
  /** The picture on a book's cover, or null. What it looks like is remembered. */
  async function coverOf({ book }) {
    let picture = null
    try {
      const blob = await library.cover(book.id)
      if (blob) picture = await createImageBitmap(blob)
    } catch {
      // A cover that cannot be read is no cover.
    }
    kept.covers[book.id] = picture ? [Math.round((picture.width / picture.height) * 1000) / 1000, ...colourOf(picture)] : [0]
    return picture
  }
  /** The large cover and the first page, for the book in the hand. */
  async function dress(item) {
    const [w, h] = [720, Math.round((720 * item.size.h) / item.size.d)]
    const page = canvasOf(w, h)
    drawTitlePage(page, item.book)
    item.close = false
    const picture = await coverOf(item)
    if (closed || !stage || scene.held !== item) return picture?.close()
    let front = picture
    if (!picture) drawCover((front = canvasOf(w, h)), item.book, item.rgb)
    stage.setHeld(front, page)
    picture?.close()
    item.close = true
    scene.stir()
  }

  // ---- The books and their places

  let arranging = 0
  let arranged = Promise.resolve()
  /** One at a time, so that every book has a place when it is done. Of those that wait, only the last is needed. */
  function arrange() {
    const mine = ++arranging
    arranged = arranged.then(() => !closed && (mine === arranging || !layout) && build())
    return arranged
  }
  async function build() {
    const books = [...items.values()].map((i) => i.book)
    const ranks = ranksOf(books)
    for (const item of items.values()) {
      const seen = kept.covers[item.book.id]
      const size = sizeOf(item.book, seen?.[0] || undefined)
      const rgb = seen?.[0] ? seen.slice(1) : clothOf(item.book)
      if (item.rgb && (item.rgb.join() !== rgb.join() || item.size.t !== size.t || item.size.h !== size.h)) stage?.spines.drop(item.book.id)
      Object.assign(item, { size, rgb, colour: linear(rgb), ribbon: item.book.progress > 0 && item.book.progress < 0.99 })
    }
    const list = groupsOf(books, folders, settings.get('group'), settings.get('order'), words)
    // The book that is being read lies by the armchair.
    const reading = books.filter((b) => b.lastReadAt && b.progress > 0 && b.progress < 0.99 && !b.read).sort((a, b) => b.lastReadAt - a.lastReadAt)[0]
    const next = plan(list.map((g) => ({ ...g, books: g.books.map((b) => ({ id: b.id, size: items.get(b.id).size, rank: ranks.get(b.id) })) })), reading?.id)
    const { wall, plates, props } = next
    const made = await shapes.room({ wall, plates: plates.map(({ name, x, y, middle }) => ({ name, x, y, middle })), props })
    if (closed) return
    layout = next
    furnished = made
    for (const item of items.values()) item.place = layout.places.get(item.book.id) ?? { ...made.table, y: made.table.y + item.size.t / 2, table: true }
    furnish()
    groups.replaceChildren(...[...layout.starts.keys()].map((name) => el('option', { value: name }, name)))
    toGroup.hidden = layout.starts.size < 2
    scene.setBooks([...items.values()], furnished)
  }
  function furnish() {
    if (!stage || !layout) return
    const plates = layout.plates.map(({ name }) => {
      const picture = canvasOf(...stage.PLATE)
      drawPlate(picture, name)
      return picture
    })
    stage.setRoom(furnished, plates)
  }
  function goTo(name) {
    const start = layout.starts.get(name)
    if (start) scene.goBefore(start.x)
  }

  async function load() {
    const [books, all] = await Promise.all([library.books(), library.folders?.() ?? []])
    if (closed) return
    folders = all
    const next = new Map()
    for (const book of books) {
      const item = items.get(book.id) ?? newItem(book)
      item.book = book
      next.set(book.id, item)
    }
    items = next
    for (const id of Object.keys(kept.covers)) if (!items.has(id)) delete kept.covers[id]
    // How a book looks depends on its cover, so all of them are looked at once.
    const unseen = [...items.values()].filter((i) => !kept.covers[i.book.id])
    if (unseen.length) {
      const looking = Promise.all(
        Array.from({ length: 4 }, async () => {
          while (unseen.length && !closed) (await coverOf(unseen.shift()))?.close()
        }),
      ).then(() => !closed && api.data.save(kept))
      // A large library does not wait for the last of them: it is put in order again when they are there.
      const inTime = await Promise.race([looking.then(() => true), new Promise((r) => setTimeout(r, 1500, false))])
      if (!inTime) looking.then(() => !closed && arrange())
    }
    if (closed) return
    await arrange()
    if (!closed) find(false)
  }

  // ---- Finding

  let found = []
  let at = -1
  function find(move = true) {
    const wanted = search.value.trim()
    found = []
    for (const item of items.values()) {
      item.found = !wanted || matches(item.book, wanted)
      if (wanted && item.found) found.push(item)
    }
    found.sort((a, b) => a.place.x - b.place.x)
    at = -1
    count.hidden = !wanted
    count.textContent = words.found(found.length)
    scene.setSearch(!!wanted)
    if (move && found.length) scene.show(found[0])
  }
  function nextFound(e) {
    if (e.key === 'Escape' && search.value) {
      search.value = ''
      find()
      e.preventDefault()
    }
    if (e.key !== 'Enter' || !found.length) return
    at = (at + 1) % found.length
    scene.take(found[at])
  }

  // ---- What is said over the room

  function showCard({ book }) {
    card?.remove()
    const about = [book.series && `${book.series}${book.seriesIndex ? ` ${book.seriesIndex}` : ''}`, book.totalPages && words.pages(book.totalPages), book.format.toUpperCase()]
    const text = book.description && new DOMParser().parseFromString(book.description, 'text/html').body.textContent.trim()
    const percent = Math.round(book.progress * 100)
    card = el('div', { class: 'card glass', role: 'dialog', 'aria-label': book.title },
      el('button', { class: 'ghost close', 'aria-label': words.back, title: words.back, onclick: () => (scene.putBack(), canvas.focus()) }, '✕'),
      el('h1', {}, book.title),
      book.author && el('p', {}, book.author),
      el('p', { class: 'ra-quiet' }, about.filter(Boolean).join(' · ')),
      percent > 0 && el('div', { class: 'going', title: `${percent}%` }, el('i', { style: `width: ${percent}%` })),
      text && el('p', { class: 'about ra-quiet' }, text),
      el('div', { class: 'buttons' },
        el('button', { class: 'ra-main', onclick: () => scene.open() }, percent > 0 && percent < 99 ? words.goOn : words.read),
        library.show && el('button', { onclick: () => library.show(book.id) }, words.details),
        library.remove && el('button', { class: 'burn', title: `${words.burn} (F)`, 'aria-label': words.burn, onclick: burnHeld }, icon('fire', 17))))
    root.insertBefore(card, veil)
    measure()
  }
  function measure() {
    const [w, h] = [root.clientWidth, root.clientHeight]
    if (!w || !h) return
    const narrow = w < 640 && h > w * 0.8
    root.classList.toggle('narrow', narrow)
    // On a narrow screen the card is at the bottom, and the buttons over it.
    const low = card && narrow ? card.offsetHeight : 0
    root.style.setProperty('--card', `${low}px`)
    const over = (low + 58) / h
    const free = card && (narrow ? { x: 0.5, y: (1 - over) / 2, w: 1, h: 1 - over } : { x: (1 - (card.offsetWidth + 22) / w) / 2, y: 0.47, w: 1 - (card.offsetWidth + 22) / w, h: 1 })
    if (free) scene.setArea(free)
    scene.resize()
  }
  let quiet = 0
  function say(text, ms) {
    note.textContent = text
    note.classList.remove('gone')
    clearTimeout(quiet)
    if (ms) quiet = setTimeout(hush, ms)
  }
  const hush = () => note.classList.add('gone')

  // ---- From the start to the end

  const pictures = drawnPictures()
  let hand = null
  const redress = () => {
    state.still = !settings.get('alive')
    scene.setLook(lookOf(settings.get))
  }
  async function prepare() {
    try {
      stage = createStage(canvas, { mobile, drawn: pictures, parts: await moving })
    } catch (e) {
      stage = null
      veil.classList.remove('on')
      say(words.cannot)
      console.warn(e)
      return
    }
    if (hand) stage.setHand(hand)
    redress()
    furnish()
    scene.use(stage)
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    if (closed) return
    scene.stop()
    stage = null
  })
  canvas.addEventListener('webglcontextrestored', () => !closed && prepare())
  // After a press of the mouse on a button the keys still walk.
  dock.addEventListener('click', (e) => e.detail && canvas.focus({ preventScroll: true }))
  root.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.target.closest('input, select')) return
    const id = Object.keys(KEYS).find((id) => e.code === `Key${KEYS[id]}`)
    // A cat can be stroked only from near.
    if (!id || (id === 'cat' && !scene.nearby.includes('cat'))) return
    press(id)
    e.preventDefault()
  })
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !scene.held) return
    scene.putBack()
    canvas.focus()
    e.preventDefault()
  })
  const size = new ResizeObserver(measure)
  size.observe(root)
  const theme = new MutationObserver(() => stage && redress())
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-theme'] })
  document.addEventListener('visibilitychange', hearing)
  let later = 0
  const listening = [
    settings.onChange((which) => {
      if (which.includes('group') || which.includes('order')) arrange()
      if (stage) redress()
      hearing()
    }),
    api.on('library', () => {
      clearTimeout(later)
      later = setTimeout(load, 250)
    }),
  ]

  const from = opened
  opened = null
  let moving = null
  async function begin() {
    shapes = await createBuilder(api)
    if (closed) return shapes.close()
    moving = shapes.parts()
    const loading = load()
    await prepare()
    if (closed || !stage) return
    await loading
    if (closed) return
    const lately = [...items.values()].sort((a, b) => (b.book.lastReadAt ?? 0) - (a.book.lastReadAt ?? 0)).find((i) => !i.place.table)
    const back = items.get(from)
    measure()
    scene.start(lately?.book.lastReadAt ? lately : null)
    if (back && motion()) scene.returned(back)
    // The first picture takes longest: it is shown when it is there.
    requestAnimationFrame(() => requestAnimationFrame(() => veil.classList.remove('on')))
    canvas.focus({ preventScroll: true })
    hearing()
    if (!items.size) say(words.empty)
    else if (!kept.walked) {
      say(mobile ? words.walkTouch : words.walk, 11000)
      kept.walked = true
      api.data.save(kept)
    }
    hand = await shapes.hand()
    if (closed || !stage) return
    stage.setHand(hand)
    scene.stir()
  }
  begin()

  return {
    scene,
    close() {
      closed = true
      for (const timer of [later, quiet, saving]) clearTimeout(timer)
      for (const stop of listening) stop()
      size.disconnect()
      theme.disconnect()
      document.removeEventListener('visibilitychange', hearing)
      sound.close()
      shapes?.close()
      scene.stop()
      stage?.gl.getExtension('WEBGL_lose_context')?.loseContext()
      root.remove()
    },
  }
}
