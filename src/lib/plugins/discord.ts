import { invoke } from '@tauri-apps/api/core'
import { isMobile, isWeb } from '../platform/platform'

/**
 * What plugins show on the reader's Discord profile (`discord` in calls.ts). Discord takes it only from programs on the same
 * computer, so Rust does the talking (src-tauri/src/plugins/discord.rs).
 */

export interface Activity {
  details: string
  state: string
  /** When it began, in milliseconds. */
  since: number | null
  /** The address of a picture, from a website the plugin may talk to: Rust looks at that. */
  image: string | null
}

const here = !isMobile && !isWeb
/** The plugins that have something there from this window. */
const shown = new Set<string>()

/** One after the other: a book closed and the next one opened must not arrive the other way round. */
let last: Promise<unknown> = Promise.resolve()
function tell(id: string, activity: Activity | null): Promise<void> {
  const told = last.then(() => invoke<void>('plugin_discord', { id, activity }))
  last = told.catch(() => {})
  return told
}

export function showOnDiscord(id: string, activity: Activity): Promise<void> {
  if (!here) return Promise.reject(new Error('Discord can only be told on a computer, in the app'))
  shown.add(id)
  return tell(id, activity)
}

/** Take away what the plugin shows. `anyway`: even if it is not known to show anything. */
export async function leaveDiscord(id: string, anyway = false): Promise<void> {
  if (here && (shown.delete(id) || anyway)) await tell(id, null)
}
