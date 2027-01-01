import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { t as tr, locale } from '../i18n'
import { HomeBlocked, mayReach, noAnswer, reaching } from '../platform/homeNetwork'

/** "5 min ago" in the reader's language. */
const since = new Intl.RelativeTimeFormat(locale, { style: 'short', numeric: 'auto' })

/** Somewhere the library syncs with (Place in src-tauri/src/sync/places.rs). There can be several. */
export type SyncPlace = {
  id: string
  lastSync: number | null
  /** Turned off for now, still set up: nothing syncs with it until it is turned on again. */
  paused: boolean
  /** What went wrong in the last sync with it. */
  error: string | null
} & (
  | { kind: 'folder'; path: string }
  | { kind: 'gdrive'; clientId: string | null }
  | { kind: 'webdav'; url: string; user: string }
)

export interface SyncStatus {
  places: SyncPlace[]
  /** This build has a Google client of its own, so signing in needs no setup. */
  gdriveBuiltin: boolean
  /** Books deleted from this device only, which syncing skips. */
  excluded: number
  /** Whether a book added here is synced from the start. */
  syncNew: boolean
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
  /** Why the last thing asked for failed. What is wrong with a place is in its `error`; `syncProblem` has both. */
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

/** The addresses that Android keeps the app from, as of the last sync. */
let blocked: string[] = []

export async function loadSyncStatus() {
  const status = await invoke<SyncStatus>('sync_status')
  for (const p of status.places) {
    if (p.kind === 'webdav' && p.error && noAnswer(p.error) && blocked.includes(p.url)) p.error = new HomeBlocked().message
  }
  sync.status = status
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
  return [
    r.booksDownloaded && tr('sync.downloaded', { n: r.booksDownloaded }),
    r.booksUploaded && tr('sync.uploaded', { n: r.booksUploaded }),
    r.booksRemoved && tr('sync.removed', { n: r.booksRemoved }),
  ]
    .filter(Boolean)
    .join(', ')
}

/** Set up, turned on or not. */
export const syncSetUp = () => !!sync.status?.places.length
/** The places that are turned on. */
export const activePlaces = () => sync.status?.places.filter((p) => !p.paused) ?? []

/** What a place is called: the service, the folder's own name, or the server. */
export function placeName(p: SyncPlace): string {
  if (p.kind === 'gdrive') return 'Google Drive'
  if (p.kind === 'folder') return p.path.split(/[\\/]/).filter(Boolean).pop() ?? p.path
  return p.url.split('/')[2] ?? p.url
}

/** All the places by name, for a sentence: "Google Drive", or "Google Drive and Books". */
export const placeNames = () => new Intl.ListFormat(locale).format((sync.status?.places ?? []).map(placeName))

/** What is wrong with syncing, if anything: each place by name when there are several. */
export function syncProblem(): string {
  const several = (sync.status?.places.length ?? 0) > 1
  if (sync.error) return sync.error
  return activePlaces()
    .filter((p) => p.error)
    .map((p) => (several ? `${placeName(p)}: ${p.error}` : p.error))
    .join('\n')
}

/** Sync because the reader asked to: only then may Android ask about the home network. */
export const syncByHand = () => syncNow(true)

/** Sync with every place that is turned on. */
export async function syncNow(asks = false) {
  if (sync.status && !activePlaces().length) return
  if (!sync.busy) {
    const kept: string[] = []
    for (const p of activePlaces()) if (p.kind === 'webdav' && !(await mayReach(p.url, asks))) kept.push(p.url)
    blocked = kept
  }
  const report = await guarded(() => invoke<SyncReport>('sync_now'))
  await loadSyncStatus()
  // Even a sync that ended in an error may have fetched books, so the library reloads either way.
  sync.changes++
  void emit('plugins-synced').catch(console.error)
  if (report) sync.summary = summarize(report)
  return report
}

/** Set up a place, and start syncing with it. Whether it was set up: the first sync may take long, and is not waited for. */
async function connect(action: () => Promise<unknown>): Promise<boolean> {
  const connected = await guarded(async () => {
    await action()
    await loadSyncStatus()
    return true
  })
  if (connected) void syncNow()
  return !!connected
}

export const connectFolder = (path: string) => connect(() => invoke('sync_use_folder', { path }))

/** With no client given, the one built into the app is used. */
export async function connectGoogleDrive(clientId?: string, clientSecret?: string): Promise<boolean> {
  if (sync.busy) return false
  let giveUp: ReturnType<typeof setTimeout> | undefined
  const tooLong = new Promise<never>((_, reject) => {
    giveUp = setTimeout(() => {
      cancelSignIn().catch(() => {})
      reject(tr('sync.tooLong'))
    }, SIGN_IN_GIVE_UP_MS)
  })
  sync.signInUntil = Date.now() + SIGN_IN_MS
  try {
    return await connect(() =>
      Promise.race([
        invoke('sync_connect_gdrive', { clientId: clientId || null, clientSecret: clientSecret || null }),
        tooLong,
      ]),
    )
  } finally {
    clearTimeout(giveUp)
    sync.signInUntil = null
  }
}

/** Checks the server and the password first: nothing is kept if they are wrong. */
export const connectWebdav = (url: string, user: string, password: string) =>
  connect(() => reaching(url, () => invoke('sync_connect_webdav', { url, user, password })))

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

/** Turn syncing with a place off for now (signed in still), or on again, which syncs at once. */
export async function setSyncPaused(id: string, paused: boolean) {
  await guarded(async () => {
    await invoke('sync_set_paused', { id, paused })
    await loadSyncStatus()
  })
  if (!paused && !sync.error) await syncNow()
}

export async function setSyncNew(on: boolean) {
  await guarded(async () => {
    await invoke('sync_set_new', { on })
    await loadSyncStatus()
  })
}

export const disconnectSync = (id: string) =>
  guarded(async () => {
    await invoke('sync_disconnect', { id })
    await loadSyncStatus()
  })

let last = 0
/** Sync in the background when the library opens (at most every half minute); failures stay quiet. */
export async function autoSync() {
  if (Date.now() - last < 30_000) return
  last = Date.now()
  await loadSyncStatus().catch(() => {})
  if (activePlaces().length) await syncNow()
}
