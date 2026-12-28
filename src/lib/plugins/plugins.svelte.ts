import { emit, listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import { untrack } from 'svelte'
import type { Book } from '../library/library'
import { selection } from '../library/selection.svelte'
import { lang, t } from '../i18n'
import { isIos, isMobile, isWeb } from '../platform/platform'
import { isDark, settings } from '../settings/settings.svelte'
import { opensInWindows, ownBook } from '../platform/bookWindows'
import { keepPage, pageOf, pageTabId, pageTabs } from '../tabs/pageTabs.svelte'
import { openIn } from '../tabs/tabList'
import { activate, closeTab, openPageTab, tabbed, tabs } from '../tabs/tabs.svelte'
import { answer, bookFor, EVENTS, here, pressed, type AddedKind, type Host, type Where } from './calls'
import { addDecoration, decorationCss, refreshDecoration, removeDecoration } from './decorations'
import { hasIcon, type IconName } from '../ui/Icon.svelte'
import { listElsewhere, listPlugins, framePages, codeOf, foldersHere, fromStore, itemsStamp, missing, pluginsHere, pluginStamp, savePluginSettings, setBusy, setPluginEnabled, valuesOf, type Plugin, type SettingValue } from './plugins'
import { STORE } from './github'
import { CHANGED } from '../stats/stats.svelte'
import { drawHomeWidgets, homeWidgetsHere, offerHomeWidgets } from './homeWidgets'
import { onReading, reading, type Kind } from './reading'
import { openRealm, type Realm } from './realm'
import { dropRecording, endRecording, recorder } from './recorder.svelte'
import { keeper } from './kept'
import { keepSigns, keepSignsOf, keptSigns, type Sign } from './signs'
import { keepWidgets, keepWidgetsOf, keptWidgets, widgetKey, type WidgetView } from './widgets'

/** Something a plugin added (calls.ts, AddedKind). */
export interface Added {
  plugin: string
  /** The plugin's name, as people know it. */
  from: string
  id: string
  name: string
  icon: string
  hotkey: string
  where: Where
  /** For a line in a book's menu: only for books of these. */
  formats?: string[]
  /** What it is for, in a few words: under its name in the + menu. */
  about?: string
  /** From the last start: the plugin has not added it yet this time. */
  old?: boolean
}

/** 'resting': it is started when something it adds is used (its manifest's `onDemand`). */
export type Status = 'starting' | 'on' | 'resting' | 'failed'

/** The words a plugin's button over a selection is given. */
export interface Selected {
  bookId: string
  text: string
  cfi: string
  section: number
  progress: number | null
}

export const plugins = $state({
  list: [] as Plugin[],
  loaded: false,
  /** The ones in the store that the reader's other devices have and this one does not. */
  elsewhere: [] as string[],
  status: {} as Record<string, Status | undefined>,
  /** What went wrong in each lately, newest last. */
  errors: {} as Record<string, string[] | undefined>,
  commands: [] as Added[],
  actions: [] as Added[],
  bookActions: [] as Added[],
  /** Lines in the menu of the + button. */
  sources: [] as Added[],
  panels: [] as Added[],
  pages: [] as Added[],
  /** Other ways to show the library than the app's own shelf (libraryView). */
  libraryViews: [] as Added[],
  widgets: [] as Added[],
  /** For a phone's home screen (homeWidgets.ts). */
  homeWidgets: [] as Added[],
  /** What is said about words in books (signs.ts): where it is, is in `places`. */
  signs: [] as Added[],
  /** What is on each widget (widgets.ts, widgetKey). */
  views: {} as Record<string, WidgetView | undefined>,
  /** The panel on show. */
  panel: null as Added | null,
  /** The page on show, over the whole window. */
  page: null as Added | null,
  /** The dialog on show, and how tall what is in it is. */
  dialog: null as { plugin: string; from: string; title: string; width: number; height: number } | null,
  /** The list of commands is open. */
  palette: false,
  notice: null as { from: string; message: string } | null,
  /** A link a plugin wants opened, until the reader says yes or no. */
  link: null as { from: string; url: string } | null,
  /** A book a plugin wants to change, until the reader says yes or no. */
  change: null as { from: string; title: string; answer: (may: boolean) => void } | null,
  /** The CSS plugins give the book's pages, by plugin. */
  css: {} as Record<string, string>,
})

const KINDS = { command: 'commands', action: 'actions', bookAction: 'bookActions', source: 'sources', panel: 'panels', page: 'pages', libraryView: 'libraryViews', widget: 'widgets', homeWidget: 'homeWidgets', sign: 'signs' } as const satisfies Record<AddedKind, string>

// ---- The library, shown a plugin's way

const CHOSEN = 'rh.libraryView'
/** The ones that have been here before. */
const metViews = keeper<true>('plugin-library-views')
export const libraryView = $state({
  /** The one the reader picked, as `plugin/id`; '' for the app's own shelf. */
  chosen: localStorage.getItem(CHOSEN) ?? '',
  /** The one on show. */
  shown: null as Added | null,
  /** Where the library is in the window (Home.svelte): the plugin's frame is laid over it. */
  place: null as { left: number; top: number; width: number; height: number } | null,
})
const viewKey = (v: Added) => `${v.plugin}/${v.id}`

/** Show the library this way; null for the app's own shelf. */
export function chooseLibraryView(view: Added | null) {
  libraryView.chosen = view ? viewKey(view) : ''
  localStorage.setItem(CHOSEN, libraryView.chosen)
}

/** How to show the library now. 'waiting': the plugin with the chosen view is still starting. */
export function libraryViewNow(): Added | 'waiting' | null {
  if (!libraryView.chosen || !pluginsHere) return null
  const view = plugins.libraryViews.find((v) => viewKey(v) === libraryView.chosen)
  if (view) return view
  return !plugins.loaded || plugins.status[libraryView.chosen.split('/')[0]!] === 'starting' ? 'waiting' : null
}

/** Have a plugin fill the library's place, until the function given back is called. */
export function showLibraryView(view: Added): () => void {
  libraryView.shown = view
  tell(view.plugin, 'openLibraryView', view.id)
  return () => {
    if (libraryView.shown !== view) return
    libraryView.shown = null
    tell(view.plugin, 'closeLibraryView')
  }
}

/** Where the signs of each are, by `plugin/id`. */
let places = $state.raw<Record<string, Sign[]>>({})
export interface SignAt extends Sign {
  by: Added
}
const signsByBook = $derived.by(() => {
  const books = new Map<string, Map<string, SignAt[]>>()
  for (const by of plugins.signs)
    for (const s of places[widgetKey(by)] ?? []) {
      const book = books.get(s.bookId) ?? new Map<string, SignAt[]>()
      books.set(s.bookId, book.set(s.cfi, [...(book.get(s.cfi) ?? []), { ...s, by }]))
    }
  return books
})
const NO_SIGNS: ReadonlyMap<string, SignAt[]> = new Map()
/** What plugins have at words in a book, by the place of the words. */
export const signsIn = (bookId: string): ReadonlyMap<string, SignAt[]> => signsByBook.get(bookId) ?? NO_SIGNS

const isHere = (x: Added) => !x.where || (x.where === 'book') === bookOpen.now
/** Whether a page of the library's can be opened while reading: in a tab beside the book. */
const isBeside = (x: Added) => x.where === 'library' && bookOpen.now && tabbed() && !opensInWindows()
/** The pages, panels and commands that can be used now. */
export const usable = () => [...plugins.pages.filter((x) => isHere(x) || isBeside(x)), ...[...plugins.panels, ...plugins.commands].filter(isHere)]
export const pagesHere = () => plugins.pages.filter(isHere)
/** The panels and commands that need the other place: in the library, a book to be open. */
export const notHere = () => [...plugins.panels, ...plugins.commands].filter((x) => !isHere(x))
/** What kind of thing it is, for a key: two kinds may use the same id. */
export const kindOf = (x: Added) => (plugins.pages.includes(x) ? 'page' : plugins.panels.includes(x) ? 'panel' : 'command')
/** Whether a book is open, for the screen (reading.ts is for the code). */
const bookOpen = $state({ now: false })

interface Run {
  /** What it was started with: anything else means starting again. */
  key: string
  plugin: Plugin
  realm: Realm
  /** What it is asked for while it is still starting. */
  waiting: (() => void)[]
}
const runs = new Map<string, Run>()
/** Where the frames are (PluginHost.svelte). */
let place: HTMLElement | null = null
let version = ''
const platform = isWeb ? 'web' : isIos ? 'ios' : ([['Android', 'android'], ['Windows', 'windows'], ['Mac', 'macos']].find(([name]) => navigator.userAgent.includes(name!))?.[1] ?? 'linux')

const MOST_ERRORS = 20
function failed(id: string, message: string) {
  console.error(`[plugin ${id}]`, message)
  plugins.errors[id] = [...(plugins.errors[id] ?? []), message].slice(-MOST_ERRORS)
}

let noticeTimer: ReturnType<typeof setTimeout> | undefined
function notify(from: string, message: string) {
  plugins.notice = { from, message }
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (plugins.notice = null), 5000)
}

