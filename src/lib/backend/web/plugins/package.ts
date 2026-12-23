// A plugin's .zip, held to the rules of src-tauri/src/plugins/package.rs.

import { unzipSync } from 'fflate'
import type { Manifest } from '../../../plugins/plugins'
import { readManifest } from './manifest'

const MAX_FILES = 200
const MAX_SIZE = 10 * 1024 * 1024
const TOO_LARGE = `It is too large: a plugin may have ${MAX_FILES} files and ${MAX_SIZE / 1024 / 1024} MB`

export type Files = Map<string, Uint8Array>

const isSafe = (path: string) => {
  const parts = path.split('/')
  return parts.length <= 6 && parts.every((p) => p.length <= 100 && /^[\w@-][\w.@-]*$/.test(p) && !p.endsWith('.'))
}
/** What a package may carry along without it mattering: a repository's own files, a system's leftovers. */
const isIgnored = (path: string) => path.split('/').some((p) => p.startsWith('.') || ['__MACOSX', 'node_modules', 'Thumbs.db', 'desktop.ini'].includes(p))

export function readPackage(zip: Uint8Array, app: string): { manifest: Manifest; files: Files } {
  let count = 0
  let size = 0
  let all: Record<string, Uint8Array>
  try {
    all = unzipSync(zip, {
      filter({ name, originalSize }) {
        if (name.endsWith('/') || isIgnored(name.replaceAll('\\', '/'))) return false
        size += originalSize
        if (++count > MAX_FILES || size > MAX_SIZE) throw TOO_LARGE
        return true
      },
    })
  } catch (e) {
    throw e === TOO_LARGE ? e : 'That is not a .zip file'
  }
  let files: Files = new Map()
  size = 0
  for (const [name, content] of Object.entries(all)) {
    const path = name.replaceAll('\\', '/')
    if (!isSafe(path)) throw `It has a file with an unusable name: ${path}`
    // The size a zip gives for a file is only what it says.
    if ((size += content.length) > MAX_SIZE) throw TOO_LARGE
    files.set(path, content)
  }
  // Zipping a folder, as GitHub and most people do, puts everything one folder down.
  const top = [...files.keys()][0]?.split('/')[0] + '/'
  if (!files.has('manifest.json') && files.has(`${top}manifest.json`) && [...files.keys()].every((p) => p.startsWith(top)))
    files = new Map([...files].map(([path, content]) => [path.slice(top.length), content]))
  const manifest = files.get('manifest.json')
  if (!manifest) throw 'There is no manifest.json in it'
  const read = readManifest(manifest, app)
  if (!files.has('main.js')) throw 'There is no main.js in it'
  return { manifest: read, files }
}
