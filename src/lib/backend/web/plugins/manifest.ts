// A plugin's `manifest.json`, checked as src-tauri/src/plugins/manifest.rs checks it: both are held to the same examples
// (src-tauri/src/plugins/manifests.json). What is wrong is thrown as words for the plugin's author.

import type { Manifest, Setting } from '../../../plugins/plugins'

const PERMISSIONS = [
  'reader:content', 'reader:selection', 'library:read', 'library:files', 'library:add', 'highlights:read', 'highlights:write',
  'bookmarks:read', 'bookmarks:write', 'characters:read', 'characters:write', 'stats:read', 'fs:folder', 'microphone',
  'discord', 'server:own',
]
const NETWORK = 'network:'

/** The plugin's name in PascalCase. Not a name Windows keeps for devices, as it is a folder's too. */
export const isId = (id: string) => /^[A-Z][A-Za-z0-9]{1,63}$/.test(id) && !/^(con|prn|aux|nul|com.|lpt.)$/i.test(id)

/** A plain name with a dot in it: no address, port or wildcard. The last part of a name is never a number. */
const isDomain = (name: string) =>
  name.length <= 253 && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(name) && !/\.\d+$/.test(name)

export const isPermission = (name: string) => PERMISSIONS.includes(name) || (name.startsWith(NETWORK) && isDomain(name.slice(NETWORK.length)))

/** Whether the permissions let a plugin talk to `host`: only the very name asked for, not its subdomains. */
export const allowsHost = (granted: string[], host: string) =>
  granted.some((p) => p.startsWith(NETWORK) && p.slice(NETWORK.length).toLowerCase() === host.toLowerCase())

/** A plain https address. One with a name before an @ looks like a website that it is not. */
function isLink(url: string): boolean {
  if (url.length > 300 || !url.startsWith('https://') || /[\s\p{Cc}]/u.test(url) || !URL.canParse(url)) return false
  const { hostname, username, password } = new URL(url)
  return !username && !password && !/^[\d.]+$|^\[/.test(hostname)
}

const numbers = (version: string) => (/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version) ? version.split('.').map(Number) : null)

// ---- The shape

type Fields = Record<string, unknown>
const bad = (why: string) => `manifest.json could not be read: ${why}`

function fields(v: unknown, what: string): Fields {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw bad(`${what} must be an object`)
  return v as Fields
}
const TYPES = { string: 'text', number: 'a number', boolean: 'true or false' } as const
/** One value of the right kind; `otherwise` when it is left out, and without that it must be there. */
function one<T extends string | number | boolean>(from: Fields, key: string, kind: 'string' | 'number' | 'boolean', otherwise?: T): T {
  const v = from[key]
  if (v === undefined && otherwise !== undefined) return otherwise
  if (typeof v !== kind) throw bad(v === undefined ? `missing field \`${key}\`` : `${key} must be ${TYPES[kind]}`)
  return v as T
}
function many(from: Fields, key: string, needed = false): unknown[] {
  const v = from[key]
  if (v === undefined && !needed) return []
  if (!Array.isArray(v)) throw bad(v === undefined ? `missing field \`${key}\`` : `${key} must be a list`)
  return v
}

function short(what: string, text: string, most: number) {
  if ([...text].length > most) throw `${what} is longer than ${most} characters`
  if (/\p{Cc}/u.test(text)) throw `${what} has characters that cannot be shown`
}