// ---- What a plugin sees of the app's look

function look() {
  const css = getComputedStyle(document.documentElement)
  const vars = Object.fromEntries(['--bg', '--fg', '--muted', '--accent', '--danger'].map((v) => [v, css.getPropertyValue(v).trim()]))
  return { vars, dark: isDark(vars['--bg']!), theme: settings.theme, motion: settings.animations, mobile: isMobile, language: lang }
}

// ---- Starting and stopping

function hostFor(p: Plugin, realm: () => Realm): Host {
  const from = p.manifest!.name
  const key = (id: string) => `${p.id}/${id}`
  const find = (kind: keyof typeof KINDS, id: string) => plugins[KINDS[kind]].find((x) => x.plugin === p.id && x.id === id)
  return {
    add(kind, about) {
      const list = plugins[KINDS[kind]]
      if (list.filter((x) => x.plugin === p.id).length >= 50) throw new Error(`A plugin can add up to 50 of these`)
      const there = find(kind, about.id)
      if (there?.old) return void Object.assign(there, about, { from, old: false })
      if (there) throw new Error(`There is already a ${kind} called ${about.id}`)
      const other = about.hotkey && plugins.commands.find((c) => c.hotkey === about.hotkey)
      if (other) {
        failed(p.id, `The hotkey ${about.hotkey} is already used by ${other.from}`)
        about = { ...about, hotkey: '' }
      }
      list.push({ ...about, plugin: p.id, from })
      // Whoever adds a plugin with another library wants to see it: it is picked by itself, the first time.
      if (kind === 'libraryView' && !metViews.read()[key(about.id)]) {
        metViews.change((met) => (met[key(about.id)] = true))
        chooseLibraryView(find(kind, about.id)!)
      }
    },
    remove(kind, id) {
      if (kind === 'panel' && plugins.panel?.plugin === p.id && plugins.panel.id === id) closePanel()
      if (kind === 'page' && plugins.page?.plugin === p.id && plugins.page.id === id) closePage()
      if (kind === 'libraryView' && libraryView.shown?.plugin === p.id && libraryView.shown.id === id) libraryView.shown = null
      if (kind === 'widget') dropView(key(id))
      if (kind === 'sign') dropSigns(key(id))
      plugins[KINDS[kind]] = plugins[KINDS[kind]].filter((x) => x.plugin !== p.id || x.id !== id)
    },
    showPanel(id, on) {
      const panel = find('panel', id)
      if (!panel) throw new Error(`There is no panel called ${id}`)
      if (on) openPanel(panel)
      else if (plugins.panel?.plugin === p.id && plugins.panel.id === id) closePanel()
    },
    showPage(id, on, given) {
      const page = find('page', id)
      if (!page) throw new Error(`There is no page called ${id}`)
      if (on) openPage(page, given)
      else if (plugins.page?.plugin === p.id && plugins.page.id === id) closePage()
    },
    openTab(id, { key: name, title, given, beside }) {
      const page = find('page', id)
      if (!page) throw new Error(`There is no page called ${id}`)
      if (!tabbed() || opensInWindows()) return false
      inTab(page, { key: name, title, given, beside })
      return true
    },
    renameTab(id, name, title) {
      const tab = pageTabId(p.id, id, name)
      const was = pageOf(tab)
      if (was && was.title !== title) keepPage(tab, { ...was, title })
    },
    closeTab(id, name) {
      const tab = pageTabId(p.id, id, name)
      if (openIn(tabs.now).includes(tab)) closeTab(tab)
    },
    drawWidget(id, view) {
      const widget = find('widget', id)
      if (!widget) throw new Error(`There is no widget called ${id}`)
      if (!view) return dropView(key(id))
      plugins.views[key(id)] = view
      keepWidgets((kept) => (kept[key(id)] = { name: widget.name, icon: widget.icon, view }))
    },
    refreshHomeWidget(id) {
      if (!find('homeWidget', id)) throw new Error(`There is no home screen widget called ${id}`)
      drawHomeWidgets(drawAtHome, key(id))
    },
    async placeSigns(id, signs) {
      const sign = find('sign', id)
      if (!sign) throw new Error(`There are no signs called ${id}`)
      places = { ...places, [key(id)]: signs }
      const kept = { name: sign.name, icon: sign.icon, stamp: await itemsStamp(p.id), signs }
      if (places[key(id)] !== signs) return // taken away, or said again, in the meantime
      keepSigns((all) => (all[key(id)] = kept))
      await emit('plugin-signs', { plugin: p.id, key: key(id), signs, from: here })
    },
    openDialog(title, width) {
      if (plugins.dialog && plugins.dialog.plugin !== p.id) throw new Error('Another plugin has a dialog open')
      plugins.palette = false
      plugins.dialog = { plugin: p.id, from, title, width, height: 0 }
    },
    sizeDialog(height) {
      if (plugins.dialog?.plugin === p.id) plugins.dialog.height = height
    },
    closeDialog() {
      if (plugins.dialog?.plugin === p.id) plugins.dialog = null
    },
    isShown: () => isShowing(p.id),
    stepAside() {
      if (plugins.dialog?.plugin === p.id) closeDialog()
      if (plugins.page?.plugin === p.id) closePage()
    },
    decorate: (id, styles) =>
      addDecoration({
        key: key(id),
        css: styles.map((s) => decorationCss(s)),
        find: (blocks) => realm().ask('decorate', id, blocks),
        failed: (message) => failed(p.id, message),
      }),
    undecorate: (id) => removeDecoration(key(id)),
    refresh: (id) => refreshDecoration(key(id)),
    setCss(css) {
      if (css) plugins.css[p.id] = css
      else delete plugins.css[p.id]
    },
    notice: (message) => notify(from, message),
    openLink: (url) => (plugins.link = { from, url }),
    mayChange(book) {
      if (changes.has(key(book.id))) return Promise.resolve(true)
      if (plugins.change) return Promise.resolve(false)
      return new Promise((done) => {
        plugins.change = {
          from,
          title: book.title,
          answer(may) {
            plugins.change = null
            if (may) changes.add(key(book.id))
            done(may)
          },
        }
      })
    },
  }
}
/** The books that plugins may change, as "plugin/book", until the app is closed. */
const changes = new Set<string>()

