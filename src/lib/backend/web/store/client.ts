// The page's side of the worker: send a command, get its answer.

import { checkStorage } from './notice'
import type { StorageInfo } from './commands'
import type { Request, Response } from './worker'

let worker: Worker | undefined
let counter = 0
const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (reason: string) => void }>()

function start(): Worker {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent<Response>) => {
    const answer = event.data
    const pending = waiting.get(answer.id)
    if (!pending) return
    waiting.delete(answer.id)
    if (answer.ok) pending.resolve(answer.result)
    else pending.reject(answer.error)
  }
  w.onerror = (event) => {
    // The worker could not start: everything waiting for it fails.
    const message = event.message || 'The library could not be opened'
    for (const [id, pending] of waiting) {
      waiting.delete(id)
      pending.reject(message)
    }
  }
  return w
}

/** Run a command in the worker. `body` is bytes it is to work on (a file); they are handed over, not copied. */
export function call<T>(command: string, args: Record<string, unknown> = {}, body?: Uint8Array, headers?: Record<string, string>): Promise<T> {
  if (!worker) {
    worker = start()
    // Once it is open: say so if the library cannot be kept.
    void call<StorageInfo>('storage_info').then(checkStorage, () => {})
  }
  const id = ++counter
  const request: Request = { id, command, args, body, headers }
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (value: unknown) => void, reject })
    worker!.postMessage(request, body ? [body.buffer as ArrayBuffer] : [])
  })
}
