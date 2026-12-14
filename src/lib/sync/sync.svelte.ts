import { invoke } from '@tauri-apps/api/core'
import { t as tr, locale } from '../i18n'

/** "5 min ago" in the reader's language. */
const since = new Intl.RelativeTimeFormat(locale, { style: 'short', numeric: 'auto' })

export interface SyncStatus {
  provider: 'folder' | 'gdrive' | null
  folder: string | null
  gdriveClientId: string | null
  /** This build has a Google client of its own, so signing in needs no setup. */
  gdriveBuiltin: boolean
  /** Books deleted from this device only, which syncing skips. */
  excluded: number
  lastSync: number | null
  /** Turned off for now, still signed in: nothing syncs until it is turned on again. */
  paused: boolean
}

export interface SyncReport {
  booksUpdated: number
  booksDownloaded: number
  booksUploaded: number
  booksRemoved: number
  uploaded: boolean
  at: number
}

export const sync = $state({
  status: null as SyncStatus | null,
  /** What the last sync did, in words ("2 books downloaded"). */
  summary: '',
  busy: false,
  error: '',
  /** Bumped whenever a sync changed this device's books, so the library can reload. */
  changes: 0,
  /** While a Google sign-in is under way: when it gives up (ms since 1970), for the time left on the button. */
  signInUntil: null as number | null,
})

/** How long a Google sign-in may take, as SIGN_IN_TIMEOUT in src-tauri/src/sync/gdrive.rs. */
export const SIGN_IN_MS = 180_000
/** The app ends a sign-in itself when its time is up. Past this, the button is freed even if the app never answers. */
const SIGN_IN_GIVE_UP_MS = SIGN_IN_MS + 45_000

const message = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e))

export async function loadSyncStatus() {
  sync.status = await invoke<SyncStatus>('sync_status')
}

/** Run a sync-related action: one at a time, with the error kept for the UI. */
async function guarded<T>(action: () => Promise<T>): Promise<T | undefined> {
  if (sync.busy) return
  sync.busy = true
  sync.error = ''
  try {
    return await action()
  } catch (e) {
    sync.error = message(e)
  } finally {
    sync.busy = false
  }
}

function summarize(r: SyncReport): string {
  const n = (count: number, what: string) => (count ? `${count} ${what}${count === 1 ? '' : 's'}` : '')
  return [
    n(r.booksDownloaded, 'book') && `${n(r.booksDownloaded, 'book')} downloaded`,
    n(r.booksUploaded, 'book') && `${n(r.booksUploaded, 'book')} uploaded`,
    n(r.booksRemoved, 'book') && `${n(r.booksRemoved, 'book')} removed`,
  ]
    .filter(Boolean)
    .join(', ')
}

/** Set up and turned on: the books sync. */
export const syncActive = () => !!sync.status?.provider && !sync.status.paused

export async function syncNow() {
  if (sync.status?.paused) return
  const report = await guarded(() => invoke<SyncReport>('sync_now'))
  await loadSyncStatus()
  // Even a sync that ended in an error may have fetched books, so the library reloads either way.
  sync.changes++
  if (report) sync.summary = summarize(report)
  return report
}

export const connectFolder = (path: string) =>
  guarded(async () => {
    await invoke('sync_use_folder', { path })
    await loadSyncStatus()
  }).then(() => (sync.error ? undefined : syncNow()))

/** With no client given, the one built into the app is used. */
export async function connectGoogleDrive(clientId?: string, clientSecret?: string) {
  if (sync.busy) return
  let giveUp: ReturnType<typeof setTimeout> | undefined
  const tooLong = new Promise<never>((_, reject) => {
    giveUp = setTimeout(() => {
      cancelSignIn().catch(() => {})
      reject('Signing in took too long. Try again.')
    }, SIGN_IN_GIVE_UP_MS)
  })
  sync.signInUntil = Date.now() + SIGN_IN_MS
  try {
    await guarded(async () => {
      await Promise.race([
        invoke('sync_connect_gdrive', { clientId: clientId || null, clientSecret: clientSecret || null }),
        tooLong,
      ])
      await loadSyncStatus()
    })
  } finally {
    clearTimeout(giveUp)
    sync.signInUntil = null
  }
  if (!sync.error) return syncNow()
}

/** Stop waiting for the browser during a Google sign-in. */
export const cancelSignIn = () => invoke('sync_cancel_sign_in')

/** Let syncing download the books that were deleted from this device only. */
export const restoreExcluded = () =>
  guarded(async () => {
    await invoke('sync_restore_excluded')
    await loadSyncStatus()
  }).then(() => (sync.error ? undefined : syncNow()))

/** "just now", "5 min ago", "3 h ago", or a date. */
export function ago(t: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return tr('time.justNow')
  if (s < 3600) return since.format(-Math.round(s / 60), 'minute')
  if (s < 86400) return since.format(-Math.round(s / 3600), 'hour')
  return new Date(t).toLocaleDateString(locale)
}

/** Turn syncing off for now (signed in still), or on again, which syncs at once. */
export async function setSyncPaused(paused: boolean) {
  await guarded(async () => {
    await invoke('sync_set_paused', { paused })
    await loadSyncStatus()
  })
  if (!paused && !sync.error) await syncNow()
}

export const disconnectSync = () =>
  guarded(async () => {
    await invoke('sync_disconnect')
    await loadSyncStatus()
  })

let last = 0
/** Sync in the background when the library opens (at most every half minute); failures stay quiet. */
export async function autoSync() {
  if (Date.now() - last < 30_000) return
  last = Date.now()
  await loadSyncStatus().catch(() => {})
  if (syncActive()) await syncNow()
}
