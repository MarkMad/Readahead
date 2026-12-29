// Picking a folder of books and looking through it, as each system does it: Rust on a computer (library/scan.rs), the
// browser in the web version (backend/web/files.ts), and Android's own folder picker, which gives a link that only
// Kotlin can look into (Folders.kt).
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { t } from '../i18n'
import { isMobile, isWeb } from '../platform/platform'
import type { FoundFolder } from './importFolder'
import { SUPPORTED_EXTENSIONS } from './library'

interface Bridge {
  pick(id: string): void
  look(id: string, root: string, extensions: string): void
  /** The answer to a call, once `readahead-folder` has said that it is there. */
  take(id: string): string
  keep(root: string): void
  forget(root: string): void
}
const android = (window as unknown as { ReadaheadFolders?: Bridge }).ReadaheadFolders

/** An iPhone's app cannot; a browser may not be able to. */
export const canImportFolder = isWeb ? 'webkitdirectory' in HTMLInputElement.prototype : !isMobile || !!android

/** Whether a folder can be looked through again later without asking for it: a browser forgets it. */
export const canReopen = !isWeb

let calls = 0
function ask<T>(call: (id: string) => void): Promise<T> {
  // Not only a number: the page may have been loaded anew while Android's picker was open.
  const id = `${Date.now()}-${++calls}`
  return new Promise((resolve, reject) => {
    const answered = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) return
      removeEventListener('readahead-folder', answered)
      const answer = JSON.parse(android!.take(id)) as { ok: T } | { error: string }
      if ('error' in answer) reject(new Error(answer.error))
      else resolve(answer.ok)
    }
    addEventListener('readahead-folder', answered)
    call(id)
  })
}

/** Where the picked folder is, for `lookIn`; null when none was picked. */
export const pickFolder = (): Promise<string | null> =>
  android ? ask<string | null>((id) => android.pick(id)) : (open({ directory: true, title: t('folder.title') }) as Promise<string | null>)

/** The books in it and in the folders inside it. */
export const lookIn = (root: string): Promise<FoundFolder> =>
  android
    ? ask<FoundFolder>((id) => android.look(id, root, JSON.stringify(SUPPORTED_EXTENSIONS)))
    : invoke<FoundFolder>('scan_folder', { path: root })

/** Android lets the app into a folder until the phone restarts, unless it asks to keep that. */
export const keepAccess = (root: string) => android?.keep(root)
export const dropAccess = (root: string) => android?.forget(root)
