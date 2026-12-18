// Files dragged onto the page. The desktop app is told by its webview, with paths; here the page's own drag events
// are turned into the same thing, with stand-in paths (see files.ts).

import { pathFor } from './files'

type DragDrop =
  | { type: 'enter' | 'over'; paths: string[]; position: { x: number; y: number } }
  | { type: 'drop'; paths: string[]; position: { x: number; y: number } }
  | { type: 'leave' }

const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')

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
    handler({ payload: { type: 'drop', paths: [...e.dataTransfer!.files].map(pathFor), position: at(e) } })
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
