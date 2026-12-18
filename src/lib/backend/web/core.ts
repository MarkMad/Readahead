// Tauri's bridge to the Rust backend, replaced. In the browser `invoke` runs the same commands in TypeScript (commands.ts).

import { commands } from './commands'

export async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const run = commands[command]
  if (!run) throw new Error(`This is not available in the web version yet (${command}).`)
  return (await run(args)) as T
}

/** A cover is already a link the page can load. */
export const convertFileSrc = (path: string): string => path
