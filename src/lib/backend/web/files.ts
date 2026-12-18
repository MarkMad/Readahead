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
