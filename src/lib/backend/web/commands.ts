// The backend's commands (src-tauri/src), for the browser. This is the table the web version grows into: each
// command the desktop app has is added here as it is made to work. A command that is not here fails with a plain
// message, and the screens show it like any other error.
//
// For now they answer like an empty library, so the app opens and can be looked around.

declare const __APP_VERSION__: string

type Args = Record<string, unknown>
type Command = (args: Args) => unknown

const empty = () => []
const nothing = () => null

export const commands: Record<string, Command> = {
  // The library.
  list_books: empty,
  list_folders: empty,
  list_catalogs: empty,
  list_all_highlights: empty,
  list_highlights: empty,
  list_bookmarks: empty,
  list_characters: empty,

  // Sync: not set up.
  sync_status: () => ({ provider: null, folder: null, gdriveClientId: null, gdriveBuiltin: true, excluded: 0, lastSync: null, paused: false }),

  // The desktop app's own business: opened files, taskbar, screen, updates, reading aloud with downloaded voices.
  take_opened_files: empty,
  take_asks: empty,
  set_recent_books: nothing,
  keep_screen_on: nothing,
  voice_packs: empty,
  update_current_version: () => __APP_VERSION__,
  update_check: nothing,

  // Opening a link: the browser does it.
  'plugin:opener|open_url': ({ url }) => void window.open(String(url), '_blank', 'noopener,noreferrer'),
}
