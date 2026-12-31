// What a plugin keeps item by item, and the settings chosen for it, each with the time it changed, so that syncing
// (sync/plugins.ts) can put two devices' changes together (src-tauri/src/plugins/items.rs).

import type { Manifest } from '../../../plugins/plugins'
import type { Db } from './db'

export const DATA = 'data'
export const SETTING = 'setting'
const MAX_KEY = 200
export const MAX_DATA = 5 * 1024 * 1024
/** Counted for each item on top of its key and value, so that a plugin cannot keep millions of empty ones. */
const EACH = 50

/**
 * Keep one item, or with no `value` remember that it was removed. The new time is always later than the one it had,
 * whatever this device's clock says: the reader's last change is the one that counts.
 */
function put(db: Db, plugin: string, kind: string, key: string, value: string | null) {
  if (value !== null) {
    db.run(
      `INSERT INTO plugin_items (plugin, kind, key, value, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(plugin, kind, key) DO UPDATE SET value = excluded.value,
           updated_at = MAX(excluded.updated_at, plugin_items.updated_at + 1)
       WHERE plugin_items.value IS NOT excluded.value`,
      plugin, kind, key, value, Date.now(),
    )
  } else {
    db.run(
      `UPDATE plugin_items SET value = NULL, updated_at = MAX(?4, updated_at + 1)
       WHERE plugin = ?1 AND kind = ?2 AND key = ?3 AND value IS NOT NULL`,
      plugin, kind, key, Date.now(),
    )
  }
}

export function listItems(db: Db, plugin: string, kind: string): Record<string, unknown> {
  const out: [string, unknown][] = []
  for (const { key, value } of db.all<{ key: string; value: string }>('SELECT key, value FROM plugin_items WHERE plugin = ?1 AND kind = ?2 AND value IS NOT NULL ORDER BY key', plugin, kind)) {
    try {
      out.push([key, JSON.parse(value)])
    } catch {
      /* it came from somewhere else: leave it out rather than lose the rest */
    }
  }
  return Object.fromEntries(out)
}

/** Another text whenever one of the plugin's items was added, changed or removed, here or by a sync. */
export const itemsStamp = (db: Db, plugin: string) =>
  db.one<{ stamp: string }>(
    "SELECT COUNT(*) || '/' || COALESCE(SUM(updated_at), 0) AS stamp FROM plugin_items WHERE plugin = ?1 AND kind = ?2 AND value IS NOT NULL",
    plugin, DATA,
  )!.stamp

export function setItem(db: Db, plugin: string, key: string, value: unknown) {
  if (!db.one('SELECT id FROM plugins WHERE id = ?1', plugin)) throw `There is no plugin called ${plugin}`
  if (!key || [...key].length > MAX_KEY) throw `The key of an item has 1 to ${MAX_KEY} characters`
  const json = value == null ? null : JSON.stringify(value)
  if (json) {
    const size = (s: string) => new TextEncoder().encode(s).length
    const others = db.one<{ n: number }>(
      `SELECT COALESCE(SUM(LENGTH(CAST(key AS BLOB)) + LENGTH(CAST(value AS BLOB)) + ?4), 0) AS n FROM plugin_items
       WHERE plugin = ?1 AND kind = ?2 AND key <> ?3 AND value IS NOT NULL`,
      plugin, DATA, key, EACH,
    )!.n
    if (others + size(key) + size(json) + EACH > MAX_DATA) throw `A plugin can keep up to ${MAX_DATA / 1024 / 1024} MB`
  }
  put(db, plugin, DATA, key, json)
}

/** Keep the settings that were changed from `old` (or the plugin's own) to `now`. A key or a password never leaves this device. */
export function noteSettings(db: Db, plugin: string, manifest: Manifest | null, old: Record<string, unknown>, now: Record<string, unknown>) {
  for (const s of manifest?.settings ?? []) {
    if ((s.type === 'text' && s.secret) || !(s.key in now) || now[s.key] === (old[s.key] ?? s.default)) continue
    put(db, plugin, SETTING, s.key, JSON.stringify(now[s.key]))
  }
}

/**
 * Put the settings that came from the reader's other devices in the plugin's own, if it is here. And what it kept in one
 * piece, if that waits for it since a backup was taken in (backup/merge.sql) and it has nothing of the kind yet.
 */
export function takeSettings(db: Db, plugin: string) {
  const mine = db.one<{ settings: string }>('SELECT settings FROM plugins WHERE id = ?1', plugin)
  if (!mine) return
  db.run('UPDATE plugins SET settings = ?2 WHERE id = ?1', plugin, JSON.stringify({ ...JSON.parse(mine.settings), ...listItems(db, plugin, SETTING) }))
  const waiting = `backup.plugin.${plugin}`
  db.run("UPDATE plugins SET data = m.value FROM meta m WHERE plugins.id = ?1 AND plugins.data = 'null' AND m.key = ?2", plugin, waiting)
  db.run('DELETE FROM meta WHERE key = ?1', waiting)
}

/**
 * Forget what a removed plugin kept. With sync on it stays: other devices may use it, and adding it again brings it back.
 * Unless it is to be gone `everywhere`: then it is remembered as removed, which the next sync tells the others.
 */
export function forgetItems(db: Db, plugin: string, everywhere: boolean) {
  if (db.one("SELECT value FROM meta WHERE key = 'sync.provider'")) {
    if (everywhere)
      db.run('UPDATE plugin_items SET value = NULL, updated_at = MAX(?2, updated_at + 1) WHERE plugin = ?1 AND value IS NOT NULL', plugin, Date.now())
    return
  }
  db.run('DELETE FROM plugin_items WHERE plugin = ?1', plugin)
  db.run('DELETE FROM plugin_devices WHERE plugin = ?1', plugin)
}
