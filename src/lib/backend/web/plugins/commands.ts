// What the page itself does about plugins; the rest is the library's worker's (store/plugins.ts).

import type { Source } from '../../../plugins/plugins'
import { emit } from '../event'
import { fileAt, forget } from '../files'
import { call } from '../store/client'

type Args = Record<string, unknown>

const MAX_ANSWER = 10 * 1024 * 1024
const MAX_CACHE_FILE = 64 * 1024 * 1024

async function zipOf(source: Source): Promise<Uint8Array> {
  if (source.kind === 'github') return Uint8Array.from(atob(source.zip), (c) => c.charCodeAt(0))
  const file = source.kind === 'zip' ? fileAt(source.path) : undefined
  if (!file) throw 'The web version adds plugins from a .zip file'
  if (file.size > 20 * 1024 * 1024) throw 'It is too large'
  return new Uint8Array(await file.arrayBuffer())
}

/** Something about a plugin changed: `files`, so that it has to start again. */
const told = (command: string, files = false) => async (args: Args) => {
  const answer = await call(command, args)
  await emit('plugins-changed', { id: args.id, files })
  return answer
}

/**
 * A plugin talking to a website the reader allowed it. The page asks, so the website has to let web pages read it
 * (CORS). Nothing of the reader's goes along, and a redirect is not followed: it could lead to a site that was not
 * allowed, and the browser does not say where to.
 */
async function ask({ id, ask }: Args) {
  const { url: given, method = 'GET', headers, body } = ask as { url: string; method?: string; headers?: Record<string, string>; body?: string }
  let url: URL
  try {
    url = new URL(given)
  } catch {
    throw `${JSON.stringify(given)} is not a web address`
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) throw `${url}: only plain https:// addresses can be used`
  if (!(await call<boolean>('plugin_may_ask', { id, host: url.hostname }))) throw `${url.hostname} is not allowed: the plugin needs the permission network:${url.hostname}`
  let r: Response
  try {
    r = await fetch(url, { method, headers, body, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30_000) })
  } catch (e) {
    throw `${url.hostname} did not answer, or does not let web pages read it (${e instanceof Error ? e.message : e})`
  }
  const parts: string[] = []
  let size = 0
  const reader = r.body?.getReader()
  for (let next = await reader?.read(); next && !next.done; next = await reader!.read()) {
    if ((size += next.value.length) > MAX_ANSWER) {
      await reader!.cancel()
      throw 'The answer is too large'
    }
    for (let i = 0; i < next.value.length; i += 0x8000) parts.push(String.fromCharCode(...next.value.subarray(i, i + 0x8000)))
  }
  return { url: r.url, status: r.status, headers: Object.fromEntries(r.headers), body: btoa(parts.join('')) }
}

async function cacheFetch({ id, key, url: given, sha256 }: Args) {
  let url: URL
  try {
    url = new URL(String(given))
  } catch {
    throw `${JSON.stringify(given)} is not a web address`
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) throw `${url}: only plain https:// addresses can be used`
  if (!(await call<boolean>('plugin_may_ask', { id, host: url.hostname }))) throw `${url.hostname} is not allowed: the plugin needs the permission network:${url.hostname}`
  const expected = sha256 ? String(sha256).trim().toLowerCase() : null
  if (expected && !/^[0-9a-f]{64}$/.test(expected)) throw 'sha256 must be 64 hex characters'
  let r: Response
  try {
    r = await fetch(url, { method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(300_000) })
  } catch (e) {
    throw `${url.hostname} did not answer, or does not let web pages read it (${e instanceof Error ? e.message : e})`
  }
  if (!r.ok) throw `The server answered with ${r.status}`
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = r.body?.getReader()
  for (let next = await reader?.read(); next && !next.done; next = await reader!.read()) {
    if ((size += next.value.length) > MAX_CACHE_FILE) {
      await reader!.cancel()
      throw `The download is over ${MAX_CACHE_FILE / 1024 / 1024} MB`
    }
    chunks.push(next.value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    bytes.set(c, at)
    at += c.length
  }
  if (expected) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const actual = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
    if (actual !== expected) throw 'The downloaded file did not match its expected checksum'
  }
  await call('plugin_cache_set', {}, bytes, { 'x-plugin-id': String(id), 'x-cache-key': String(key) })
  return { key: String(key), size }
}

const noFolder = () => {
  throw 'The web version cannot use a folder'
}
// From a page served over https a browser reaches no http:// address, and others only where the server allows it (CORS).
const noServer = () => {
  throw 'The web version cannot use a server of your own'
}

export const commands: Record<string, (args: Args) => unknown> = {
  plugin_inspect: async ({ source }) => call('plugin_inspect', {}, await zipOf(source as Source)),
  async plugin_install({ source, permissions }) {
    const from = source as Source
    const id = await call<string>('plugin_install', { permissions, origin: from.kind === 'github' ? from.repo : null }, await zipOf(from))
    if (from.kind !== 'github') forget(from.path)
    await emit('plugins-changed', { id, files: true })
    return id
  },
  plugin_agree: told('plugin_agree'),
  plugin_remove: told('plugin_remove'),
  plugin_set_enabled: told('plugin_set_enabled'),
  plugin_save_settings: told('plugin_save_settings'),
  plugin_fetch: ask,
  plugin_cache_fetch: cacheFetch,
  plugin_choose_folder: noFolder,
  plugin_set_server: noServer,
  plugin_folder_list: noFolder,
  plugin_folder_read: noFolder,
  plugin_folder_write: noFolder,
}
