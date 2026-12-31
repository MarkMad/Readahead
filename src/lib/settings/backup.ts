import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { restart, t } from '../i18n'
import { packFonts, unpackFonts } from './ownFonts.svelte'
import { settings } from './settings.svelte'
import { settingsAt } from './settingsAt.svelte'

// A backup of everything (src-tauri/src/backup/mod.rs, and store/backup.ts in the web version). This is the page's part:
// what it keeps itself, in localStorage and in the fonts' database, goes along in the backup's `settings` table.

declare const __APP_VERSION__: string

/** Everything in a zip, or the database alone. */
export type BackupKind = 'zip' | 'sqlite'

const SETTINGS = 'readahead.settings'
/** What is about the reader, not about this device: no open tabs, window sizes, or folders on this computer. */
const KEYS = [
  SETTINGS, 'readahead.pdf', 'readahead.pace', 'readahead.language', 'readahead.reminder', 'readahead.export',
  'readahead.rules', 'readahead:quoteCard', 'readahead:statsCard', 'rh.pinned', 'rh.sort', 'rh.layout', 'rh.folderTiles',
]
const RESULT = 'readahead.backup-result'

/** Save a backup where the reader picks. Where it went ('' when that cannot be told), or null if they cancelled. */
export async function exportBackup(kind: BackupKind): Promise<string | null> {
  const now = new Date()
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  const kept: Record<string, string> = { 'backup.version': '1', 'backup.app': __APP_VERSION__, 'backup.made': now.toISOString() }
  for (const key of KEYS) {
    const value = localStorage.getItem(key)
    if (value !== null) kept[key] = value
  }
  try {
    return await invoke<string | null>('export_backup', { name: `Readahead ${day}.${kind}`, settings: { ...kept, ...(await packFonts()) } })
  } catch (e) {
    // How a phone says that nothing was picked.
    if (/cancel/i.test(String(e))) return null
    throw e
  }
}

export async function pickBackup(): Promise<string | null> {
  // Android has no name for the kind of file that .sqlite is, and would not let it be picked.
  const android = /Android/i.test(navigator.userAgent)
  try {
    return (await open({ filters: android ? undefined : [{ name: t('bak.title'), extensions: ['zip', 'sqlite'] }] })) as string | null
  } catch (e) {
    if (/cancel/i.test(String(e))) return null
    throw e
  }
}

/** Take in a backup, and start again with what it brought: afterwards `lastImport` tells what that was. */
export async function importBackup(path: string, withSettings: boolean) {
  const { books, missing, settings: kept } = await invoke<{ books: number; missing: number; settings: Record<string, string> }>('import_backup', { path })
  if (withSettings) {
    try {
      await unpackFonts(kept)
    } catch (e) {
      console.error(e)
    }
    for (const key of KEYS) if (typeof kept[key] === 'string') localStorage.setItem(key, key === SETTINGS ? safe(kept[key]) : kept[key])
  }
  sessionStorage.setItem(RESULT, JSON.stringify({ books, missing }))
  restart()
}

/** Developer mode has a warning to be read first (PluginsSection): a file must not turn it on. */
function safe(json: string): string {
  try {
    return JSON.stringify({ ...JSON.parse(json), pluginDeveloper: settings.pluginDeveloper })
  } catch {
    return '{}'
  }
}

/** What the backup brought, if the app has just started again for it. */
export const lastImport = (() => {
  const saved = sessionStorage.getItem(RESULT)
  sessionStorage.removeItem(RESULT)
  if (!saved) return null
  // Back on the settings it was taken in on.
  settingsAt.tab = 'library'
  return JSON.parse(saved) as { books: number; missing: number }
})()

const WHY: Record<string, string> = { 'not-a-backup': t('bak.notOne'), 'newer-backup': t('bak.newer') }
export const backupError = (e: unknown) => WHY[String(e)] ?? String(e instanceof Error ? e.message : e)
