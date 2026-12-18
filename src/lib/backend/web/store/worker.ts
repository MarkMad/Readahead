// The browser's stand-in for the desktop app's Rust side. Runs in a worker, so that the library's database (SQLite, in
// the browser's private file system) and book files can be read and written without holding up the page.

import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import { MemoryBlobs, OpfsBlobs, type Blobs } from './blobs'
import { handlers, type StorageInfo } from './commands'
import { Covers, type Ctx } from './context'
import { Db } from './db'
import { migrate } from './schema'

export interface Request {
  id: number
  command: string
  args: Record<string, unknown>
  body?: Uint8Array
  headers?: Record<string, string>
}

export type Response = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string }

/** Only one tab can have the library open: the file system lets one holder of its files in at a time. */
function holdLibrary(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!navigator.locks) return resolve(true)
    navigator.locks.request('readahead-library', { ifAvailable: true }, (lock) => {
      resolve(!!lock)
      // Held until the page closes.
      return lock ? new Promise<void>(() => {}) : undefined
    })
  })
}

async function open(): Promise<{ ctx: Ctx; info: StorageInfo }> {
  const sqlite3 = await sqlite3InitModule()
  let raw
  let blobs: Blobs | undefined
  let info: StorageInfo = { persistent: true, problem: null, detail: null }

  if (!(await holdLibrary())) {
    info = { persistent: false, problem: 'another-tab', detail: null }
  } else {
    try {
      // `preserveOnInitFailure`: a failure to open must never clear a library that is there.
      const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'readahead', directory: '/readahead-db', preserveOnInitFailure: true })
      raw = new pool.OpfsSAHPoolDb('/library.db')
      blobs = await OpfsBlobs.open()
    } catch (e) {
      raw = undefined
      info = { persistent: false, problem: 'unsupported', detail: String(e) }
    }
  }
  if (!raw || !blobs) {
    raw = new sqlite3.oo1.DB(':memory:')
    blobs = new MemoryBlobs()
  }
  const db = new Db(raw)
  migrate(db)
  return { ctx: { db, blobs, covers: new Covers(blobs) }, info }
}

const opened = open()
// One command at a time: they read, then write, and must not interleave.
let queue: Promise<unknown> = Promise.resolve()

async function run(req: Request): Promise<Response> {
  try {
    const { ctx, info } = await opened
    const handler = handlers(info)[req.command]
    if (!handler) throw `This is not available in the web version yet (${req.command}).`
    return { id: req.id, ok: true, result: await handler(ctx, req.args, { body: req.body, headers: req.headers ?? {} }) }
  } catch (e) {
    return { id: req.id, ok: false, error: typeof e === 'string' ? e : e instanceof Error ? e.message : String(e) }
  }
}

// A sync takes as long as the network does, and must not hold the rest up: each of its steps on the library is one
// statement or one transaction, so it can run between the others.
const APART = new Set(['sync_now'])

self.onmessage = (event: MessageEvent<Request>) => {
  const job = async () => {
    const response = await run(event.data)
    // Bytes go across without being copied; the app takes them as an ArrayBuffer.
    if (response.ok && response.result instanceof Uint8Array) {
      const bytes = response.result
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
      ;(self as unknown as Worker).postMessage({ ...response, result: buffer }, [buffer])
    } else {
      ;(self as unknown as Worker).postMessage(response)
    }
  }
  if (APART.has(event.data.command)) void job()
  else queue = queue.then(job)
}
