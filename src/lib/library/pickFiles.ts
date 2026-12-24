import { open } from '@tauri-apps/plugin-dialog'
import { t } from '../i18n'
import { isContentUri, SUPPORTED_EXTENSIONS } from './library'

/** Asks for book files, with the system's own window. None, when it is closed without picking. */
export async function pickFiles(): Promise<string[]> {
  // On Android the extension filter turns into a MIME filter that hides most formats, so it is left off there.
  const android = /Android/i.test(navigator.userAgent)
  return (
    (await open({
      multiple: true,
      filters: android ? undefined : [{ name: t('home.filterBooks'), extensions: SUPPORTED_EXTENSIONS }],
    })) ?? []
  )
}

/** Those that can be read. Android's picker gives content:// links with no file name to judge by; Rust checks those by
 *  content. */
export const supported = (paths: string[]) =>
  paths.filter((p) => isContentUri(p) || SUPPORTED_EXTENSIONS.includes(p.split('.').pop()?.toLowerCase() ?? ''))

/** A file that could not be added, and why. */
export const failure = (path: string, e: unknown) => `${path.split(/[\\/]/).pop() ?? path} (${e instanceof Error ? e.message : e})`
