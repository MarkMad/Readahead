// The system dialogs, as the browser has them.

import { folderPathFor, pathFor } from './files'

interface OpenOptions {
  multiple?: boolean
  directory?: boolean
  title?: string
  filters?: { name: string; extensions: string[] }[]
}

/** Pick files. Resolves with their stand-in paths (see files.ts), or null when the person gives up. */
export function open(options: OpenOptions = {}): Promise<string | string[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = !!options.multiple
    input.webkitdirectory = !!options.directory
    const extensions = options.filters?.flatMap((f) => f.extensions)
    if (extensions?.length) input.accept = extensions.map((e) => `.${e}`).join(',')
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])]
      if (options.directory && files.length) {
        // Each says where it is from the picked folder down: "Books/Asimov/Foundation.epub".
        const places = files.map((file) => ({ file, at: file.webkitRelativePath.split('/').slice(0, -1) }))
        return resolve(folderPathFor(places[0]!.at[0] ?? '', places.map(({ file, at }) => ({ file, dirs: at.slice(1) }))))
      }
      const paths = files.map(pathFor)
      resolve(!paths.length ? null : options.multiple ? paths : paths[0]!)
    })
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })
}

/** A yes/no question. The browser's own box cannot rename its buttons or take a title. */
export const ask = async (message: string, _options?: unknown): Promise<boolean> => window.confirm(message)

export const message = async (text: string, _options?: unknown): Promise<void> => window.alert(text)

/** Where to save a file. A page cannot choose a place, so this gives up; saving goes through a download instead. */
export const save = async (_options?: unknown): Promise<string | null> => null
