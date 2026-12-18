// The characters of a book, as the reader describes them (src-tauri/src/characters.rs), and the online catalogs the
// reader added (src-tauri/src/opds.rs, the list of them).

import type { Handler } from './context'

const now = () => Date.now()

interface Character {
  id: string
  name: string
  aliases?: string
  about?: string
  quotes?: string
  cfi?: string | null
  progress?: number | null
  createdAt?: number
  updatedAt?: number
}

interface CharacterRow {
  id: string
  name: string
  aliases: string
  about: string
  quotes: string
  cfi: string | null
  progress: number | null
  created_at: number
  updated_at: number
}

const commands: Record<string, Handler> = {
  list_characters(c, { bookId }: { bookId: string }) {
    return c.db
      .all<CharacterRow>('SELECT id, name, aliases, about, quotes, cfi, progress, created_at, updated_at FROM characters WHERE book_id = ?1 ORDER BY created_at', bookId)
      .map((r) => ({ id: r.id, name: r.name, aliases: r.aliases, about: r.about, quotes: r.quotes, cfi: r.cfi, progress: r.progress, createdAt: r.created_at, updatedAt: r.updated_at }))
  },

  /** Add a character, or change the one with the same id. Where they were first added stays. */
  save_character(c, { bookId, character: ch }: { bookId: string; character: Character }) {
    const name = ch.name.trim()
    if (!name) throw new Error('A character needs a name')
    const at = now()
    c.db.tx(() => {
      c.db.run(
        `INSERT INTO characters (book_id, id, name, aliases, about, quotes, cfi, progress, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(book_id, id) DO UPDATE SET
             name = excluded.name, aliases = excluded.aliases, about = excluded.about, quotes = excluded.quotes,
             updated_at = excluded.updated_at`,
        bookId,
        ch.id,
        name,
        (ch.aliases ?? '').trim(),
        (ch.about ?? '').trim(),
        ch.quotes ?? '',
        ch.cfi ?? null,
        ch.progress == null ? null : Math.min(1, Math.max(0, ch.progress)),
        ch.createdAt && ch.createdAt > 0 ? ch.createdAt : at,
        at,
      )
      c.db.run("DELETE FROM tombstones WHERE book_id = ?1 AND kind = 'character' AND cfi = ?2", bookId, ch.id)
    })
  },

  delete_character(c, { bookId, id }: { bookId: string; id: string }) {
    c.db.tx(() => {
      c.db.run('DELETE FROM characters WHERE book_id = ?1 AND id = ?2', bookId, id)
      // A tombstone's address column holds the character's id.
      c.db.run("INSERT OR REPLACE INTO tombstones (book_id, kind, cfi, deleted_at) VALUES (?1, 'character', ?2, ?3)", bookId, id, now())
    })
  },

  list_catalogs: (c) => c.db.all('SELECT url, name FROM catalogs WHERE removed = 0 ORDER BY lower(name), url'),

  // The change time is always later than the one it replaces, so that it wins when synced.
  add_catalog: (c, { url, name }: { url: string; name: string }) => saveCatalog(c.db, url, name, false),
  remove_catalog: (c, { url }: { url: string }) => saveCatalog(c.db, url, '', true),
}

function saveCatalog(db: { run(sql: string, ...p: (string | number)[]): void }, url: string, name: string, removed: boolean) {
  db.run(
    `INSERT INTO catalogs (url, name, removed, updated_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(url) DO UPDATE SET name = excluded.name, removed = excluded.removed,
         updated_at = MAX(excluded.updated_at, updated_at + 1)`,
    url, name, Number(removed), now(),
  )
}

export default commands
