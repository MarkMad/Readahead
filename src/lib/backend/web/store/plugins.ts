// The plugins of the web version (src-tauri/src/plugins/mod.rs): their files are in the library's database, and their
// code is handed to the page rather than served.

import type { Offer, Plugin } from '../../../plugins/plugins'
import { link } from '../plugins/link'
import { allowsHost, readManifest } from '../plugins/manifest'
import { readPackage, type Files } from '../plugins/package'
import type { Ctx, Handler } from './context'

declare const __APP_VERSION__: string

const MAX_DATA = 5 * 1024 * 1024
const MAX_BANNER = 500 * 1024

/** The plugins that come with the app, by id. */
const BUILTIN = new Map<string, Files>()
for (const [path, text] of Object.entries(import.meta.glob<string>('../../../plugins/builtin/*/*', { query: '?raw', import: 'default', eager: true }))) {
  const [id, file] = path.split('/').slice(-2) as [string, string]
  BUILTIN.set(id, (BUILTIN.get(id) ?? new Map()).set(file, new TextEncoder().encode(text)))
}

/** How long a plugin may take before it is written down, and what will write it. */
const BUSY_MS = 1000
const late = new Map<string, ReturnType<typeof setTimeout>>()

interface Row {
  id: string
  enabled: number
  granted: string
  settings: string
  stuck: number
}

function row(ctx: Ctx, id: string): Row {
  const found = ctx.db.one<Row>('SELECT id, enabled, granted, settings, stuck FROM plugins WHERE id = ?1', id)
  if (!found) throw `There is no plugin called ${id}`
  return found
}

function files(ctx: Ctx, id: string, only?: string[]): Files {
  const own = BUILTIN.get(id)
  if (own) return own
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
    manifest = readManifest(has.get('manifest.json') ?? new Uint8Array(), __APP_VERSION__)
  } catch (e) {
    error = String(e)
  }
  const builtin = BUILTIN.has(r.id)
  const bannerUrl = picture(has.get('banner.png'))
  return {
    id: r.id,
    manifest,
    error,
    enabled: !!r.enabled,
    builtin,
    // The app's own get all they ask for.
    granted: builtin ? (manifest?.permissions ?? []) : JSON.parse(r.granted),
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

function open(zip?: Uint8Array) {
  const found = readPackage(zip ?? new Uint8Array(), __APP_VERSION__)
  if (BUILTIN.has(found.manifest.id)) throw `Readahead comes with a plugin called ${found.manifest.id}: give this one another id`
  return found
}

function toKeep(value: unknown): string {
  const json = JSON.stringify(value ?? null)
  if (json.length > MAX_DATA) throw `A plugin can keep up to ${MAX_DATA / 1024 / 1024} MB`
  return json
}

const commands: Record<string, Handler> = {
  plugins_list(ctx): Plugin[] {
    for (const id of BUILTIN.keys()) ctx.db.run('INSERT OR IGNORE INTO plugins (id, enabled, added_at) VALUES (?1, 1, ?2)', id, Date.now())
    return ctx.db
      .all<Row>('SELECT id, enabled, granted, settings, stuck FROM plugins ORDER BY lower(id)')
      .map((r) => describe(ctx, r))
  },

  plugin_inspect(ctx, _args, { body }): Offer {
    const { manifest, files } = open(body)
    const old = ctx.db.one<Row>('SELECT id, enabled, granted, settings, stuck FROM plugins WHERE id = ?1', manifest.id)
    return {
      manifest,
      readme: text(files.get('README.md')),
      banner: picture(files.get('banner.png')),
      installed: old ? (describe(ctx, old).manifest?.version ?? null) : null,
      granted: old ? JSON.parse(old.granted) : [],
    }
  },

  plugin_install(ctx, { permissions }, { body }): string {
    const { manifest, files } = open(body)
    link(files) // a plugin that cannot run here is not added
    const granted = agreed(manifest.permissions, permissions)
    ctx.db.tx(() => {
      ctx.db.run(
        `INSERT INTO plugins (id, enabled, granted, added_at) VALUES (?1, 1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET enabled = 1, granted = excluded.granted, stuck = 0`,
        manifest.id, granted, Date.now(),
      )
      ctx.db.run('DELETE FROM plugin_files WHERE plugin = ?1', manifest.id)
      for (const [path, content] of files) ctx.db.run('INSERT INTO plugin_files (plugin, path, content) VALUES (?1, ?2, ?3)', manifest.id, path, content)
    })
    return manifest.id
  },

  plugin_agree(ctx, { id, permissions }) {
    const { manifest, error } = describe(ctx, row(ctx, id))
    if (!manifest) throw error
    ctx.db.run('UPDATE plugins SET granted = ?2, enabled = 1 WHERE id = ?1', id, agreed(manifest.permissions, permissions))
  },

  plugin_remove(ctx, { id }) {
    if (BUILTIN.has(id)) throw `There is no plugin called ${id} to remove`
    ctx.db.tx(() => {
      ctx.db.run('DELETE FROM plugins WHERE id = ?1', id)
      ctx.db.run('DELETE FROM plugin_files WHERE plugin = ?1', id)
    })
  },

  plugin_set_enabled: (ctx, { id, enabled }) => ctx.db.run('UPDATE plugins SET enabled = ?2, stuck = 0 WHERE id = ?1', id, !!enabled),
  plugin_save_settings: (ctx, { id, settings }) => ctx.db.run('UPDATE plugins SET settings = ?2 WHERE id = ?1', id, toKeep(settings)),
  plugin_data: (ctx, { id }) => JSON.parse(ctx.db.one<{ data: string }>('SELECT data FROM plugins WHERE id = ?1', id)?.data ?? 'null'),
  plugin_save_data: (ctx, { id, data }) => ctx.db.run('UPDATE plugins SET data = ?2 WHERE id = ?1', id, toKeep(data)),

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
