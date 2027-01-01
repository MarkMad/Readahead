import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { isMobile, isWeb } from '../platform/platform'
import { STORE } from './github'

/**
 * Whether plugins can run here (docs/plugins.md). Trusted types keep a plugin from making itself a page of its own; in a
 * browser, or an old webview, that does not have them, nothing would.
 */
export const pluginsHere = 'trustedTypes' in globalThis

/** Whether a plugin can be loaded from its author's folder, or write to one. */
export const foldersHere = !isWeb && !isMobile
/** Whether a plugin can talk to a server of the reader's own. */
export const serversHere = !isWeb

/** A setting a plugin offers, from its manifest: the app draws it and keeps its value. */
export type Setting = { key: string; name: string; description: string } & (
  | { type: 'toggle'; default: boolean }
  /** `secret`: a key or a password, shown as dots. */
  | { type: 'text'; default: string; secret?: boolean }
  | { type: 'number'; default: number; min: number; max: number; step: number }
  | { type: 'select'; default: string; options: { value: string; name: string }[] }
  | { type: 'color'; default: string }
)

export type SettingValue = string | number | boolean
export type Values = Record<string, SettingValue>

/** What a plugin says about itself (src-tauri/src/plugins/manifest.rs, which has checked it). */
export interface Manifest {
  id: string
  name: string
  version: string
  author: string
  /** The author's website. */
  authorUrl?: string
  minAppVersion?: string
  /** Started only when something it adds is first used. */
  onDemand?: boolean
  permissions: string[]
  settings: Setting[]
}

/** A plugin on this device. */
export interface Plugin {
  id: string
  /** null when its files are gone or broken; `error` says how. */
  manifest: Manifest | null
  error: string | null
  enabled: boolean
  /** The GitHub repository it was downloaded from, as `owner/name`. */
  origin: string | null
  /** The permissions the reader agreed to. */
  granted: string[]
  settings: Values
  readme: string
  banner: boolean
  /** The banner itself, where its files are not served (the web version). */
  bannerUrl?: string | null
  /** The folder picked for it (`fs:folder`). */
  folder: string | null
  /** The reader's own server, by the address they typed for it (`server:own`). */
  server: string | null
  /** Loaded from a folder its author is working in. */
  devPath: string | null
  /** Which of the plugins' addresses is its own (src-tauri/src/plugins/serve.rs). */
  slot: string
  /** The app was closed while it waited for this plugin. */
  stuck: boolean
}

/** Where a plugin is added from. */
export type Source =
  | { kind: 'zip'; path: string }
  | { kind: 'folder'; path: string }
  /** One downloaded from GitHub (github.ts): `zip` is the file itself, in base64. */
  | { kind: 'github'; zip: string; repo: string }

/** Whether a plugin is from the store: the others run only in developer mode. */
export const fromStore = (p: Plugin) => p.origin === STORE

/**
 * Whether a plugin is made by Readahead itself. Anyone can write that name in a manifest, so it counts only in the store,
 * where every plugin is read before it is added.
 */
export const isOfficial = (inStore: boolean, author: string) => inStore && author === 'Readahead'

/** A plugin that is about to be added. */
export interface Offer {
  manifest: Manifest
  readme: string
  banner: string | null
  /** The version it would replace. */
  installed: string | null
  /** What the reader allowed that version. */
  granted: string[]
}

