// The sync commands (src-tauri/src/sync/mod.rs). Signing in to Google is the page's own business (it leaves the page and
// comes back, see ../../sync.ts); what is here is what happens in the worker once it has.

import type { Handler } from '../context'
import { Drive } from './drive'
import { metaGet, metaSet, run } from './engine'

let running = false

const KEYS = ['sync.provider', 'sync.folder', 'sync.gdrive.client_id', 'sync.last', 'sync.paused']

const commands: Record<string, Handler> = {
  sync_status(c) {
    // The browser syncs with Google Drive only: it can't reach a folder, and WebDAV servers don't let web pages in.
    const drive = {
      id: 'gdrive',
      kind: 'gdrive',
      clientId: null,
      lastSync: Number(metaGet(c.db, 'sync.last')) || null,
      paused: metaGet(c.db, 'sync.paused') !== null,
      error: null,
    }
    return {
      places: metaGet(c.db, 'sync.provider') === 'gdrive' ? [drive] : [],
      // The server holds the Google client, so signing in needs no setup.
      gdriveBuiltin: true,
      excluded: c.db.one<{ n: number }>('SELECT COUNT(*) AS n FROM excluded')?.n ?? 0,
      syncNew: metaGet(c.db, 'sync.new') !== '0',
    }
  },

  /** Sync books added from now on, or leave them on this device until asked. */
  sync_set_new(c, { on }: { on: boolean }) {
    metaSet(c.db, 'sync.new', on ? null : '0')
  },

  /** Turn syncing off for now, or on again. Unlike disconnecting, the sign-in is kept. */
  sync_set_paused(c, { paused }: { paused: boolean }) {
    metaSet(c.db, 'sync.paused', paused ? '1' : null)
  },

  /** The sign-in is done (the server has it): keep Drive as the sync target. */
  sync_use_gdrive(c) {
    c.db.tx(() => {
      metaSet(c.db, 'sync.provider', 'gdrive')
      metaSet(c.db, 'sync.last', null)
    })
  },

  /** Let syncing download the books that were deleted from this device only. */
  sync_restore_excluded(c) {
    c.db.run('DELETE FROM excluded')
  },

  /** Stop syncing. The data already on this device and in the cloud is left alone. */
  sync_disconnect(c) {
    c.db.tx(() => KEYS.forEach((key) => metaSet(c.db, key, null)))
  },

  async sync_now(c) {
    if (running) throw 'A sync is already running'
    running = true
    try {
      if (metaGet(c.db, 'sync.paused') !== null) throw 'Sync is turned off'
      if (metaGet(c.db, 'sync.provider') !== 'gdrive') throw 'Sync is not set up'
      return await run(c, new Drive())
    } finally {
      running = false
    }
  },
}

export default commands
