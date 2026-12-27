// The online catalogs the reader added, and how to sign in to them (src-tauri/src/opds.rs, the list of them). The
// catalogs sync; a name and password stay in this browser.

import type { SignedIn } from '../catalogSignIn'
import type { Handler } from './context'
import type { Db } from './db'
import { metaGet, metaSet } from './sync/engine'

const USER = 'catalog.user.'
const PASSWORD = 'secret.catalog-password.'

function save(db: Db, url: string, name: string, removed: boolean) {
  // The change time is always later than the one it replaces, so that it wins when synced.
  db.run(
    `INSERT INTO catalogs (url, name, removed, updated_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(url) DO UPDATE SET name = excluded.name, removed = excluded.removed,
         updated_at = MAX(excluded.updated_at, updated_at + 1)`,
    url, name, Number(removed), Date.now(),
  )
}

/** Kept here, or written in the address (`https://name:password@…`). */
function signIn(db: Db, catalog: string): SignedIn | null {
  const user = metaGet(db, USER + catalog)
  if (user !== null) return { user, password: metaGet(db, PASSWORD + catalog) ?? '' }
  const url = new URL(catalog)
  const read = (s: string) => {
    try {
      return decodeURIComponent(s)
    } catch {
      return s
    }
  }
  return url.username ? { user: read(url.username), password: read(url.password) } : null
}

function forget(db: Db, catalog: string) {
  metaSet(db, USER + catalog, null)
  metaSet(db, PASSWORD + catalog, null)
}

const commands: Record<string, Handler> = {
  list_catalogs({ db }) {
    const catalogs = db.all<{ url: string; name: string }>('SELECT url, name FROM catalogs WHERE removed = 0 ORDER BY lower(name), url')
    // One removed on another device takes its password along here too.
    const known = db.all<{ key: string }>('SELECT key FROM meta WHERE substr(key, 1, length(?1)) = ?1', USER).map((r) => r.key.slice(USER.length))
    for (const url of known) if (!catalogs.some((c) => c.url === url)) forget(db, url)
    return catalogs.map((c) => ({ ...c, user: signIn(db, c.url)?.user ?? null }))
  },

  add_catalog: ({ db }, { url, name }: { url: string; name: string }) => save(db, url, name, false),

  remove_catalog({ db }, { url }: { url: string }) {
    save(db, url, '', true)
    forget(db, url)
  },

  /** Without a `password` it stays the one of `from`, the address the catalog had before. An empty `user` forgets it. */
  set_catalog_sign_in({ db }, { url, user, password, from }: { url: string; user: string; password: string | null; from: string | null }) {
    if (!user) return forget(db, url)
    metaSet(db, PASSWORD + url, password ?? signIn(db, from ?? url)?.password ?? '')
    metaSet(db, USER + url, user)
  },

  catalog_sign_in: ({ db }, { url }: { url: string }) => signIn(db, url),
}

export default commands
