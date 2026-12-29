// Reading statistics, a row for each sitting (src-tauri/src/stats.rs).

import type { Handler } from './context'
import type { Db } from './db'
import type { Session } from '../../../stats/session'

const CLEARED_AT = 'stats.cleared_at'
const SYNC = 'stats.sync'

const get = (db: Db, key: string) => db.one<{ value: string }>('SELECT value FROM meta WHERE key = ?1', key)?.value ?? null
const set = (db: Db, key: string, value: string | null) =>
  value === null ? db.run('DELETE FROM meta WHERE key = ?1', key) : db.run('INSERT OR REPLACE INTO meta (key, value) VALUES (?1, ?2)', key, value)

/** Everything up to this time was cleared, here or on another device. */
export const clearedAt = (db: Db) => Number(get(db, CLEARED_AT)) || 0
/** Whether this device syncs its statistics. */
export const statsSync = (db: Db) => get(db, SYNC) !== '0'

/** Forget everything up to `at`. */
export function clearStats(db: Db, at: number) {
  db.run('DELETE FROM reading_sessions WHERE started_at <= ?1', at)
  set(db, CLEARED_AT, String(at))
}

export interface SessionRow {
  id: string
  book_id: string
  title: string
  author: string
  mode: 'read' | 'listen'
  started_at: number
  ended_at: number
  seconds: number
  words: number
  pages: number
  from_at: number
  to_at: number
  utc_offset: number
  deleted: number
  updated_at: number
}

export const sessionOf = (r: SessionRow): Session => ({
  id: r.id, bookId: r.book_id, title: r.title, author: r.author, mode: r.mode, startedAt: r.started_at, endedAt: r.ended_at,
  seconds: r.seconds, words: r.words, pages: r.pages, from: r.from_at, to: r.to_at, offset: r.utc_offset,
})

const whole = (n: number | undefined) => Math.max(0, Math.round(n || 0))
const share = (n: number | undefined) => Math.min(1, Math.max(0, n || 0))

const commands: Record<string, Handler> = {
  /** Every session, oldest first. */
  list_sessions: (c) => c.db.all<SessionRow>('SELECT * FROM reading_sessions WHERE deleted = 0 ORDER BY started_at, id').map(sessionOf),

  /** Add a session, or bring it up to date. False if it was deleted or cleared meanwhile. */
  save_session(c, { session: s }: { session: Session }) {
    if (!s.id || !s.bookId || (s.mode !== 'read' && s.mode !== 'listen')) throw 'This is not a reading session'
    if (s.startedAt <= clearedAt(c.db)) return false
    if (c.db.one('SELECT 1 FROM reading_sessions WHERE id = ?1 AND deleted = 1', s.id)) return false
    c.db.run(
      `INSERT INTO reading_sessions (id, book_id, title, author, mode, started_at, ended_at, seconds, words, pages,
           from_at, to_at, utc_offset, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
       ON CONFLICT(id) DO UPDATE SET ended_at = excluded.ended_at, seconds = excluded.seconds,
           words = excluded.words, pages = excluded.pages, to_at = excluded.to_at,
           updated_at = MAX(excluded.updated_at, reading_sessions.updated_at + 1)`,
      s.id, s.bookId, s.title ?? '', s.author ?? '', s.mode, s.startedAt, Math.max(s.startedAt, s.endedAt), whole(s.seconds),
      whole(s.words), whole(s.pages), share(s.from), share(s.to), Math.round(s.offset || 0), Date.now(),
    )
    return true
  },

  /** Deleted ones stay as a mark, with nothing in it about the book, so that the deletion reaches the other devices. */
  delete_sessions(c, { ids }: { ids: string[] }) {
    const at = Date.now()
    c.db.tx(() => {
      for (const id of ids)
        c.db.run(
          `UPDATE reading_sessions SET deleted = 1, book_id = '', title = '', author = '', ended_at = started_at, seconds = 0,
               words = 0, pages = 0, from_at = 0, to_at = 0, updated_at = MAX(?2, updated_at + 1)
           WHERE id = ?1 AND deleted = 0`,
          id, at,
        )
    })
  },

  /** Delete all statistics, on every device they sync with. */
  clear_sessions: (c) => c.db.tx(() => clearStats(c.db, Date.now())),

  stats_syncs: (c) => statsSync(c.db),
  set_stats_sync: (c, { on }: { on: boolean }) => set(c.db, SYNC, on ? null : '0'),
}

export default commands
