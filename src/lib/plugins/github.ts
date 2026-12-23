// Plugins from GitHub: the list of the ones in the store's repository, and one to install by its link. GitHub lets web
// pages read both its API and its files, so this is the same on every device. What is downloaded is handed over as a
// .zip, and held to the same rules as one the reader picks (src-tauri/src/plugins/package.rs).

import { zipSync } from 'fflate'

/** Whose plugins run without developer mode: https://github.com/TimurCravtov/ReadaheadPluginStore */
export const STORE = 'TimurCravtov/ReadaheadPluginStore'

const MAX_FILES = 200
const MAX_SIZE = 10 * 1024 * 1024

/** A folder in a repository: '' is all of it. */
export interface Place {
  repo: string
  /** A branch, tag or commit. */
  ref: string
  folder: string
}

/** A plugin in the store, before it is downloaded. */
export interface Listed extends Place {
  id: string
  name: string
  version: string
  author: string
  authorUrl?: string
  readme: string
  banner: string | null
}

interface Entry {
  path: string
  type: string
  mode: string
  size?: number
}

/** Where a link leads: `owner/repo`, the address of a repository, or that of a folder in it. */
export function placeOf(link: string): Place | null {
  const path = link.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '')
  const [owner = '', name = '', kind, ref, ...folder] = path.split('/')
  const repo = `${owner}/${name.replace(/\.git$/, '')}`
  if (!/^[\w-]+\/[\w.-]+$/.test(repo) || /\/\.+$/.test(repo) || (kind && (kind !== 'tree' || !ref))) return null
  try {
    return {
      // However it is written, the store is the store.
      repo: repo.toLowerCase() === STORE.toLowerCase() ? STORE : repo,
      ref: decodeURIComponent(ref ?? 'HEAD'),
      folder: decodeURIComponent(folder.join('/')),
    }
  } catch {
    return null
  }
}

const encoded = (path: string) => path.split('/').map(encodeURIComponent).join('/')
const fileUrl = (repo: string, commit: string, path: string) => `https://raw.githubusercontent.com/${repo}/${commit}/${encoded(path)}`

async function get(url: string): Promise<Response> {
  let r: Response
  try {
    r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30_000) })
  } catch {
    throw 'GitHub could not be reached'
  }
  if (r.status === 403 || r.status === 429) throw 'GitHub answers only so many requests an hour, and there were too many'
  if (r.status === 404 || r.status === 422) throw 'There is nothing at that address on GitHub, or it is private'
  if (!r.ok) throw `GitHub answered with an error (${r.status})`
  return r
}

/** Every file of a repository, as of one commit: what is shown is then what is downloaded. */
async function filesOf({ repo, ref }: Place): Promise<{ commit: string; files: Entry[] }> {
  const { sha: commit } = await (await get(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref)}`)).json()
  const { tree, truncated } = await (await get(`https://api.github.com/repos/${repo}/git/trees/${commit}?recursive=1`)).json()
  if (truncated) throw 'That repository is too large'
  // 120000 is a link to another file.
  return { commit, files: (tree as Entry[]).filter((f) => f.type === 'blob' && f.mode !== '120000') }
}

/** The plugins in the store, each in a folder of its own under plugins/. One that is broken is left out. */
export async function listStore(): Promise<Listed[]> {
  const { commit, files } = await filesOf({ repo: STORE, ref: 'HEAD', folder: '' })
  const paths = new Set(files.map((f) => f.path))
  const folders = [...paths].flatMap((p) => /^(plugins\/[^/]+)\/manifest\.json$/.exec(p)?.[1] ?? [])
  const read = async (path: string) => (paths.has(path) ? (await get(fileUrl(STORE, commit, path))).text() : '')
  const found = await Promise.all(
    folders.map(async (folder): Promise<Listed | null> => {
      const [json, readme] = await Promise.all([read(`${folder}/manifest.json`), read(`${folder}/README.md`)])
      try {
        const { id, name, version, author = '', authorUrl } = JSON.parse(json)
        if (![id, name, version, author].every((x) => typeof x === 'string')) return null
        const banner = paths.has(`${folder}/banner.png`) ? fileUrl(STORE, commit, `${folder}/banner.png`) : null
        return { repo: STORE, ref: commit, folder, id, name, version, author, ...(/^https:\/\//.test(authorUrl) && { authorUrl }), readme, banner }
      } catch {
        return null
      }
    }),
  )
  return found.filter((p) => p !== null).sort((a, b) => a.name.localeCompare(b.name))
}

const isIgnored = (path: string) => path.split('/').some((p) => p.startsWith('.') || p === 'node_modules')

/** Download a plugin: its folder as a .zip, in base64. */
export async function download(place: Place): Promise<string> {
  const { commit, files } = await filesOf(place)
  const top = place.folder && `${place.folder}/`
  const own = files.filter((f) => f.path.startsWith(top)).map((f) => ({ ...f, name: f.path.slice(top.length) })).filter((f) => !isIgnored(f.name))
  if (!own.some((f) => f.name === 'manifest.json')) {
    const several = own.some((f) => f.name.endsWith('/manifest.json'))
    throw several ? 'There are plugins in folders of it: use the link to the folder of one' : 'There is no manifest.json there, so it is not a plugin'
  }
  if (own.length > MAX_FILES || own.reduce((sum, f) => sum + (f.size ?? 0), 0) > MAX_SIZE)
    throw `It is too large: a plugin may have ${MAX_FILES} files and ${MAX_SIZE / 1024 / 1024} MB`
  const all: Record<string, Uint8Array> = {}
  const waiting = [...own]
  // A few at a time.
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let f = waiting.pop(); f; f = waiting.pop()) all[f.name] = new Uint8Array(await (await get(fileUrl(place.repo, commit, f.path))).arrayBuffer())
    }),
  )
  return toBase64(zipSync(all, { level: 0 }))
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
