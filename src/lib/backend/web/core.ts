// Tauri's bridge to the Rust backend, replaced. In the browser `invoke` runs the same commands in TypeScript: the
// library's in a worker (store/), the rest here (commands.ts).

import { commands } from './commands'
import { call } from './store/client'

type InvokeArgs = Record<string, unknown> | number[] | ArrayBuffer | Uint8Array
interface InvokeOptions {
  headers?: HeadersInit
}

const bytesOf = (args: InvokeArgs): Uint8Array | undefined =>
  args instanceof Uint8Array ? args : args instanceof ArrayBuffer ? new Uint8Array(args) : Array.isArray(args) ? Uint8Array.from(args) : undefined

const headersOf = (init: HeadersInit = {}): Record<string, string> =>
  Object.fromEntries([...new Headers(init)].map(([name, value]) => [name.toLowerCase(), value]))

/** What went wrong, as the text the screens show; Tauri's own errors are plain text too. */
const text = (e: unknown) => (typeof e === 'string' ? e : e instanceof Error ? e.message : String(e))

export async function invoke<T>(command: string, args: InvokeArgs = {}, options?: InvokeOptions): Promise<T> {
  try {
    const body = bytesOf(args)
    const headers = headersOf(options?.headers)
    const own = commands[command]
    if (own) return (await own(body ? {} : (args as Record<string, unknown>), body, headers)) as T
    // Not one of the page's: the library's worker has it, or says it has not.
    return await call<T>(command, body ? {} : (args as Record<string, unknown>), body, headers)
  } catch (e) {
    throw text(e)
  }
}

/** A cover is already a link the page can load. */
export const convertFileSrc = (path: string): string => path
