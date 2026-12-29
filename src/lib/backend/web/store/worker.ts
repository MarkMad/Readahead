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

/** How long to wait for the library to come free: a page that is reloaded or closed lets go of it a moment late. */
const WAIT_MS = 6000
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Only one tab can have the library open: the file system lets one holder of its files in at a time. */
function holdLibrary(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!navigator.locks) return resolve(true)
    const giveUp = new AbortController()
    const timer = setTimeout(() => giveUp.abort(), WAIT_MS)
    navigator.locks
      .request('readahead-library', { signal: giveUp.signal }, () => {
        clearTimeout(timer)
        resolve(true)
        // Held until the page closes.
        return new Promise<void>(() => {})
      })
      .catch(() => resolve(false))
  })
}

/**
 * The files can still be held for a moment by the page that was there before, even once its lock is let go. It is
 * tried often and briefly (about three seconds in all): a reload should lose a few hundredths of a second to this,
 * not a third of a second for each time it is still held.
 */
async function openPool(sqlite3: Awaited<ReturnType<typeof sqlite3InitModule>>) {
  for (let left = 75; ; left--) {
    try {
      // `preserveOnInitFailure`: a failure to open must never clear a library that is there.
      return await sqlite3.installOpfsSAHPoolVfs({ name: 'readahead', directory: '/readahead-db', preserveOnInitFailure: true })
    } catch (e) {
      if (left === 0) throw e
      await sleep(40)
    }
  }
}

async function open(): Promise<{ ctx: Ctx; info: StorageInfo }> {
  // How long each step took, for the console: a slow start can be looked into without guessing.
  const marks: [string, number][] = []
  let last = performance.now()
  const mark = (step: string) => {
    const now = performance.now()
    marks.push([step, Math.round(now - last)])
    last = now
  }
  const began = last
  const sqlite3 = await sqlite3InitModule()
  mark('sqlite')
  let raw
  let blobs: Blobs | undefined
  let info: StorageInfo = { persistent: true, problem: null, detail: null }

  if (!(await holdLibrary())) {
    mark('lock (gave up)')
    info = { persistent: false, problem: 'another-tab', detail: null }
  } else {
    mark('lock')
    try {
      const pool = await openPool(sqlite3)
      mark('files')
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
  mark('tables')
  console.info(`[readahead] library open in ${Math.round(performance.now() - began)} ms: ${marks.map(([n, ms]) => `${n} ${ms}`).join(', ')}`)
  return { ctx: { db, blobs, covers: new Covers(blobs), sqlite3, raw }, info }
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