/** Whether something of a plugin's is on screen: its dialog, panel or page, or a tab. */
const isShowing = (id: string) => !!pageTabs.held[id] || [plugins.dialog, plugins.panel, plugins.page].some((x) => x?.plugin === id)

/** Whether its frame is over the app now, and not in a tab. */
const isOver = (id: string) => [plugins.dialog, plugins.panel, plugins.page].some((x) => x?.plugin === id)

function dropView(key: string) {
  delete plugins.views[key]
  keepWidgets((kept) => delete kept[key])
}

function dropSigns(key: string) {
  const { [key]: _, ...rest } = places
  places = rest
  keepSigns((kept) => delete kept[key])
}

/** Take away everything a plugin added: it may have been stopped without a chance to do so. */
function forget(id: string) {
  if (libraryView.shown?.plugin === id) libraryView.shown = null
  if (plugins.page?.plugin === id) plugins.page = null
  for (const w of plugins.widgets) if (w.plugin === id) delete plugins.views[widgetKey(w)]
  places = Object.fromEntries(Object.entries(places).filter(([key]) => !key.startsWith(`${id}/`)))
  if (plugins.panel?.plugin === id) plugins.panel = null
  if (plugins.dialog?.plugin === id) plugins.dialog = null
  for (const list of Object.values(KINDS)) plugins[list] = plugins[list].filter((x) => x.plugin !== id)
  removeDecoration(id, true)
  delete plugins.css[id]
}

