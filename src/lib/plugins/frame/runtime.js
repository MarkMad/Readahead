// The app's side of a plugin's frame (served by src-tauri/src/plugins/serve.rs, which also keeps it off the network). It
// takes away what the system put in the frame, waits for the app to hand over a port, and gives the plugin the API: every
// call goes over the port, and the app's side (calls.ts) decides whether it is allowed.

// ---- What a plugin does not get
//
// The page's policy stops most ways out of the frame. These are the ones it does not cover. All of this has to happen
// before any of the plugin's code runs, and only holds because a plugin cannot make itself a fresh page (trusted types).

const drop = (from, name) => {
  try {
    delete from[name]
    if (from[name] !== undefined) Object.defineProperty(from, name, { value: undefined })
  } catch {
    // Tauri's own object cannot be taken away. It gets no answer: this page's origin is no one's.
  }
}
// Windows' webview puts Tauri's bridge in every frame, and Android's the app's own helpers (MainActivity.kt). WebRTC and
// WebTransport are networks no policy covers.
for (const name of Object.getOwnPropertyNames(window))
  if (/^(__TAURI|__READAHEAD|Readahead|ipc$|chrome$|(webkit)?RTC|WebTransport)/.test(name)) drop(window, name)
/** What a thread starts with: it puts away what a plugin does not get, then loads the plugin's file, and says how that went. */
const THREAD = `trustedTypes.createPolicy('thread', {})
for (let from = self; from; from = Object.getPrototypeOf(from))
  for (const name of Object.getOwnPropertyNames(from))
    if (/^((webkit)?RTC|WebTransport|Worker$|SharedWorker$|trustedTypes$)/.test(name)) {
      delete from[name]
      if (name in from) Object.defineProperty(from, name, { value: undefined })
    }
addEventListener('unhandledrejection', (e) => setTimeout(() => { throw e.reason }))
addEventListener('message', ({ data, ports: [port] }) => {
  import(data).then(() => port.postMessage(''), (e) => port.postMessage(String(e?.message ?? e) || 'It could not be loaded'))
}, { once: true })`
// Threads are started here (`startThread`), and only with this. A plugin cannot start one itself: that takes an address
// made by a policy, and the page allows no other than this one (`trusted-types`). The address is made now and the policy
// let go of: later, the plugin could have put something of its own in place of what is used here.
const THREAD_START = trustedTypes
  .createPolicy('thread', { createScriptURL: (url) => url })
  .createScriptURL(URL.createObjectURL(new Blob([THREAD], { type: 'text/javascript' })))
const Thread = Worker
for (const name of ['Worker', 'SharedWorker']) drop(window, name)

// Other ways to make elements than the two below.
for (const name of ['XSLTProcessor', 'DOMParser']) drop(window, name)
for (const from of [Element, ShadowRoot]) for (const name of ['setHTML', 'setHTMLUnsafe']) drop(from.prototype, name)
for (const name of ['parseHTML', 'parseHTMLUnsafe']) drop(Document, name)

// A `link` looks up the name of any website (preconnect), which is enough to tell it something; the rest load pages.
const REFUSED = /^(.*:)?(link|iframe|frame|frameset|fencedframe|portal|object|embed|script|base|meta)$/i
/** Replace a method for good. What it is given is made plain first: an object could say one thing when it is checked and
 *  another when it is used. */
const lock = (from, name, plain) => {
  const own = from[name]
  const value = function (...args) {
    return own.apply(this, plain(...args))
  }
  Object.defineProperty(from, name, { value, writable: false, configurable: false })
}
const allowed = (name) => {
  const tag = String(name)
  if (REFUSED.test(tag)) throw new Error(`A plugin cannot make a <${tag}>`)
  return tag
}
lock(Document.prototype, 'createElement', (name) => [allowed(name)])
lock(Document.prototype, 'createElementNS', (space, name) => [space === null ? null : String(space), allowed(name)])
// Without `extends`, which makes one of the browser's own elements under another name.
lock(CustomElementRegistry.prototype, 'define', (name, element) => [String(name), element])

// ---- The start

