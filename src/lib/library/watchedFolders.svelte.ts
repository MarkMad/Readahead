// The folders the reader wants to check for new books now and then, kept on this device: where they are is different on
// every one.
import { dropAccess, keepAccess } from './folderSource'
import type { Options } from './importFolder'

export interface Watched {
  root: string
  name: string
  /** The library folder its books go in. */
  into: string | null
  options: Options
  /** The files imported from it (importFolder.ts, markOf): one removed from the library since does not come back. */
  seen: string[]
}

const KEY = 'rh.importFolders'

function saved(): Watched[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export const watched = $state({ list: saved() })

export function saveWatched() {
  try {
    localStorage.setItem(KEY, JSON.stringify(watched.list))
  } catch (e) {
    console.error('Could not remember the folder', e)
  }
}

/** Remember a folder, or how its books are imported now. Its place in the list is where it was. */
export function watch(folder: Omit<Watched, 'seen'>): Watched {
  const at = watched.list.findIndex((w) => w.root === folder.root)
  const entry = { ...folder, seen: at < 0 ? [] : watched.list[at]!.seen }
  if (at < 0) watched.list.push(entry)
  else watched.list[at] = entry
  keepAccess(folder.root)
  saveWatched()
  return watched.list.find((w) => w.root === folder.root)!
}

export function unwatch(root: string) {
  if (!watched.list.some((w) => w.root === root)) return
  watched.list = watched.list.filter((w) => w.root !== root)
  dropAccess(root)
  saveWatched()
}