function stop(id: string) {
  const run = runs.get(id)
  if (!run) return
  runs.delete(id)
  forget(id)
  dropRecording(id)
  delete plugins.status[id]
  void run.realm.stop()
}

function start(p: Plugin, key: string) {
  if (!place || !p.manifest) return
  const { id, manifest } = p
  p.stuck = false
  plugins.status[id] = 'starting'
  plugins.errors[id] = []
  if (!resting.delete(id)) showKept(p)
  const mine = () => runs.get(id)?.realm === realm
  const realm: Realm = openRealm({
    ...framePages(p),
    name: manifest.name,
    parent: place,
    start: codeOf(p).then((code) => ({
      code,
      manifest: $state.snapshot(manifest),
      granted: [...p.granted],
      app: { version, language: lang, platform, mobile: isMobile, folders: foldersHere, window: ownBook ? 'book' : 'library' },
      settings: valuesOf(p),
      look: look(),
    })),
    // The settings and the folder may have changed since it started: go by the plugin as it is now.
    onCall: (name, args) => {
      if (!mine()) throw new Error('The plugin has stopped')
      return answer(runs.get(id)!.plugin, host, name, args)
    },
    onBusy: isMobile ? (busy) => setBusy(id, busy) : undefined,
    onReady() {
      if (!mine()) return
      plugins.status[id] = 'on'
      for (const w of plugins.widgets.filter((w) => w.old && w.plugin === id)) dropView(widgetKey(w))
      for (const s of plugins.signs.filter((s) => s.old && s.plugin === id)) dropSigns(widgetKey(s))
      for (const list of Object.values(KINDS)) plugins[list] = plugins[list].filter((x) => !x.old || x.plugin !== id)
      if (canRest(p)) keepThings(id, key)
      for (const ask of runs.get(id)!.waiting.splice(0)) ask()
      if (reading()) send(runs.get(id)!, 'book-open', bookFor(reading()!.book))
    },
    onBroken(message) {
      if (!mine()) return
      stop(id)
      plugins.status[id] = 'failed'
      failed(id, message)
      // Not again until its files change or it is turned off and on.
      broken.set(id, key)
    },
    onLeft() {
      if (!mine()) return
      stop(id)
      failed(id, 'It tried to leave its page, so it was turned off')
      void setPluginEnabled(id, false).catch(console.error)
    },
    onError: (message) => failed(id, message),
    onKey: (init) => {
      const e = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
      window.dispatchEvent(e)
    },
    onPress() {
      const tab = pageTabs.held[id]
      if (tab && !isOver(id)) activate(tab)
    },
  })
  const host = hostFor(p, () => realm)
  runs.set(id, { key, plugin: p, realm, waiting: [] })
}

