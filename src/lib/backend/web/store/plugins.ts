// The plugins of the web version (src-tauri/src/plugins/mod.rs): their files are in the library's database, and their
// code is handed to the page rather than served.

import type { Offer, Plugin } from '../../../plugins/plugins'
import { link } from '../plugins/link'
import { allowsHost, readManifest } from '../plugins/manifest'
import { readPackage, type Files } from '../plugins/package'
import type { Ctx, Handler } from './context'
import { DATA, forgetItems, itemsStamp, listItems, MAX_DATA, noteSettings, setItem, takeSettings } from './pluginItems'

declare const __APP_VERSION__: string

const MAX_BANNER = 500 * 1024

/** How long a plugin may take before it is written down, and what will write it. */
const BUSY_MS = 1000
const late = new Map<string, ReturnType<typeof setTimeout>>()

interface Row {
  id: string
  enabled: number
  granted: string
  settings: string
  stuck: number
  origin: string | null
}
const COLUMNS = 'id, enabled, granted, settings, stuck, origin'

function row(ctx: Ctx, id: string): Row {
  const found = ctx.db.one<Row>(`SELECT ${COLUMNS} FROM plugins WHERE id = ?1`, id)
  if (!found) throw `There is no plugin called ${id}`
  return found
}

function files(ctx: Ctx, id: string, only?: string[]): Files {
  const all = ctx.db.all<{ path: string; content: Uint8Array }>('SELECT path, content FROM plugin_files WHERE plugin = ?1', id)
  return new Map(all.filter((f) => !only || only.includes(f.path)).map((f) => [f.path, f.content]))
}

const text = (bytes?: Uint8Array) => (bytes ? new TextDecoder().decode(bytes).slice(0, 20_000) : '')

