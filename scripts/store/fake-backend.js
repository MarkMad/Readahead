// A stand-in for the Rust side, so the app runs in a plain browser for store screenshots (capture.mjs).
// It is put in the page before the app loads, after `window.__DEMO__` (the demo library: books, characters).
// What the app saves (highlights, bookmarks, characters) is kept in localStorage under `demo.db`, so it is
// still there when a scene reloads the page.
;(() => {
  const demo = window.__DEMO__
  const KEY = 'demo.db'
  const db = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {
    books: demo.books,
    highlights: {},
    bookmarks: {},
    characters: demo.characters ?? {},
    folders: [],
  }
  const keep = () => localStorage.setItem(KEY, JSON.stringify(db))
  const listOf = (table, bookId) => (db[table][bookId] ??= [])
  const upsert = (list, item, key) => {
    const i = list.findIndex((x) => x[key] === item[key])
    if (i < 0) list.push(item)
    else list[i] = { ...list[i], ...item }
    keep()
  }
  const drop = (list, key, value) => {
    const i = list.findIndex((x) => x[key] === value)
    if (i >= 0) list.splice(i, 1)
    keep()
  }
  const strip = ({ bookId: _, ...rest }) => rest

  const commands = {
    list_books: () => db.books,
    read_library_book: async ({ id }) => {
      const book = db.books.find((b) => b.id === id)
      return (await fetch(book.file)).arrayBuffer()
    },
    list_folders: () => db.folders,
    list_highlights: ({ bookId }) => listOf('highlights', bookId),
    list_all_highlights: () =>
      Object.entries(db.highlights).flatMap(([bookId, list]) => list.map((h) => ({ ...h, bookId }))),
    save_highlight: (h) => upsert(listOf('highlights', h.bookId), strip(h), 'cfi'),
    delete_highlight: ({ bookId, cfi }) => drop(listOf('highlights', bookId), 'cfi', cfi),
    set_highlight_progress: ({ bookId, cfi, progress }) => upsert(listOf('highlights', bookId), { cfi, progress }, 'cfi'),
    list_bookmarks: ({ bookId }) => listOf('bookmarks', bookId),
    save_bookmark: (b) => upsert(listOf('bookmarks', b.bookId), strip(b), 'cfi'),
    delete_bookmark: ({ bookId, cfi }) => drop(listOf('bookmarks', bookId), 'cfi', cfi),
    list_characters: ({ bookId }) => listOf('characters', bookId),
    save_character: ({ bookId, character }) => upsert(listOf('characters', bookId), character, 'id'),
    delete_character: ({ bookId, id }) => drop(listOf('characters', bookId), 'id', id),
    // Reading positions are not kept: every scene opens the book where it says.
    save_progress: () => null,
    set_recent_books: () => null,
    sync_status: () => ({
      places: demo.places ?? [{ id: 'gdrive', kind: 'gdrive', clientId: null, lastSync: Date.now() - 2 * 60_000, paused: false, error: null }],
      gdriveBuiltin: true,
      excluded: 0,
    }),
    sync_now: () => ({ booksUpdated: 0, booksDownloaded: 0, booksUploaded: 0, booksRemoved: 0, uploaded: false, at: Date.now() }),
    list_sessions: () => demo.sessions ?? [],
    stats_syncs: () => true,
    list_catalogs: () => [],
    plugins_list: () => [],
    plugins_elsewhere: () => [],
    update_current_version: () => demo.version,
    update_check: () => null,
    take_opened_files: () => [],
    take_asks: () => [],
    keep_screen_on: () => null,
  }

  let nextId = 1
  const callbacks = new Map()
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    convertFileSrc: (path) => path,
    transformCallback(callback, once = false) {
      const id = nextId++
      callbacks.set(id, (data) => {
        if (once) callbacks.delete(id)
        return callback?.(data)
      })
      return id
    },
    unregisterCallback: (id) => callbacks.delete(id),
    runCallback: (id, data) => callbacks.get(id)?.(data),
    callbacks,
    async invoke(cmd, args = {}) {
      const run = commands[cmd]
      if (run) return run(args)
      if (cmd === 'plugin:event|listen') return args.handler
      if (!cmd.startsWith('plugin:')) console.debug('[demo] no stand-in for', cmd, args)
      return null
    },
  }
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
})()
