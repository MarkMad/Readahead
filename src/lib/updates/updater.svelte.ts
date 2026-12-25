import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { fromStore, isWeb } from '../platform/platform'

export interface UpdateInfo {
  currentVersion: string
  version: string
  notes: string
  pubDate: string | null
  /** 'in-app' on desktop (signed download + install + restart), 'external' on Android and a sideloaded iOS app (opens the APK's or the .ipa's link), on Linux for a copy that cannot replace itself (opens the release page), and in the portable Windows app (opens the new ZIP's link). */
  mode: 'in-app' | 'external'
  downloadUrl: string | null
  releaseUrl: string
}

interface UpdateProgress {
  downloaded: number
  total: number | null
}

const LAST_CHECK_KEY = 'readahead:update:lastCheck'
const DISMISSED_KEY = 'readahead:update:dismissed'
const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000

export const updater = $state({
  currentVersion: '',
  available: null as UpdateInfo | null,
  checking: false,
  installing: false,
  /** Download progress percentage (0..100) when total size is known. */
  progress: null as number | null,
  /** True after a manual check confirms the app is already on the latest version. */
  upToDate: false,
  dismissed: false,
  error: '',
})

const message = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e))

export async function loadCurrentVersion() {
  if (updater.currentVersion) return updater.currentVersion
  try {
    updater.currentVersion = await invoke<string>('update_current_version')
  } catch {
    // Ignore when running in a plain browser without Tauri.
  }
  return updater.currentVersion
}

/**
 * Check GitHub Releases for a newer version.
 * Pass `{ silent: true }` for automatic startup checks so network errors stay quiet.
 */
export async function checkForUpdates(opts: { silent?: boolean } = {}): Promise<UpdateInfo | null> {
  if (fromStore || isWeb || updater.checking || updater.installing) return updater.available
  updater.checking = true
  if (!opts.silent) {
    updater.error = ''
    updater.upToDate = false
  }
  try {
    await loadCurrentVersion()
    const info = await invoke<UpdateInfo | null>('update_check')
    try {
      localStorage.setItem(LAST_CHECK_KEY, String(Date.now()))
    } catch {
      // Ignore storage errors.
    }
    updater.available = info
    if (info) {
      const dismissedVersion = safeGet(DISMISSED_KEY)
      updater.dismissed = Boolean(opts.silent && dismissedVersion === info.version)
      updater.upToDate = false
    } else if (!opts.silent) {
      updater.upToDate = true
    }
    return info
  } catch (e) {
    if (!opts.silent) updater.error = message(e)
    return null
  } finally {
    updater.checking = false
  }
}

/**
 * Silently check for updates at most once every 24 hours.
 * Safe to call on app startup.
 */
export async function autoCheckForUpdates() {
  const last = Number(safeGet(LAST_CHECK_KEY) || 0)
  if (Date.now() - last < AUTO_CHECK_INTERVAL_MS) return
  await checkForUpdates({ silent: true })
}

/**
 * Install the available update.
 * On desktop this downloads, verifies the signature, installs, and restarts the app.
 * On Android this opens the signed APK download URL in the system browser.
 */
export async function installUpdate() {
  if (!updater.available || updater.installing) return
  updater.installing = true
  updater.progress = null
  updater.error = ''

  let unlisten: UnlistenFn | null = null
  try {
    if (updater.available.mode === 'in-app') {
      unlisten = await listen<UpdateProgress>('update-progress', (event) => {
        const { downloaded, total } = event.payload
        updater.progress = total && total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : null
      })
    }
    await invoke('update_install', {
      downloadUrl: updater.available.downloadUrl ?? updater.available.releaseUrl,
    })
  } catch (e) {
    updater.error = message(e)
  } finally {
    unlisten?.()
    updater.installing = false
  }
}

/** Hide the startup update banner for this version until the user checks manually. */
export function dismissUpdate() {
  updater.dismissed = true
  if (updater.available) {
    try {
      localStorage.setItem(DISMISSED_KEY, updater.available.version)
    } catch {
      // Ignore storage errors.
    }
  }
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
