// Reading statistics between devices (src-tauri/src/sync/stats.rs), in a document of their own (`stats.json`). Books that
// do not sync have their sessions left out of it.

import type { Session } from '../../../../stats/session'
import type { Db } from '../db'
import { clearStats, clearedAt, sessionOf, statsSync, type SessionRow } from '../stats'
import type { Provider } from './engine'
import { STATS_FILE } from './layout'
import { canon, mergeRecords } from './state'

const VERSION = 1

interface SessionState {
  startedAt: number
  updatedAt: number
  /** Null once deleted. */
  session: Session | null
}
export interface StatsState {
  /** Everything that began up to this time was cleared. */
  clearedAt: number
  sessions: Record<string, SessionState>
}

const none = (): StatsState => ({ clearedAt: 0, sessions: Object.create(null) })

export function parseStats(json: string): StatsState {
  let raw
  try {
    raw = JSON.parse(json)
    if (typeof raw?.version !== 'number') throw new Error('no version')
  } catch (e) {
    throw `The synced statistics could not be read (${e instanceof Error ? e.message : e}). They were left alone.`
  }
  if (raw.version > VERSION) throw 'Your statistics were synced by a newer version of Readahead. Please update to sync them here.'
  return { clearedAt: raw.clearedAt ?? 0, sessions: Object.assign(Object.create(null), raw.sessions) }
}

export const serializeStats = (s: StatsState) => JSON.stringify(canon({ version: VERSION, ...s }))

/** Per session, the latest change wins; what was cleared on either side is gone. `left`: books taken out of sync. */
export function mergeStats(a: StatsState, b: StatsState, now: number, left: (book: string) => boolean): StatsState {
  const clearedAt = Math.max(a.clearedAt, b.clearedAt)
  const sessions = mergeRecords(a.sessions, b.sessions, (s) => [s.updatedAt, !s.session, s.session?.seconds ?? null], (s) => !s.session, now)
  for (const [id, s] of Object.entries(sessions)) if (s.startedAt <= clearedAt || (s.session && left(s.session.bookId))) delete sessions[id]
  return { clearedAt, sessions }
}

/** What this device has to tell. None of it is about a book that does not sync, not even once that is removed (`private`). */
export function readStats(db: Db): StatsState {
  const out = { ...none(), clearedAt: clearedAt(db) }
  const rows = db.all<SessionRow>('SELECT * FROM reading_sessions WHERE private = 0 AND book_id NOT IN (SELECT id FROM books WHERE sync_enabled = 0)')
  for (const r of rows) out.sessions[r.id] = { startedAt: r.started_at, updatedAt: r.updated_at, session: r.deleted ? null : sessionOf(r) }
  return out
}

/** Write what the merge brought. A session may have grown while the sync waited, so one is only replaced by a later one. */
export function applyStats(db: Db, local: StatsState, merged: StatsState, left: (book: string) => boolean) {
  db.tx(() => {
    if (merged.clearedAt > clearedAt(db)) clearStats(db, merged.clearedAt)
    for (const [id, s] of Object.entries(merged.sessions)) {
      if (local.sessions[id] === s) continue // the merge keeps what it was given, unless the other is newer
      const x = s.session
      db.run(
        `INSERT INTO reading_sessions (id, book_id, title, author, mode, started_at, ended_at, seconds, words, pages,
             from_at, to_at, utc_offset, deleted, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
         ON CONFLICT(id) DO UPDATE SET book_id = excluded.book_id, title = excluded.title, author = excluded.author,
             mode = excluded.mode, ended_at = excluded.ended_at, seconds = excluded.seconds, words = excluded.words,
             pages = excluded.pages, from_at = excluded.from_at, to_at = excluded.to_at,
             utc_offset = excluded.utc_offset, deleted = excluded.deleted, updated_at = excluded.updated_at
         WHERE excluded.updated_at >= reading_sessions.updated_at`,
        id, x?.bookId ?? '', x?.title ?? '', x?.author ?? '', x?.mode ?? 'read', s.startedAt, x?.endedAt ?? s.startedAt, x?.seconds ?? 0,
        x?.words ?? 0, x?.pages ?? 0, x?.from ?? 0, x?.to ?? 0, x?.offset ?? 0, !x, s.updatedAt,
      )
    }
    // Deleted long ago. The sessions of a book taken out of sync leave the document, and stay here.
    for (const [id, s] of Object.entries(local.sessions))
      if (!Object.hasOwn(merged.sessions, id) && !(s.session && left(s.session.bookId)))
        db.run('DELETE FROM reading_sessions WHERE id = ?1 AND updated_at = ?2', id, s.updatedAt)
  })
}

/** Sync the statistics with one place, unless this device keeps them to itself. */
export async function syncStats(db: Db, provider: Pick<Provider, 'readRoot' | 'writeRoot'>, left: (book: string) => boolean = () => false) {
  if (!statsSync(db)) return
  const stored = await provider.readRoot(STATS_FILE)
  const remote = stored ? parseStats(new TextDecoder().decode(stored)) : none()
  const local = readStats(db)
  const merged = mergeStats(local, remote, Date.now(), left)
  applyStats(db, local, merged, left)
  const json = serializeStats(merged)
  if (json !== serializeStats(remote)) await provider.writeRoot(STATS_FILE, new TextEncoder().encode(json))
}