export const listPlugins = () => invoke<Plugin[]>('plugins_list')
export const inspectPlugin = (source: Source) => invoke<Offer>('plugin_inspect', { source })
export const installPlugin = (source: Source, permissions: string[]) => invoke<string>('plugin_install', { source, permissions })
export const agreeToPlugin = (id: string, permissions: string[]) => invoke<void>('plugin_agree', { id, permissions })
/** `everywhere`: what it saved is deleted on the reader's other devices too, and not only taken off this one. */
export const removePlugin = (id: string, everywhere = false) => invoke<void>('plugin_remove', { id, everywhere })
/** The app waits for a plugin, or no longer does. Kept only where one that is stuck takes the app with it: on a phone. */
export const setBusy = (id: string, busy: boolean) => void invoke('plugin_busy', { id, busy }).catch(console.error)
export const setPluginEnabled = (id: string, enabled: boolean) => invoke<void>('plugin_set_enabled', { id, enabled })
export const savePluginSettings = (id: string, settings: Values) => invoke<void>('plugin_save_settings', { id, settings })
/** The plugins the reader's other devices have and this one does not, with the repository each is from. */
export const listElsewhere = () => invoke<{ id: string; origin: string }[]>('plugins_elsewhere')
/** Another text whenever something the plugin keeps as items changed. */
export const itemsStamp = (id: string) => invoke<string>('plugin_items_stamp', { id })
export const pluginStamp = (id: string) => invoke<string>('plugin_stamp', { id })

/** The address of a plugin's file; '' is the page it runs in. Each plugin has a site of its own (serve.rs). */
const pluginUrl = ({ id, slot }: Plugin, file = '') =>
  `${convertFileSrc('', 'readahead-plugin').replace(/localhost\/?$/, `${slot}.localhost`)}/${id}/${file}`

export const bannerOf = (p: Plugin) => p.bannerUrl ?? pluginUrl(p, `banner.png?${p.manifest?.version}`)

/** The page a plugin's frame opens (frame/cage.js), and the plugin's own page as seen from there. */
export const framePages = (p: Plugin) =>
  isWeb ? { url: new URL('plugin/cage.html', document.baseURI).href, page: 'frame.html' } : { url: pluginUrl(p), page: 'frame' }

/** A plugin's code, where its frame cannot ask for it (the web version, backend/web/plugins/link.ts). */
export const codeOf = (p: Plugin): Promise<unknown> => (isWeb ? invoke('plugin_code', { id: p.id }) : Promise.resolve(undefined))

/** What the reader typed as their own server's address, made whole; '' and null are none. */
export const setPluginServer = (id: string, address: string) => invoke<string | null>('plugin_set_server', { id, address })

/** The permissions a plugin asks for that the reader has not agreed to: it does not run until they do. */
export const missing = (p: Plugin) => (p.manifest?.permissions ?? []).filter((x) => !p.granted.includes(x))

/** Whether `value` can be the value of a setting. */
export function fits(s: Setting, value: unknown): value is SettingValue {
  switch (s.type) {
    case 'toggle':
      return typeof value === 'boolean'
    case 'text':
      return typeof value === 'string' && value.length <= 10_000
    case 'number':
      return typeof value === 'number' && value >= s.min && value <= s.max
    case 'select':
      return s.options.some((o) => o.value === value)
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
  }
}

/** The value of every setting of a plugin: the one chosen, or the plugin's own. */
export const valuesOf = (p: Plugin): Values =>
  Object.fromEntries((p.manifest?.settings ?? []).map((s) => [s.key, fits(s, p.settings[s.key]) ? p.settings[s.key]! : s.default]))

/** A piece of a description: words, or a link. */
export interface Piece {
  text: string
  url?: string
}

const MAX_ABOUT = 400

/**
 * The first of a README's two sections, which says what the plugin does (the store's README has the format). Its links,
 * `[words](https://...)`, stay links.
 */
export function shortDescription(readme: string): Piece[] {
  const found = /^##\s+Short description\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(readme)
  const all = (found?.[1] ?? '').replace(/\s+/g, ' ').trim()
  const plain = (text: string) => text.replace(/[*_`]/g, '')
  const out: Piece[] = []
  let [at, left] = [0, MAX_ABOUT]
  const add = (text: string, url?: string) => {
    const short = plain(text).slice(0, left)
    left -= short.length
    if (short) out.push(url ? { text: short, url } : { text: short })
  }
  for (const m of all.matchAll(/\[([^\]]+)\]\((https:\/\/[^\s()]+)\)/g)) {
    add(all.slice(at, m.index))
    add(m[1]!, m[2])
    at = m.index + m[0].length
  }
  add(all.slice(at))
  return out
}