/** Its widgets and signs as they were when the app was last closed, until it says what they are now. */
function showKept({ id, manifest }: Plugin) {
  for (const [key, { name, icon, view }] of Object.entries(keptWidgets())) {
    if (!key.startsWith(`${id}/`)) continue
    plugins.widgets.push({ plugin: id, from: manifest!.name, id: key.slice(id.length + 1), name, icon, hotkey: '', where: '', old: true })
    plugins.views[key] = view
  }
  for (const [key, { name, icon, signs }] of Object.entries(keptSigns())) {
    if (!key.startsWith(`${id}/`)) continue
    plugins.signs.push({ plugin: id, from: manifest!.name, id: key.slice(id.length + 1), name, icon, hotkey: '', where: '', old: true })
    places = { ...places, [key]: signs }
  }
}

// ---- Resting: what a plugin with `onDemand` added at its last start is shown without starting it

const lastThings = keeper<{ key: string; things: Partial<Record<AddedKind, Omit<Added, 'plugin' | 'from'>[]>> }>('plugin-things')
/** The key each resting plugin would be started with. */
const resting = new Map<string, string>()

/** A plugin being written always runs, so its author sees what is wrong with it. */
const canRest = (p: Plugin) => !!p.manifest!.onDemand && !p.devPath
/** Its names are in the app's language, and the app may have a newer version of it. */
const thingsKey = (key: string) => [...(JSON.parse(key) as unknown[]).slice(0, -1), lang, version].join()
/** Its files are other ones: what it adds may be too. The count starts anew with the app, so it is not kept with the things. */
function filesChanged(id: string) {
  files.set(id, (files.get(id) ?? 0) + 1)
  lastThings.change((all) => delete all[id])
}

function keepThings(id: string, key: string) {
  const things: ReturnType<typeof lastThings.read>[string]['things'] = {}
  for (const [kind, list] of Object.entries(KINDS) as [AddedKind, (typeof KINDS)[AddedKind]][])
    if (kind !== 'widget' && kind !== 'sign') things[kind] = plugins[list].filter((x) => x.plugin === id).map(({ id, name, icon, hotkey, where, formats }) => ({ id, name, icon, hotkey, where, formats }))
  lastThings.change((all) => (all[id] = { key: thingsKey(key), things }))
}

/** Show what the plugin adds without starting it. False if that is not known yet. */
function rest(p: Plugin, key: string): boolean {
  const last = canRest(p) && lastThings.read()[p.id]
  if (!last || last.key !== thingsKey(key)) return false
  for (const [kind, list] of Object.entries(last.things) as [AddedKind, Added[]][])
    plugins[KINDS[kind]].push(...list.map((x) => ({ ...x, plugin: p.id, from: p.manifest!.name, old: true })))
  showKept(p)
  resting.set(p.id, key)
  plugins.status[p.id] = 'resting'
  return true
}

/** A sync may have brought a resting plugin items it has not seen: if it has signs, it has to say again where they are. */
async function wakeForSigns() {
  const kept = Object.entries(keptSigns())
  for (const [id, key] of [...resting]) {
    const signs = kept.find(([k]) => k.startsWith(`${id}/`))?.[1]
    if (!signs || (await itemsStamp(id)) === signs.stamp) continue
    const p = plugins.list.find((p) => p.id === id)
    if (p && resting.get(id) === key) start(p, key)
  }
}

/** Have a plugin do something: at once, or when it has started. */
function tell(id: string, ask: string, ...args: unknown[]) {
  const key = resting.get(id)
  const p = plugins.list.find((p) => p.id === id)
  if (key && p) start(p, key)
  const run = runs.get(id)
  if (plugins.status[id] === 'starting') run?.waiting.push(() => run.realm.tell(ask, ...args))
  else run?.realm.tell(ask, ...args)
}

// ---- The home screen of a phone (homeWidgets.ts)

const split = (key: string) => [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)] as const

/** Have a plugin draw one, when it has started. */
async function drawAtHome(key: string, size: unknown): Promise<unknown> {
  const [plugin, id] = split(key)
  if (!plugins.homeWidgets.some((w) => widgetKey(w) === key)) return null
  const rests = resting.get(plugin)
  const p = plugins.list.find((p) => p.id === plugin)
  if (rests && p) start(p, rests)
  const run = runs.get(plugin)
  if (run && plugins.status[plugin] === 'starting') await new Promise<void>((done) => run.waiting.push(done))
  return run?.realm.ask('drawHomeWidget', id, size)
}

