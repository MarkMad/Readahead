// The backend's commands (src-tauri/src), for the browser. This is the table the web version grows into: each
// command the desktop app has is added here as it is made to work. A command that is not here fails with a plain
// message, and the screens show it like any other error.
//
// What is here is what the page itself does. The library (books, notes, folders, tags, characters, catalogs) is in a
// worker, in store/, and `invoke` asks it for any command that is not here.

import { fileAt, folderAt, forget } from './files'
import { call } from './store/client'
import { commands as catalogs } from './opds'
import { commands as plugins } from './plugins/commands'
import { connectGoogleDrive, disconnect, syncStatus } from './sync'

declare const __APP_VERSION__: string

type Args = Record<string, unknown>

function download(name: string, file: Blob): string {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  return ''
}
type Command = (args: Args, body?: Uint8Array, headers?: Record<string, string>) => unknown

const empty = () => []
const nothing = () => null

export const commands: Record<string, Command> = {
  ...catalogs,
  ...plugins,

  // A file the person picked or dropped, by the stand-in path it was given (files.ts): its bytes go to the library.
  async import_book({ path }) {
    const file = fileAt(String(path))
    if (!file) throw `Could not read ${path}`
    const result = await call('import_file', { name: file.name }, new Uint8Array(await file.arrayBuffer()))
    forget(String(path))
    return result
  },
  scan_folder({ path }) {
    const folder = folderAt(String(path))
    if (!folder) throw 'That is not a folder'
    return folder
  },

  // Sync: the library's side is in the worker; signing in and out is the page's (sync.ts).
  sync_status: syncStatus,
  sync_connect_gdrive: (args) => connectGoogleDrive(args as { clientId?: string | null; clientSecret?: string | null }),
  sync_cancel_sign_in: () => null,
  sync_disconnect: disconnect,

  // The desktop app's own business: opened files, taskbar, screen, updates, reading aloud with downloaded voices.
  take_opened_files: empty,
  take_asks: empty,
  set_recent_books: nothing,
  keep_screen_on: nothing,
  voice_packs: empty,
  update_current_version: () => __APP_VERSION__,
  update_check: nothing,

  // Saving a file: a download, as a page cannot ask where. '' is what a phone says too: it does not know the place.
  export_text: ({ name, text }) => download(String(name), new Blob([String(text)], { type: 'text/plain;charset=utf-8' })),
  export_sound: ({ name, sound }) => download(String(name), new Blob([Uint8Array.from(atob(String(sound)), (c) => c.charCodeAt(0))])),
  export_book: (_args, body, headers) => {
    const rawName = headers?.['x-book-name'] ?? 'book.epub'
    const name = decodeURIComponent(rawName)
    return download(name, new Blob([(body ?? new Uint8Array()) as BlobPart], { type: 'application/octet-stream' }))
  },

  // A backup: made and taken in by the worker (store/backup.ts).
  export_backup: async ({ name, settings }) => download(String(name), await call<Blob>('make_backup', { whole: String(name).endsWith('.zip'), settings })),
  async import_backup({ path }) {
    const file = fileAt(String(path))
    if (!file) throw `Could not read ${path}`
    forget(String(path))
    return call('take_backup', { file })
  },

  // Opening a link: the browser does it.
  'plugin:opener|open_url': ({ url }) => void window.open(String(url), '_blank', 'noopener,noreferrer'),
}
