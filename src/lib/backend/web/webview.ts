// Files dragged onto the page. The desktop app is told by its webview, with paths; here the page's own drag events
// are turned into the same thing, with stand-in paths (see files.ts).

import { folderPathFor, pathFor } from './files'

type DragDrop =
  | { type: 'enter' | 'over'; paths: string[]; position: { x: number; y: number } }
  | { type: 'drop'; paths: string[]; position: { x: number; y: number } }
  | { type: 'leave' }

const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')

const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject))

/** The files in a dropped folder and in the folders inside it. */
async function inside(folder: FileSystemDirectoryEntry, dirs: string[] = []): Promise<{ file: File; dirs: string[] }[]> {
  const reader = folder.createReader()
  const found: { file: File; dirs: string[] }[] = []
  // It gives some at a time, and none when there are no more.
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (!some.length) return found
    for (const entry of some) {
      if (entry.name.startsWith('.')) continue
      if (entry.isDirectory) found.push(...(await inside(entry as FileSystemDirectoryEntry, [...dirs, entry.name])))
      else found.push({ file: await fileOf(entry as FileSystemFileEntry), dirs })
    }
  }
}

async function onDragDropEvent(handler: (event: { payload: DragDrop }) => void): Promise<() => void> {
  let depth = 0
  const at = (e: DragEvent) => ({ x: e.clientX, y: e.clientY })
  const enter = (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    if (depth++ === 0) handler({ payload: { type: 'enter', paths: [], position: at(e) } })
  }
  const over = (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault() // without it the page refuses the drop and the browser opens the file instead
    handler({ payload: { type: 'over', paths: [], position: at(e) } })
  }
  const leave = (e: DragEvent) => {
    if (!hasFiles(e) || --depth > 0) return
    depth = 0
    handler({ payload: { type: 'leave' } })
  }
  const drop = (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    depth = 0
    const position = at(e)
    // Asked for right away: after the event the browser no longer has them.
    const entries = [...e.dataTransfer!.items].map((i) => i.webkitGetAsEntry?.()).filter((x) => !!x)
    if (!entries.some((x) => x.isDirectory)) return handler({ payload: { type: 'drop', paths: [...e.dataTransfer!.files].map(pathFor), position } })
    Promise.all(entries.map(async (x) => (x.isDirectory ? folderPathFor(x.name, await inside(x as FileSystemDirectoryEntry)) : pathFor(await fileOf(x as FileSystemFileEntry)))))
      .then((paths) => handler({ payload: { type: 'drop', paths, position } }))
      .catch((error) => (console.error(error), handler({ payload: { type: 'leave' } })))
  }
  addEventListener('dragenter', enter)
  addEventListener('dragover', over)
  addEventListener('dragleave', leave)
  addEventListener('drop', drop)
  return () => {
    removeEventListener('dragenter', enter)
    removeEventListener('dragover', over)
    removeEventListener('dragleave', leave)
    removeEventListener('drop', drop)
  }
}

export const getCurrentWebview = () => ({ onDragDropEvent })