/** Pressed before the plugins were there. */
let pressedAtHome = ''
/** One was pressed on the home screen, which opened the app. */
export function openHomeWidget(key: string) {
  const [plugin, id] = split(key)
  const isThere = plugins.homeWidgets.some((w) => widgetKey(w) === key)
  pressedAtHome = isThere ? '' : key
  if (isThere) tell(plugin, 'openHomeWidget', id)
}

const broken = new Map<string, string>()
/** Goes up when a plugin's files changed: its version may be the same. */
const files = new Map<string, number>()

/** Start what should be running, stop what should not, and start again what has changed. */
function reconcile() {
  const wanted = new Map<string, Plugin>()
  if (pluginsHere && place)
    for (const p of plugins.list) if ((fromStore(p) || settings.pluginDeveloper) && p.enabled && p.manifest && !missing(p).length) wanted.set(p.id, p)
  const keyOf = (p: Plugin) => JSON.stringify([p.manifest!.version, p.granted, p.devPath, files.get(p.id) ?? 0])
  for (const [id, run] of runs) {
    const p = wanted.get(id)
    if (!p || keyOf(p) !== run.key) stop(id)
  }
  for (const [id, key] of resting) {
    const p = wanted.get(id)
    if (p && keyOf(p) === key) continue
    resting.delete(id)
    forget(id)
  }
  for (const id of Object.keys(plugins.status)) if (!wanted.has(id)) (delete plugins.status[id], broken.delete(id))
  for (const [id, p] of wanted) {
    if (p.stuck && !runs.has(id) && !broken.has(id)) {
      plugins.status[id] = 'failed'
      failed(id, 'The app was closed while this plugin was busy, so it was not started again')
      broken.set(id, keyOf(p))
    }
    const run = runs.get(id)
    if (run) {
      run.plugin = p
      run.realm.tell('settings', valuesOf(p))
    } else if (!resting.has(id) && broken.get(id) !== keyOf(p) && !rest(p, keyOf(p))) start(p, keyOf(p))
  }
}

async function load() {
  const [list, elsewhere] = await Promise.all([listPlugins(), listElsewhere()])
  plugins.list = list
  plugins.elsewhere = elsewhere.filter((p) => p.origin === STORE).map((p) => p.id)
  plugins.loaded = true
  const here = new Set(list.map((p) => p.id))
  for (const only of [keepWidgetsOf, keepSignsOf, lastThings.onlyOf, metViews.onlyOf]) only(here)
  reconcile()
  wakeForSigns().catch(console.error)
}

// ---- Events

function send(run: Run, event: string, detail: unknown) {
  if (run.plugin.granted.includes(EVENTS[event]!)) run.realm.tell('event', event, detail)
}

/** Tell the plugins that listen (and may) that something happened. */
export function tellPlugins(event: string, detail: unknown) {
  for (const run of runs.values()) if (plugins.status[run.plugin.id] === 'on') send(run, event, detail)
}

// ---- What the screens do

/** The picture of a command or panel: one of the app's own by name, or a piece of a puzzle. */
export const iconOf = (x: Added): IconName => (hasIcon(x.icon) ? x.icon : 'puzzle')
/** 'ctrl+shift+b' as it is written on the keys. */
export const keysOf = (hotkey: string) => hotkey.split('+').map((k) => k.replace('arrow', '')).map((k) => k[0]!.toUpperCase() + k.slice(1)).join(' ')

/** A plugin that stopped working, tried again. */
export function restartPlugin(id: string) {
  broken.delete(id)
  const p = plugins.list.find((p) => p.id === id)
  if (p) p.stuck = false
  reconcile()
}

export function setSetting(p: Plugin, key: string, value: SettingValue) {
  p.settings = { ...valuesOf(p), [key]: value }
  void savePluginSettings(p.id, $state.snapshot(p.settings)).catch(console.error)
}

/** Show a page in a tab of its own. */
function inTab(page: Added, { key: name, title, given, beside }: { key: string; title: string; given: unknown; beside: boolean }) {
  if (plugins.dialog?.plugin === page.plugin) closeDialog()
  closePage()
  const tab = pageTabId(page.plugin, page.id, name)
  keepPage(tab, { plugin: page.plugin, page: page.id, key: name, title, icon: page.icon, given })
  openPageTab(tab, beside)
}

