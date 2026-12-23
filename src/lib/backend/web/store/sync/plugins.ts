// Plugins between devices (src-tauri/src/sync/plugins.rs): which ones each device has, their settings, and what they
// keep item by item, in a document of its own (`plugins.json`). Nothing here installs or removes a plugin.

import type { Db } from '../db'
import { DATA, SETTING, takeSettings } from '../pluginItems'
import type { Provider } from './engine'
import { PLUGINS_FILE } from './layout'
import { TOMBSTONE_TTL_MS, canon, mergeRecords } from './state'

const VERSION = 1
const DAY_MS = 24 * 60 * 60 * 1000
/** A device says again this often that it has a plugin... */
const REPEAT_MS = 30 * DAY_MS
/** ...and one not heard from for this long (a lost phone, a browser that was emptied) no longer counts. */
const DEVICE_TTL_MS = 180 * DAY_MS

interface DeviceState {
  installed: boolean
  /** The GitHub repository it was downloaded from. */
  origin: string | null
  updatedAt: number
}
interface ItemState {
  /** JSON, as the plugin gave it; null once removed. */
  value: string | null
  updatedAt: number
}
export interface PluginState {
  devices: Record<string, DeviceState>
  settings: Record<string, ItemState>
  items: Record<string, ItemState>
}
export type PluginsState = Record<string, PluginState>

/** Without a prototype: a key may be any word, "constructor" too. */
const bare = <T>(): Record<string, T> => Object.create(null)
const none = (): PluginState => ({ devices: bare(), settings: bare(), items: bare() })

export function parsePlugins(json: string): PluginsState {
  let raw
  try {
    raw = JSON.parse(json)
    if (typeof raw?.version !== 'number') throw new Error('no version')
  } catch (e) {
    throw `The synced plugins could not be read (${e instanceof Error ? e.message : e}). They were left alone.`
  }
  if (raw.version > VERSION) throw 'Your plugins were synced by a newer version of Readahead. Please update to sync them here.'
  return Object.fromEntries(Object.entries<Partial<PluginState>>(raw.plugins ?? {}).map(([id, p]) => [id, { ...none(), ...p }]))
}

export const serializePlugins = (plugins: PluginsState) => JSON.stringify(canon({ version: VERSION, plugins }))

const mergeItems = (a: Record<string, ItemState>, b: Record<string, ItemState>, now: number) =>
  mergeRecords(a, b, (i) => [i.updatedAt, i.value], (i) => i.value === null, now)

/** Whether anything still needs what is known about a plugin: a device that has it, or a change not long ago. */
function isWanted(p: PluginState, now: number) {
  const devices = Object.values(p.devices)
  if (devices.some((d) => d.installed)) return true
  return [...devices, ...Object.values(p.settings), ...Object.values(p.items)].some((x) => now - x.updatedAt < TOMBSTONE_TTL_MS)
}

/** Per item, setting and device, the latest change wins. */
export function mergePlugins(a: PluginsState, b: PluginsState, now: number): PluginsState {
  const out: PluginsState = {}
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [x, y] = [a[id] ?? none(), b[id] ?? none()]
    const devices = mergeRecords(x.devices, y.devices, (d) => [d.updatedAt, d.installed, d.origin], () => false, now)
    const p: PluginState = {
      devices: Object.fromEntries(Object.entries(devices).filter(([, d]) => now - d.updatedAt < DEVICE_TTL_MS)),
      settings: mergeItems(x.settings, y.settings, now),
      items: mergeItems(x.items, y.items, now),
    }
    if (isWanted(p, now)) out[id] = p
  }
  return out
}

/** The name this device goes by among the reader's: made up, and only there to tell them apart. */
function device(db: Db): string {
  const have = db.one<{ value: string }>("SELECT value FROM meta WHERE key = 'sync.device'")?.value
  if (have) return have
  const id = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
  db.run("INSERT INTO meta (key, value) VALUES ('sync.device', ?1)", id)
  return id
}

