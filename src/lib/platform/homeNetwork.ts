import { invoke } from '@tauri-apps/api/core'
import { t } from '../i18n'

interface Bridge {
  allowed(): boolean
  ask(): void
  openSettings(): void
}

/** Android 17 keeps an app from the home network until the reader allows it (HomeNetwork.kt). Only Android has it. */
const bridge = () => (globalThis as unknown as { ReadaheadHomeNetwork?: Bridge }).ReadaheadHomeNetwork

export const openHomeSettings = () => bridge()?.openSettings()

/** Android kept the app from the home network: said in place of the "timed out" that it looks like. */
export class HomeBlocked extends Error {
  constructor() {
    super(t('home.networkBlocked'))
  }
}

/** Android's question, while it is on the screen: there is only one at a time. */
let asking: Promise<boolean> | null = null
function ask(on: Bridge): Promise<boolean> {
  asking ??= new Promise<boolean>((resolve) => {
    addEventListener('readahead-home-network', (e) => resolve((e as CustomEvent<boolean>).detail), { once: true })
    on.ask()
  }).finally(() => (asking = null))
  return asking
}

/** Whether Android lets the app reach `url`. With `asks`, the reader is asked first, if it is at home. */
export async function mayReach(url: string, asks: boolean): Promise<boolean> {
  const on = bridge()
  if (!on || on.allowed()) return true
  if (!(await invoke<boolean>('at_home', { url }).catch(() => false))) return true
  return asks && ask(on)
}

/** The server gave no answer at all, as opposed to one that refuses (opds.rs, webdav.rs, articles.rs). */
export const noAnswer = (e: unknown) => /could not reach/i.test(e instanceof Error ? e.message : String(e))

/**
 * Do what connects to `url`, asking for the permission first. It is tried even if the reader refuses: a server at home
 * that is reached through a VPN takes no permission. Without `asks`, for what goes on by itself, no question comes up.
 */
export async function reaching<T>(url: string, connect: () => Promise<T>, asks = true): Promise<T> {
  const may = await mayReach(url, asks)
  try {
    return await connect()
  } catch (e) {
    throw may || !noAnswer(e) ? e : new HomeBlocked()
  }
}