addEventListener('message', function start(e) {
  // Only ever without an origin. The web version's copy of this page is at the app's own address, where any website could
  // put it in a frame and hand it something to run.
  if (self.origin !== 'null' || e.source !== parent || !e.ports[0]) return
  removeEventListener('message', start)
  run(e.data, e.ports[0])
})

function run({ manifest, granted, app, settings, look, code }, port) {
  /** What the plugin gave to be called back: by kind, then by id. */
  const commands = new Map()
  const actions = new Map()
  const bookActions = new Map()
  const sources = new Map()
  const panels = new Map()
  const pages = new Map()
  const libraryViews = new Map()
  const widgets = new Map()
  const homeWidgets = new Map()
  const signs = new Map()
  const decorations = new Map()
  const listeners = new Map()
  const settingListeners = new Set()
  const dataListeners = new Set()
  const itemListeners = new Set()
  /** Every item as it was last seen, as JSON by its key. */
  let known = null
  let values = settings
  let plugin = null
  let shown = null
  /** The library, shown this plugin's way. */
  let library = null
  let dialog = null

  // ---- The port

  let last = 0
  const waiting = new Map()

  /** Ask the app for something. */
  const call = (name, ...args) =>
    new Promise((resolve, reject) => {
      const id = ++last
      port.postMessage({ id, call: name, args })
      waiting.set(id, { resolve, reject })
    })

  const text = (e) => (e instanceof Error ? `${e.message}${e.stack ? `\n${e.stack}` : ''}` : String(e))
  const report = (e) => port.postMessage({ failed: text(e) })

  /** Run something of the plugin's: an error in it is the plugin's, and is shown as such. */
  const guarded = async (fn) => {
    try {
      return await fn()
    } catch (e) {
      report(e)
    }
  }

  port.onmessage = async ({ data }) => {
    if (data.reply) {
      const w = waiting.get(data.reply)
      waiting.delete(data.reply)
      if ('error' in data) w?.reject(new Error(data.error))
      else w?.resolve(data.value)
      return
    }
    const value = await guarded(() => asked[data.ask]?.(...data.args))
    if (data.id) port.postMessage({ reply: data.id, value })
  }

  addEventListener('error', (e) => report(e.error ?? e.message))
  addEventListener('unhandledrejection', (e) => report(e.reason))

  // ---- Items

  async function allItems() {
    const all = await call('items.all')
    known = new Map(Object.entries(all).map(([k, v]) => [k, JSON.stringify(v)]))
    return all
  }
  async function setItem(key, value) {
    await call('items.set', key, value)
    if (value === null) known?.delete(key)
    else known?.set(key, JSON.stringify(value))
  }

  // ---- What the app asks for

  const asked = {
    ping: () => true,
    command: (id) => commands.get(id)?.(),
    action: (id, selection) => actions.get(id)?.(selection),
    bookAction: (id, book) => bookActions.get(id)?.(book),
    source: (id) => sources.get(id)?.(),
    event: (name, detail) => Promise.all([...(listeners.get(name) ?? [])].map((f) => guarded(() => f(detail)))),
    look: applyLook,
    settings(next) {
      const before = values
      values = next
      const changed = Object.keys(next).filter((k) => next[k] !== before[k])
      if (changed.length) for (const f of settingListeners) guarded(() => f(changed))
    },
    /** This plugin saved its data in another window. */
    async data() {
      if (!dataListeners.size) return
      const value = await call('data.load')
      for (const f of dataListeners) guarded(() => f(value))
    },
    /** An item changed in another window, or a sync may have brought some. */
    async items() {
      if (!itemListeners.size) return
      const before = known ?? new Map()
      await allItems()
      const now = known
      const changed = [...new Set([...before.keys(), ...now.keys()])].filter((k) => before.get(k) !== now.get(k))
      if (changed.length) for (const f of itemListeners) guarded(() => f(changed))
    },
    openPanel: (id) => show(panels.get(id), 'ra-panel'),
    /** `tab`: it is in a tab, with this key. */
    openPage: (id, given, tab) => show(pages.get(id), 'ra-page', given, tab == null ? {} : { tab }),
    async openLibraryView(id) {
      await asked.closeLibraryView()
      const view = libraryViews.get(id)
      if (!view) return
      const el = document.createElement('div')
      el.className = 'ra-library'
      library = { view, el }
      document.body.prepend(el)
      makeWay()
      await view.open(el)
      takeFocus()
    },
    async closeLibraryView() {
      const was = library
      library = null
      if (!was) return
      await guarded(() => was.view.close?.())
      was.el.remove()
    },
    /** The panel or page on show was closed. */
    async closeView() {
      const was = shown
      shown = null
      makeWay()
      if (!was) return
      await guarded(() => was.view.close?.())
      was.el.remove()
    },
    /** What the plugin has at words in a book was pressed. */
    sign: (id, place) => signs.get(id)?.open(place),
    /** A widget, or one of its buttons, was clicked. */
    async widget(id, at) {
      // Clicked while the plugin was not running: it has not said yet what its buttons do.
      if (!widgets.get(id)?.does.length) await drawWidget(id)
      return widgets.get(id)?.does[at]?.()
    },
    /** The library is on show again. */
    widgets: () => Promise.all([...widgets.keys()].map((id) => guarded(() => drawWidget(id)))),
    /** The picture of a widget on the phone's home screen, `scale` pixels to each of its own. */
    async drawHomeWidget(id, { width, height, scale, dark }) {
      const widget = homeWidgets.get(id)
      if (!widget) return null
      const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale))
      const context = canvas.getContext('2d')
      context.scale(scale, scale)
      await widget.draw(context, { width, height, scale, dark })
      return canvas.transferToImageBitmap()
    },
    openHomeWidget: (id) => homeWidgets.get(id)?.open?.(),
    /** The reader closed the dialog, or it was closed from here. */
    async closeDialog() {
      const was = dialog
      dialog = null
      if (!was) return
      was.size.disconnect()
      await guarded(() => was.close?.())
      was.box.remove()
      shown?.el.removeAttribute('hidden')
      makeWay()
    },
    /** Where in each piece of text a decoration goes: [piece, start, end, style, piece, start, …]. */
    async decorate(id, blocks) {
      const d = decorations.get(id)
      const out = []
      if (!d) return out
      for (let i = 0; i < blocks.length; i++) {
        let found = d.find(blocks[i].text, blocks[i])
        if (found instanceof Promise) found = await found
        for (const [start, end, style] of found ?? []) {
          const which = style === undefined ? 0 : d.styles.indexOf(style)
          if (which < 0) throw new Error(`The decoration ${id} has no style called ${style}`)
          out.push(i, start, end, which)
        }
      }
      return out
    },
    unload: () => plugin?.onunload?.(),
  }

  /** The library is under the plugin's own panel, page and dialog, in the same frame: it waits out of sight. */
  const makeWay = () => library?.el.toggleAttribute('hidden', !!(shown || dialog))

  /** Fill the frame with a panel or a page: one at a time. */
  async function show(view, look, given, where) {
    if (!view) return
    await asked.closeView()
    const el = document.createElement('div')
    el.className = look
    document.body.append(el)
    shown = { view, el }
    makeWay()
    await view.open(el, given, where)
    takeFocus()
  }

  /**
   * Put the keyboard where what is on show wants it. A frame has it only once the app has handed it over, and asking
   * before that does nothing: so when it arrives too.
   */
  function takeFocus() {
    if (document.activeElement && document.activeElement !== document.body) return
    if (!dialog) return (shown ?? library)?.el.querySelector('[autofocus]')?.focus()
    const field = dialog.box.querySelector('[autofocus], input, textarea, select')
    if (field) return field.focus()
    // Nothing to type in: the dialog itself, so the arrows scroll it and Tab starts at its top.
    dialog.box.tabIndex = -1
    dialog.box.style.outline = 'none'
    dialog.box.focus({ preventScroll: true })
  }
  addEventListener('focus', takeFocus)

  /** Ask the plugin what its widget shows now, and tell the app. What a click does stays here: the app gets its number. */
  async function drawWidget(id) {
    const widget = widgets.get(id)
    if (!widget) return
    const turn = (widget.turn = (widget.turn ?? 0) + 1)
    const now = await widget.render()
    if (widgets.get(id) !== widget || widget.turn !== turn) return
    const does = []
    const act = (f, name) => (f == null ? null : does.push(fn(f, name)) - 1)
    let view = null
    if (now) {
      const { book, icon, label, title, text, progress, stats, bars, buttons = [] } = now
      view = { book, icon, label, title, text, progress, stats, bars, open: act(now.open, 'open') }
      view.buttons = buttons.filter(Boolean).map((b) => ({ name: b.name, icon: b.icon, run: act(b.run, 'run') }))
    }
    widget.does = does
    await call('widget.draw', id, view)
  }

  /** Ask the plugin where its signs are, and tell the app. */
  async function placeSigns(id) {
    const sign = signs.get(id)
    if (!sign) return
    const turn = (sign.turn = (sign.turn ?? 0) + 1)
    const all = await sign.list()
    if (signs.get(id) !== sign || sign.turn !== turn) return
    await call('sign.place', id, all.map(({ bookId, cfi, section, label }) => ({ bookId, cfi, section, label })))
  }

  // ---- The look

  function applyLook(next) {
    const root = document.documentElement
    for (const [name, value] of Object.entries(next.vars)) root.style.setProperty(name, value)
    root.style.colorScheme = next.dark ? 'dark' : 'light'
    root.dataset.theme = next.theme
    root.lang = next.language
    root.classList.toggle('mobile', next.mobile)
    root.classList.toggle('no-motion', !next.motion)
  }
  applyLook(look)

  // A link in a panel opens in the browser, if the reader agrees. Followed here, it would replace the plugin.
  addEventListener('click', (e) => {
    const link = e.target.closest?.('a[href]')
    const href = link?.getAttribute('href')
    if (!link || e.defaultPrevented || href.startsWith('#')) return
    e.preventDefault()
    call('link.open', href).catch(report)
  })
  addEventListener('submit', (e) => e.preventDefault())
  // Keys pressed in a panel do not reach the app by themselves.
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !(e.key === 'Escape' || /^F\d/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey)) return
    const { key, code, ctrlKey, metaKey, altKey, shiftKey } = e
    port.postMessage({ key: { key, code, ctrlKey, metaKey, altKey, shiftKey } })
    if (e.key.toLowerCase() === 'p' && e.ctrlKey) e.preventDefault() // not the system's print dialog
  })

  addEventListener('pointerdown', () => port.postMessage({ press: true }), true)

  // ---- The API

  const EVENTS = {
    'book-open': 'library:read',
    'book-close': 'library:read',
    page: 'library:read',
    library: 'library:read',
    section: 'reader:content',
    highlights: 'highlights:read',
    bookmarks: 'bookmarks:read',
    characters: 'characters:read',
    stats: 'stats:read',
  }

  /** Keep `value` to be called back, tell the app about it, and give back a way to take it off again. */
  function add(kind, map, id, value, about, then) {
    if (typeof id !== 'string' || !id) throw new TypeError(`A ${kind} needs an id`)
    if (map.has(id)) throw new Error(`There is already a ${kind} called ${id}`)
    map.set(id, value)
    call(`${kind}.add`, { ...about, id }).then(
      () => then && guarded(then),
      (e) => {
        map.delete(id)
        report(e)
      },
    )
    return {
      remove() {
        if (map.get(id) !== value) return
        map.delete(id)
        call(`${kind}.remove`, id).catch(report)
      },
    }
  }

  /** A dialog over the app: `open` fills it. It is as tall as what is in it. */
  function openDialog({ title, width, open, close }) {
    fn(open, 'open')
    if (dialog) asked.closeDialog()
    const box = document.createElement('div')
    const inside = document.createElement('div')
    box.className = 'ra-dialog'
    box.append(inside)
    const size = new ResizeObserver(() => call('dialog.size', inside.offsetHeight).catch(() => {}))
    const mine = { box, close, size }
    dialog = mine
    // One page, two places: a panel of this plugin waits while its dialog is up.
    shown?.el.setAttribute('hidden', '')
    makeWay()
    document.body.append(box)
    const end = () => {
      if (dialog !== mine) return
      call('dialog.close').catch(report)
      asked.closeDialog()
    }
    call('dialog.open', { title, width })
      .then(async () => {
        await open(inside, end)
        if (dialog !== mine) return
        size.observe(inside)
        takeFocus()
      })
      .catch((e) => (end(), report(e)))
    return { close: end }
  }

  /** Make an element: `el('button', { class: 'ghost', onclick: save }, 'Save')`. HTML as text is not accepted here. */
  function el(tag, attributes, ...children) {
    const node = document.createElement(tag)
    for (const [name, value] of Object.entries(attributes ?? {})) {
      if (value == null || value === false) continue
      if (name.startsWith('on')) node.addEventListener(name.slice(2).toLowerCase(), value)
      else if (name === 'style' && typeof value === 'object') Object.assign(node.style, value)
      else if (name === 'value' || name === 'checked') node[name] = value
      else node.setAttribute(name, value === true ? '' : value)
    }
    node.append(...children.flat(Infinity).filter((c) => c != null && c !== false))
    return node
  }

  const fn = (value, name) => {
    if (typeof value !== 'function') throw new TypeError(`${name} must be a function`)
    return value
  }

  // The web version cannot serve a plugin's files: it hands them over (`code`, backend/web/plugins/link.ts), and each
  // gets a link made here. The modules come in order, each after the ones it loads.
  const links = new Map()
  for (const { path, pieces } of code?.modules ?? []) {
    const text = pieces.map((p) => (typeof p === 'string' ? p : JSON.stringify(links.get(p.file)))).join('')
    links.set(path, URL.createObjectURL(new Blob([text], { type: 'text/javascript' })))
  }
  const KINDS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', ogg: 'audio/ogg' }
  /** The address of one of the plugin's own files, for an `img`, a font or a sound. */
  function asset(path) {
    if (!code) return new URL(`/${manifest.id}/${path}`, location.href).href
    if (!links.has(path)) {
      const bytes = code.assets[path]
      if (!bytes) throw new Error(`There is no file ${path}`)
      links.set(path, URL.createObjectURL(new Blob([bytes], { type: KINDS[path.split('.').pop()] ?? 'application/octet-stream' })))
    }
    return links.get(path)
  }

  /** Threads that are at work, at most: each has its own memory. */
  const MOST_THREADS = 4
  const THREAD_MS = 10_000
  const threads = new Set()
  /** Start one of the plugin's files on a thread of its own. Gives back the worker, once the file has run. */
  async function startThread(path) {
    const from = code ? links.get(path) : new URL(`/${manifest.id}/${path}`, location.href).href
    if (!from) throw new Error(`There is no file ${path}`)
    if (threads.size >= MOST_THREADS) throw new Error(`A plugin can have ${MOST_THREADS} threads at a time`)
    const thread = new Thread(THREAD_START, { name: path })
    threads.add(thread)
    const terminate = thread.terminate.bind(thread)
    thread.terminate = () => {
      threads.delete(thread)
      terminate()
    }
    const { port1, port2 } = new MessageChannel()
    let slow
    try {
      await new Promise((done, fail) => {
        port1.onmessage = ({ data }) => (data ? fail(new Error(`${path}: ${data}`)) : done())
        thread.onerror = (e) => (e.preventDefault(), fail(new Error(`${path}: ${e.message || 'it could not start'}`)))
        slow = setTimeout(() => fail(new Error(`${path} did not start in ${THREAD_MS / 1000} seconds`)), THREAD_MS)
        thread.postMessage(from, [port2])
      })
    } catch (e) {
      thread.terminate()
      throw e
    } finally {
      clearTimeout(slow)
      port1.close()
    }
    // From here on it is the plugin's, and so is what goes wrong in it.
    thread.onerror = null
    thread.addEventListener('error', (e) => report(`${e.message} (${path}:${e.lineno})`))
    return thread
  }

  const setting = (key) => {
    if (!(key in values)) throw new Error(`There is no setting called ${key} in manifest.json`)
  }

  const api = {
    manifest,
    app,
    el,
    asset,
    thread: (path) => startThread(String(path)),

    on(event, handler) {
      if (!(event in EVENTS)) throw new Error(`There is no event called ${event}`)
      if (!granted.includes(EVENTS[event])) throw new Error(`"${event}" needs the permission ${EVENTS[event]} in manifest.json`)
      const all = listeners.get(event) ?? listeners.set(event, new Set()).get(event)
      all.add(fn(handler, 'The handler'))
      return () => void all.delete(handler)
    },

    addCommand: ({ id, name, icon, hotkey, where, run }) => add('command', commands, id, fn(run, 'run'), { name, icon, hotkey, where }),
    addSelectionAction: ({ id, name, icon, run }) => add('action', actions, id, fn(run, 'run'), { name, icon }),
    addBookAction: ({ id, name, icon, formats, run }) => add('bookAction', bookActions, id, fn(run, 'run'), { name, icon, formats }),
    addSource: ({ id, name, about, icon, run }) => add('source', sources, id, fn(run, 'run'), { name, about, icon }),
    addPanel: ({ id, name, icon, open, close }) => ({
      ...add('panel', panels, id, { open: fn(open, 'open'), close }, { name, icon }),
      show: () => call('panel.show', id),
      hide: () => call('panel.hide', id),
    }),
    addPage: ({ id, name, icon, where, open, close }) => ({
      ...add('page', pages, id, { open: fn(open, 'open'), close }, { name, icon, where }),
      show: (given) => call('page.show', id, given ?? null),
      hide: () => call('page.hide', id),
      openTab: (tab) => call('page.openTab', id, tab),
      renameTab: (key, title) => call('page.renameTab', id, key, title),
      closeTab: (key) => call('page.closeTab', id, key),
    }),
    addLibraryView: ({ id, name, icon, open, close }) => add('libraryView', libraryViews, id, { open: fn(open, 'open'), close }, { name, icon }),
    addWidget: ({ id, name, icon, render }) => ({
      ...add('widget', widgets, id, { render: fn(render, 'render'), does: [] }, { name, icon }, () => drawWidget(id)),
      refresh: () => guarded(() => drawWidget(id)),
    }),
    addHomeWidget: ({ id, name, draw, open }) => ({
      ...add('homeWidget', homeWidgets, id, { draw: fn(draw, 'draw'), open: open == null ? null : fn(open, 'open') }, { name }),
      refresh: () => call('homeWidget.refresh', id),
    }),
    addSigns: ({ id, name, icon, list, open }) => ({
      ...add('sign', signs, id, { list: fn(list, 'list'), open: fn(open, 'open') }, { name, icon }, () => placeSigns(id)),
      refresh: () => guarded(() => placeSigns(id)),
    }),
    openDialog,
    notice: (message) => call('notice', String(message)),
    saveFile: (name, content) => call('file.save', name, content instanceof Uint8Array ? content : String(content)),

    settings: {
      get(key) {
        setting(key)
        return values[key]
      },
      set(key, value) {
        setting(key)
        return call('settings.set', key, value)
      },
      onChange(handler) {
        settingListeners.add(fn(handler, 'The handler'))
        return () => void settingListeners.delete(handler)
      },
    },
    data: {
      load: () => call('data.load'),
      save: (value) => call('data.save', value ?? null),
      onChange(handler) {
        dataListeners.add(fn(handler, 'The handler'))
        return () => void dataListeners.delete(handler)
      },
    },
    items: {
      all: allItems,
      set: (key, value) => setItem(key, value ?? null),
      remove: (key) => setItem(key, null),
      onChange(handler) {
        itemListeners.add(fn(handler, 'The handler'))
        if (!known) guarded(allItems) // to know later what changed
        return () => void itemListeners.delete(handler)
      },
    },
    cache: {
      list: () => call('cache.list'),
      get: (key) => call('cache.get', String(key)),
      set: (key, bytes) => call('cache.set', String(key), bytes),
      remove: (key) => call('cache.remove', String(key)),
      fetch: (key, url, { sha256 } = {}) => call('cache.fetch', String(key), String(url), sha256 ?? null),
    },

    library: {
      books: () => call('library.books'),
      book: (id) => call('library.book', id),
      folders: () => call('library.folders'),
      cover: (id) => call('library.cover', id),
      open: (id, cfi) => call('library.open', id, cfi ?? null),
      show: (id) => call('library.show', id),
      remove: (id) => call('library.remove', id),
      file: (id) => call('library.file', id),
      add: (name, bytes) => call('library.add', name, bytes),
      replace: (id, bytes) => call('library.replace', id, bytes),
      restore: (id) => call('library.restore', id),
    },
    highlights: {
      list: (bookId) => call('highlights.list', bookId),
      save: (bookId, highlight) => call('highlights.save', bookId, highlight),
      remove: (bookId, cfi) => call('highlights.remove', bookId, cfi),
    },
    bookmarks: {
      list: (bookId) => call('bookmarks.list', bookId),
      save: (bookId, bookmark) => call('bookmarks.save', bookId, bookmark),
      remove: (bookId, cfi) => call('bookmarks.remove', bookId, cfi),
    },
    characters: {
      list: (bookId) => call('characters.list', bookId),
      save: (bookId, character) => call('characters.save', bookId, character),
      remove: (bookId, id) => call('characters.remove', bookId, id),
    },
    stats: {
      sessions: (which) => call('stats.sessions', which ?? null),
      days: (which) => call('stats.days', which ?? null),
    },

    reader: {
      book: () => call('reader.book'),
      position: () => call('reader.position'),
      goTo: (cfi) => call('reader.goTo', cfi),
      next: () => call('reader.next'),
      previous: () => call('reader.previous'),
      text: () => call('reader.text'),
      decorate({ id, style, styles, find }) {
        const all = styles ?? { default: style ?? {} }
        const names = Object.keys(all)
        return {
          ...add('decoration', decorations, id, { find: fn(find, 'find'), styles: names }, { styles: Object.values(all) }),
          refresh: () => call('decoration.refresh', id),
        }
      },
      style: (css) => call('reader.style', String(css ?? '')),
    },

    microphone: {
      async record(options = {}) {
        const { type, refused } = await call('microphone.start', options)
        if (refused) throw Object.assign(new Error(`There is no microphone to record with (${refused})`), { reason: refused })
        return Object.freeze({
          type,
          now: () => call('microphone.now'),
          pause: () => call('microphone.pause', true),
          resume: () => call('microphone.pause', false),
          stop: () => call('microphone.stop'),
          cancel: () => call('microphone.cancel'),
        })
      },
    },

    async fetch(url, { method, headers, body } = {}) {
      const plain = headers instanceof Headers ? Object.fromEntries(headers) : headers
      const r = await call('fetch', { url: String(url), method, headers: plain ?? {}, body })
      const bytes = Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0))
      return {
        url: r.url,
        status: r.status,
        ok: r.status >= 200 && r.status < 300,
        headers: new Headers(r.headers),
        bytes: () => bytes,
        text: () => new TextDecoder().decode(bytes),
        json: () => JSON.parse(new TextDecoder().decode(bytes)),
      }
    },
    folder: {
      path: () => call('folder.path'),
      choose: () => call('folder.choose'),
      list: (path = '') => call('folder.list', path),
      read: (path) => call('folder.read', path),
      write: (path, content) => call('folder.write', path, String(content)),
    },
  }
  for (const part of Object.values(api)) Object.freeze(part)
  Object.freeze(api)

  // ---- The plugin

  import(code ? links.get('main.js') : `/${manifest.id}/main.js`)
    .then(async (module) => {
      plugin = module.default
      if (typeof plugin?.onload !== 'function') throw new Error('main.js must have: export default { onload(api) {} }')
      await plugin.onload(api)
      port.postMessage({ ready: true })
    })
    .catch((e) => port.postMessage({ broken: text(e) }))
}
