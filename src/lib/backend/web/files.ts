import type { Found, FoundFolder } from '../../library/importFolder'
import { SUPPORTED } from './store/format'

// A page has no file paths, only `File` objects, but the app is written around paths (`import_book` takes one). So a
// file the person picks or drops gets a stand-in path, "web-file://3/Dune.epub", and the web commands turn it back
// into the file.

const files = new Map<string, File>()
let counter = 0

/** The stand-in path for a file. */
export function pathFor(file: File): string {
  const path = `web-file://${++counter}/${encodeURIComponent(file.name)}`
  files.set(path, file)
  return path
}

export const fileAt = (path: string): File | undefined => files.get(path)

/** Once the file has been dealt with. */
export const forget = (path: string) => void files.delete(path)

// A folder gets a stand-in path too, "web-folder://2/Books", which `scan_folder` turns into the books found in it.
const folders = new Map<string, FoundFolder>()

const extension = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase()

/** The stand-in path for a folder with these files, each with the folders it is in (without the picked one). */
export function folderPathFor(name: string, inside: { file: File; dirs: string[] }[]): string {
  const path = `web-folder://${++counter}/${encodeURIComponent(name)}`
  const books: Found[] = inside
    .filter(({ file, dirs }) => SUPPORTED.includes(extension(file.name)) && ![file.name, ...dirs].some((n) => n.startsWith('.')))
    .map(({ file, dirs }) => ({ path: pathFor(file), name: file.name, dirs, size: file.size }))
    // A browser gives them in no order; as on a computer, those further in come last.
    .sort((a, b) => a.dirs.length - b.dirs.length || [...a.dirs, a.name].join('/').localeCompare([...b.dirs, b.name].join('/'), undefined, { numeric: true }))
  folders.set(path, { root: path, name, files: books, more: false })
  return path
}

export const folderAt = (path: string): FoundFolder | undefined => folders.get(path)