function picture(bytes?: Uint8Array): string | null {
  if (!bytes || bytes.length > MAX_BANNER || ![0x89, 0x50, 0x4e, 0x47].every((b, i) => bytes[i] === b)) return null
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/png;base64,${btoa(binary)}`
}

function describe(ctx: Ctx, r: Row): Plugin {
  const has = files(ctx, r.id, ['manifest.json', 'README.md', 'banner.png'])
  let manifest: Plugin['manifest'] = null
  let error: string | null = null
  try {
    const json = has.get('manifest.json')
    if (!json) throw 'Its files are not here: install it again. What it kept is still there'
    manifest = readManifest(json, __APP_VERSION__)
  } catch (e) {
    error = String(e)
  }
  const bannerUrl = picture(has.get('banner.png'))
  return {
    id: r.id,
    manifest,
    error,
    enabled: !!r.enabled,
    origin: r.origin,
    granted: JSON.parse(r.granted),
    settings: JSON.parse(r.settings),
    readme: text(has.get('README.md')),
    banner: !!bannerUrl,
    bannerUrl,
    folder: null,
    devPath: null,
    slot: '',
    stuck: !!r.stuck,
  }
}

/** The permissions a plugin gets: what it asks for, all of which the reader must have been shown. */
function agreed(asks: string[], shown: unknown): string {
  if (!Array.isArray(shown) || asks.some((p) => !shown.includes(p))) throw 'The plugin changed what it asks for. Look at it again before allowing it'
  return JSON.stringify(asks)
}

const open = (zip?: Uint8Array) => readPackage(zip ?? new Uint8Array(), __APP_VERSION__)

function toKeep(value: unknown): string {
  const json = JSON.stringify(value ?? null)
  if (json.length > MAX_DATA) throw `A plugin can keep up to ${MAX_DATA / 1024 / 1024} MB`
  return json
}

const commands: Record<string, Handler> = {
  plugins_list: (ctx): Plugin[] => ctx.db.all<Row>(`SELECT ${COLUMNS} FROM plugins ORDER BY lower(id)`).map((r) => describe(ctx, r)),

  plugin_inspect(ctx, _args, { body }): Offer {
    const { manifest, files } = open(body)
    const old = ctx.db.one<Row>(`SELECT ${COLUMNS} FROM plugins WHERE id = ?1`, manifest.id)
    return {
      manifest,
      readme: text(files.get('README.md')),
      banner: picture(files.get('banner.png')),
      installed: old ? (describe(ctx, old).manifest?.version ?? null) : null,
      granted: old ? JSON.parse(old.granted) : [],
    }
  },

  plugin_install(ctx, { permissions, origin }, { body }): string {
    const { manifest, files } = open(body)
    link(files) // a plugin that cannot run here is not added
    const granted = agreed(manifest.permissions, permissions)
    ctx.db.tx(() => {
      ctx.db.run(
        `INSERT INTO plugins (id, enabled, granted, origin, added_at) VALUES (?1, 1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET enabled = 1, granted = excluded.granted, origin = excluded.origin, stuck = 0`,
        manifest.id, granted, origin ?? null, Date.now(),
      )
      ctx.db.run('DELETE FROM plugin_files WHERE plugin = ?1', manifest.id)
      for (const [path, content] of files) ctx.db.run('INSERT INTO plugin_files (plugin, path, content) VALUES (?1, ?2, ?3)', manifest.id, path, content)
      takeSettings(ctx.db, manifest.id)
    })
    return manifest.id
  },

  plugin_agree(ctx, { id, permissions }) {
    const { manifest, error } = describe(ctx, row(ctx, id))
    if (!manifest) throw error
    ctx.db.run('UPDATE plugins SET granted = ?2, enabled = 1 WHERE id = ?1', id, agreed(manifest.permissions, permissions))
  },

  plugin_remove(ctx, { id, everywhere }) {
    ctx.db.tx(() => {
      ctx.db.run('DELETE FROM plugins WHERE id = ?1', id)
      ctx.db.run('DELETE FROM plugin_files WHERE plugin = ?1', id)
      forgetItems(ctx.db, id, !!everywhere)
    })
  },

  plugin_set_enabled: (ctx, { id, enabled }) => ctx.db.run('UPDATE plugins SET enabled = ?2, stuck = 0 WHERE id = ?1', id, !!enabled),
  plugin_save_settings(ctx, { id, settings }) {
    const { manifest, settings: old } = describe(ctx, row(ctx, id))
    ctx.db.tx(() => {
      noteSettings(ctx.db, id, manifest, old, settings)
      ctx.db.run('UPDATE plugins SET settings = ?2 WHERE id = ?1', id, toKeep(settings))
    })
  },
  plugin_data: (ctx, { id }) => JSON.parse(ctx.db.one<{ data: string }>('SELECT data FROM plugins WHERE id = ?1', id)?.data ?? 'null'),
  plugin_save_data: (ctx, { id, data }) => ctx.db.run('UPDATE plugins SET data = ?2 WHERE id = ?1', id, toKeep(data)),
  plugin_items: (ctx, { id }) => listItems(ctx.db, id, DATA),
  plugin_items_stamp: (ctx, { id }) => itemsStamp(ctx.db, id),
  plugin_set_item: (ctx, { id, key, value }) => setItem(ctx.db, id, key, value),
  plugins_elsewhere: (ctx) =>
    ctx.db.all(
      `SELECT DISTINCT plugin AS id, origin FROM plugin_devices
       WHERE installed = 1 AND origin IS NOT NULL AND plugin NOT IN (SELECT id FROM plugins) ORDER BY plugin`,
    ),

  /** The page may be stuck by now: this worker is not (see `plugin_busy` in src-tauri/src/plugins/mod.rs). */
  plugin_busy(ctx, { id, busy }) {
    clearTimeout(late.get(id))
    const write = () => ctx.db.run('UPDATE plugins SET stuck = ?2 WHERE id = ?1 AND stuck <> ?2', id, !!busy)
    if (busy) late.set(id, setTimeout(write, BUSY_MS))
    else write()
  },

  /** What a plugin runs with, for its frame. */
  plugin_code(ctx, { id }) {
    if (!row(ctx, id).enabled) throw `${id} is off`
    return link(files(ctx, id))
  },
  plugin_may_ask(ctx, { id, host }): boolean {
    const p = describe(ctx, row(ctx, id))
    return p.enabled && allowsHost(p.granted, host)
  },
}
export default commands