function setting(v: unknown): Setting {
  const s = fields(v, 'a setting')
  const about = { key: one<string>(s, 'key', 'string'), name: one<string>(s, 'name', 'string'), description: one<string>(s, 'description', 'string', '') }
  const type = one<string>(s, 'type', 'string')
  const { key } = about
  const check = () => {
    if (!/^\w{1,40}$/.test(key)) throw `The setting key ${JSON.stringify(key)} may only have letters, digits and _`
    if (!about.name.trim()) throw `The setting ${key} needs a name`
    short(`The name of the setting ${key}`, about.name, 60)
    short(`The description of the setting ${key}`, about.description, 300)
  }
  switch (type) {
    case 'toggle': {
      const made: Setting = { ...about, type, default: one(s, 'default', 'boolean', false) }
      check()
      return made
    }
    case 'text': {
      const secret = one<boolean>(s, 'secret', 'boolean', false)
      const made: Setting = { ...about, type, default: one(s, 'default', 'string', ''), ...(secret && { secret }) }
      check()
      return made
    }
    case 'number': {
      const n = { default: one<number>(s, 'default', 'number'), min: one<number>(s, 'min', 'number'), max: one<number>(s, 'max', 'number'), step: one<number>(s, 'step', 'number', 1) }
      check()
      if (!(n.min < n.max && n.step > 0 && n.default >= n.min && n.default <= n.max)) throw `The setting ${key} needs min < max, a step above 0 and a default between them`
      return { ...about, type, ...n }
    }
    case 'select': {
      const made = {
        ...about,
        type: 'select' as const,
        default: one<string>(s, 'default', 'string'),
        options: many(s, 'options', true).map((o) => ({ value: one<string>(fields(o, 'an option'), 'value', 'string'), name: one<string>(fields(o, 'an option'), 'name', 'string') })),
      }
      check()
      if (!made.options.some((o) => o.value === made.default)) throw `The default of the setting ${key} is not one of its options`
      for (const o of made.options) short(`An option of the setting ${key}`, o.name, 60)
      return made
    }
    case 'color': {
      const made: Setting = { ...about, type, default: one(s, 'default', 'string') }
      check()
      if (!/^#[0-9a-f]{6}$/i.test(made.default)) throw `The setting ${key} needs a colour like #a4202a`
      return made
    }
    default:
      throw bad(`unknown variant \`${type}\``)
  }
}

/** Read and check a manifest. `app`: the version of Readahead. */
export function readManifest(json: Uint8Array, app: string): Manifest {
  let given: unknown
  try {
    given = JSON.parse(new TextDecoder().decode(json)) // which drops the mark Notepad puts first
  } catch (e) {
    throw bad(e instanceof Error ? e.message : String(e))
  }
  const from = fields(given, 'it')
  const least = from.minAppVersion == null ? undefined : one<string>(from, 'minAppVersion', 'string')
  const authorUrl = from.authorUrl == null ? undefined : one<string>(from, 'authorUrl', 'string')
  const onDemand = one<boolean>(from, 'onDemand', 'boolean', false)
  const m: Manifest = {
    id: one(from, 'id', 'string'),
    name: one(from, 'name', 'string'),
    version: one(from, 'version', 'string'),
    author: one(from, 'author', 'string', ''),
    ...(authorUrl !== undefined && { authorUrl }),
    ...(least !== undefined && { minAppVersion: least }),
    ...(onDemand && { onDemand }),
    permissions: many(from, 'permissions').map((p) => {
      if (typeof p !== 'string') throw bad('a permission must be text')
      return p
    }),
    settings: [],
  }
  const settings = many(from, 'settings')
  if (!isId(m.id)) throw `The id ${JSON.stringify(m.id)} must be in PascalCase, like MyPlugin`
  if (!m.name.trim()) throw 'The plugin needs a name'
  short('The name', m.name, 60)
  short('The author', m.author, 60)
  if (authorUrl !== undefined && !isLink(authorUrl)) throw 'authorUrl must be a link that starts with https://'
  if (!numbers(m.version)) throw `The version ${JSON.stringify(m.version)} must look like 1.0.0`
  if (least !== undefined) {
    const need = numbers(least)
    if (!need) throw `minAppVersion ${JSON.stringify(least)} must look like 1.0.0`
    const have = numbers(app)
    const differs = need.findIndex((n, i) => n !== have?.[i])
    if (have && differs >= 0 && have[differs]! < need[differs]!) throw `This plugin needs Readahead ${least} or newer`
  }
  if (m.permissions.length > 30 || settings.length > 40) throw 'The plugin asks for too many permissions or settings'
  const unknown = m.permissions.find((p) => !isPermission(p))
  if (unknown !== undefined) throw `This version of Readahead does not know the permission ${JSON.stringify(unknown)}`
  for (const s of settings.map(setting)) {
    if (m.settings.some((other) => other.key === s.key)) throw `Two settings are called ${s.key}`
    m.settings.push(s)
  }
  return m
}