/** Everything this device knows about plugins, its own list brought up to date first. */
export function readPlugins(db: Db): PluginsState {
  const [me, at] = [device(db), Date.now()]
  db.run(
    `INSERT INTO plugin_devices (plugin, device, origin, installed, updated_at)
     SELECT id, ?1, origin, 1, ?2 FROM plugins WHERE true
     ON CONFLICT(plugin, device) DO UPDATE SET origin = excluded.origin, installed = 1,
         updated_at = MAX(excluded.updated_at, plugin_devices.updated_at + 1)
     WHERE plugin_devices.installed = 0 OR plugin_devices.origin IS NOT excluded.origin
         OR excluded.updated_at - plugin_devices.updated_at > ?3`,
    me, at, REPEAT_MS,
  )
  db.run(
    `UPDATE plugin_devices SET installed = 0, updated_at = MAX(?2, updated_at + 1)
     WHERE device = ?1 AND installed = 1 AND plugin NOT IN (SELECT id FROM plugins)`,
    me, at,
  )
  const out: PluginsState = {}
  for (const r of db.all<Record<string, any>>('SELECT plugin, device, origin, installed, updated_at FROM plugin_devices'))
    (out[r.plugin] ??= none()).devices[r.device] = { origin: r.origin, installed: r.installed !== 0, updatedAt: r.updated_at }
  for (const r of db.all<Record<string, any>>('SELECT plugin, kind, key, value, updated_at FROM plugin_items'))
    (out[r.plugin] ??= none())[r.kind === SETTING ? 'settings' : 'items'][r.key] = { value: r.value, updatedAt: r.updated_at }
  return out
}

const LISTS = [[DATA, 'items'], [SETTING, 'settings']] as const

/**
 * Write what the merge brought. A plugin may have kept something while the sync waited for the network, so an item is
 * only replaced by a later one, and only removed if it is still as it was read (`local`).
 */
export function applyPlugins(db: Db, local: PluginsState, merged: PluginsState) {
  db.tx(() => {
    for (const [id, p] of Object.entries(merged)) {
      const mine = local[id] ?? none()
      for (const [name, d] of Object.entries(p.devices)) {
        if (mine.devices[name] === d) continue
        db.run(
          `INSERT INTO plugin_devices (plugin, device, origin, installed, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(plugin, device) DO UPDATE SET origin = excluded.origin, installed = excluded.installed,
               updated_at = excluded.updated_at
           WHERE excluded.updated_at >= plugin_devices.updated_at`,
          id, name, d.origin, d.installed, d.updatedAt,
        )
      }
      let settings = false
      for (const [kind, list] of LISTS) {
        for (const [key, item] of Object.entries(p[list])) {
          if (mine[list][key] === item) continue // the merge keeps what it was given, unless the other is newer
          settings ||= kind === SETTING
          db.run(
            `INSERT INTO plugin_items (plugin, kind, key, value, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(plugin, kind, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
             WHERE excluded.updated_at >= plugin_items.updated_at`,
            id, kind, key, item.value, item.updatedAt,
          )
        }
      }
      if (settings) takeSettings(db, id)
    }
    // What the merge has forgotten: removed long ago, or of a plugin no device has.
    for (const [id, mine] of Object.entries(local)) {
      const kept = merged[id] ?? none()
      for (const name of Object.keys(mine.devices)) if (!Object.hasOwn(kept.devices, name)) db.run('DELETE FROM plugin_devices WHERE plugin = ?1 AND device = ?2', id, name)
      for (const [kind, list] of LISTS)
        for (const [key, item] of Object.entries(mine[list]))
          if (!Object.hasOwn(kept[list], key)) db.run('DELETE FROM plugin_items WHERE plugin = ?1 AND kind = ?2 AND key = ?3 AND updated_at = ?4', id, kind, key, item.updatedAt)
    }
  })
}

/** Sync the plugins' document with one place. */
export async function syncPlugins(db: Db, provider: Pick<Provider, 'readRoot' | 'writeRoot'>) {
  const stored = await provider.readRoot(PLUGINS_FILE)
  const remote = stored ? parsePlugins(new TextDecoder().decode(stored)) : {}
  const local = readPlugins(db)
  const merged = mergePlugins(local, remote, Date.now())
  applyPlugins(db, local, merged)
  const json = serializePlugins(merged)
  if (json !== serializePlugins(remote)) await provider.writeRoot(PLUGINS_FILE, new TextEncoder().encode(json))
}