export function runCommand(c: Added) {
  plugins.palette = false
  if (plugins.pages.includes(c) && isBeside(c)) inTab(c, { key: '', title: c.name, given: null, beside: true })
  else if (plugins.pages.includes(c)) openPage(c)
  else if (plugins.panels.includes(c)) openPanel(c)
  else tell(c.plugin, 'command', c.id)
}

export function runAction(a: Added, selected: Selected) {
  tell(a.plugin, 'action', a.id, selected)
}

/** What a plugin has at words in a book was pressed. */
export function openSign({ by, bookId, cfi }: SignAt) {
  tell(by.plugin, 'sign', by.id, { bookId, cfi })
}

export const bookActionsFor = (book: Book) => plugins.bookActions.filter((a) => !a.formats || a.formats.includes(book.format))
export function runBookAction(a: Added, book: Book) {
  tell(a.plugin, 'bookAction', a.id, bookFor(book))
}

export function runSource(s: Added) {
  tell(s.plugin, 'source', s.id)
}

export function runWidget(w: Added, at: number) {
  tell(w.plugin, 'widget', w.id, at)
}

/** The library is on show again: what its widgets say may have changed. */
export function redrawWidgets() {
  drawHomeWidgets(drawAtHome)
  for (const plugin of new Set(plugins.widgets.filter((w) => !w.old).map((w) => w.plugin))) runs.get(plugin)?.realm.tell('widgets')
}

export function closeDialog() {
  const was = plugins.dialog
  plugins.dialog = null
  if (was) tell(was.plugin, 'closeDialog')
}

/** The running plugins with something to set or do while reading, for the settings over a book. */
export const inBook = () =>
  plugins.list
    .filter((p) => plugins.status[p.id] === 'on' || plugins.status[p.id] === 'resting')
    .map((p) => ({ plugin: p, things: usable().filter((x) => x.plugin === p.id) }))
    .filter(({ plugin, things }) => things.length || plugin.manifest?.settings.length)

export function openPanel(p: Added) {
  if (plugins.panel === p) return
  closePanel()
  closePage()
  plugins.panel = p
  tell(p.plugin, 'openPanel', p.id)
}

export function closePanel() {
  const was = plugins.panel
  plugins.panel = null
  if (was) tell(was.plugin, 'closeView')
}

/** Show a page of a plugin's over the window. `given`: what the plugin wants it to open with. */
export function openPage(p: Added, given?: unknown) {
  closeDialog()
  closePanel()
  if (plugins.page && plugins.page.plugin !== p.plugin) closePage()
  plugins.palette = false
  plugins.page = p
  tell(p.plugin, 'openPage', p.id, given ?? null)
}

export function closePage() {
  const was = plugins.page
  plugins.page = null
  if (was) tell(was.plugin, 'closeView')
}

/** Lay each plugin's frame over one of its tabs on screen: the one in use, or the one it was over, or the first. While the
 *  plugin has a panel or a page of its own open, that is what the frame is for. */
function holdTabs() {
  const busy = (id: string) => plugins.page?.plugin === id || plugins.panel?.plugin === id
  const wanted: Record<string, string> = {}
  const { held } = pageTabs
  for (const id of Object.keys(pageTabs.places)) {
    const page = pageOf(id)
    if (!page || busy(page.plugin) || !plugins.pages.some((x) => x.plugin === page.plugin && x.id === page.page)) continue
    const other = wanted[page.plugin]
    if (!other || id === tabs.now.active || (id === untrack(() => held[page.plugin]) && other !== tabs.now.active)) wanted[page.plugin] = id
  }
  untrack(() => {
    for (const [plugin, id] of Object.entries(held)) {
      if (wanted[plugin] === id) continue
      delete held[plugin]
      if (!wanted[plugin] && !busy(plugin)) tell(plugin, 'closeView')
    }
    for (const [plugin, id] of Object.entries(wanted)) {
      if (held[plugin] === id) continue
      held[plugin] = id
      const { page, given, key } = pageOf(id)!
      tell(plugin, 'openPage', page, given ?? null, key)
    }
  })
}

/** The frame a plugin runs in, among all of them. */
export const frameOf = (plugin: string) => runs.get(plugin)?.realm.frame

/** A key press anywhere in the app, the book's pages and the plugins' panels included. True if it was a plugin's. */
export function pluginKey(e: KeyboardEvent): boolean {
  if (e.defaultPrevented) return false
  const keys = pressed(e)
  if (!keys) return false
  // With books picked in the library, Ctrl+P pins them (SelectionBar).
  if (keys === 'ctrl+p' && usable().length && !selection.ids.length) plugins.palette = !plugins.palette
  else {
    const c = plugins.commands.find((x) => x.hotkey === keys && isHere(x))
    if (!c) return false
    runCommand(c)
  }
  e.preventDefault()
  return true
}

const POLL_MS = 1000

/** Run the plugins in this window, their frames in `into`, until the function given back is called. */
export function runPlugins(into: HTMLElement): () => void {
  place = into
  const offs: (() => void)[] = []
  let over = false
  const keep = (off: Promise<() => void>) => void off.then((f) => (over ? f() : offs.push(f)))
  const seen = new Map<string, string>()

  void (async () => {
    version = await invoke<string>('update_current_version').catch(() => '')
    if (!over) await load().catch((e) => console.error('No plugins', e))
  })()

  keep(
    listen<{ id: string; files: boolean }>('plugins-changed', ({ payload }) => {
      if (payload.files) filesChanged(payload.id)
      void load().catch(console.error)
    }),
  )
  // A plugin changed a book's list, here or in another window.
  keep(listen<{ kind: Kind; bookId: string }>('plugin-wrote', ({ payload }) => {
    if (reading()?.book.id === payload.bookId) reading()!.changed(payload.kind)
    else tellPlugins(payload.kind, { bookId: payload.bookId })
  }))

  // What was read was added to the statistics, or some of them were deleted.
  keep(listen(CHANGED, () => tellPlugins('stats', null)))

  // The same plugin in another window kept something: what this one holds is old.
  keep(listen<{ id: string; from: string }>('plugin-data', ({ payload }) => {
    if (payload.from !== here) runs.get(payload.id)?.realm.tell('data')
  }))
  keep(listen<{ id: string; from: string }>('plugin-items', ({ payload }) => {
    if (payload.from !== here) runs.get(payload.id)?.realm.tell('items')
  }))
  // It said where its signs are in another window, while it rests in this one.
  keep(listen<{ plugin: string; key: string; signs: Sign[]; from: string }>('plugin-signs', ({ payload }) => {
    if (payload.from !== here && plugins.signs.some((s) => widgetKey(s) === payload.key)) places = { ...places, [payload.key]: payload.signs }
  }))
  // A sync may have brought settings, items, or word of a plugin on another device.
  keep(listen('plugins-synced', () => {
    void load().catch(console.error)
    for (const run of runs.values()) run.realm.tell('items')
    tellPlugins('stats', null)
  }))

  offs.push(
    onReading((book, before) => {
      bookOpen.now = !!book
      if (before) tellPlugins('book-close', bookFor(before.book))
      if (book) tellPlugins('book-open', bookFor(book.book))
      closePage()
    }),
  )

  // A plugin loaded from its author's folder starts again whenever a file in it is saved.
  const poll = setInterval(async () => {
    if (document.hidden || !settings.pluginDeveloper) return
    for (const p of plugins.list) {
      if (!p.devPath || !p.enabled) continue
      const stamp = await pluginStamp(p.id).catch(() => '')
      const old = seen.get(p.id)
      seen.set(p.id, stamp)
      if (stamp && old && stamp !== old) {
        filesChanged(p.id)
        await load().catch(console.error)
      }
    }
  }, POLL_MS)

  offs.push(
    $effect.root(() => {
      $effect(holdTabs)
      // While one starts, the list is not whole: a widget of its on the home screen would say that it is gone.
      $effect(() => {
        if (!homeWidgetsHere || !plugins.loaded || Object.values(plugins.status).includes('starting')) return
        offerHomeWidgets(plugins.homeWidgets.map((w) => ({ key: widgetKey(w), name: w.name, from: w.from })))
        untrack(() => {
          drawHomeWidgets(drawAtHome)
          if (pressedAtHome) openHomeWidget(pressedAtHome)
        })
      })
      $effect(() => {
        void settings.pluginDeveloper
        untrack(reconcile)
      })
      // No plugin listens on behind the reader's back.
      $effect(() => {
        if (recorder.plugin && !isShowing(recorder.plugin)) untrack(endRecording)
      })
      $effect(() => {
        void [settings.theme, settings.animations, settings.customTheme?.bg, settings.customTheme?.fg, settings.customTheme?.accent]
        // The theme's colours are on the page by the next frame.
        requestAnimationFrame(() => runs.forEach((r) => r.realm.tell('look', look())))
      })
    }),
  )
  const system = matchMedia('(prefers-color-scheme: dark)')
  const onSystem = () => runs.forEach((r) => r.realm.tell('look', look()))
  system.addEventListener('change', onSystem)
  // One was placed or resized on the home screen; or the reader comes from there, or goes there.
  const onHome = () => drawHomeWidgets(drawAtHome)
  addEventListener('readahead-widgets', onHome)
  document.addEventListener('visibilitychange', onHome)

  return () => {
    over = true
    clearInterval(poll)
    system.removeEventListener('change', onSystem)
    removeEventListener('readahead-widgets', onHome)
    document.removeEventListener('visibilitychange', onHome)
    for (const off of offs) off()
    for (const id of [...runs.keys()]) stop(id)
    place = null
  }
}
