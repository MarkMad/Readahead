// What every command works with: the database, the files, and the links the page loads covers from.

import type { Database, Sqlite3Static } from '@sqlite.org/sqlite-wasm'
import type { Blobs } from './blobs'
import type { Db } from './db'

export interface Ctx {
  db: Db
  blobs: Blobs
  covers: Covers
  /** SQLite itself and the database as it knows it, for what works on a whole one (backup.ts). */
  sqlite3: Sqlite3Static
  raw: Database
}

/** What a command is given besides its arguments: a body of bytes (a cover, an edited book) and its headers. */
export interface Raw {
  body?: Uint8Array
  headers: Record<string, string>
}

export type Handler = (ctx: Ctx, args: any, raw: Raw) => Promise<unknown> | unknown

const TYPES: Record<string, string> = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg' }

/**
 * A cover is shown from a `blob:` link made from its file. The desktop app has the file's path to give instead; the
 * rest of the app does not mind which (it passes what it gets to `convertFileSrc`).
 */
export class Covers {
  private urls = new Map<string, string>()

  constructor(private blobs: Blobs) {}

  /** The link for a cover file, or null if the file is gone. */
  async url(name: string): Promise<string | null> {
    const have = this.urls.get(name)
    if (have) return have
    const bytes = await this.blobs.read('covers', name)
    if (!bytes) return null
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'image/jpeg' }))
    this.urls.set(name, url)
    return url
  }

  /** The file is changed or gone: the old link goes with it. */
  forget(name: string) {
    const url = this.urls.get(name)
    if (url) URL.revokeObjectURL(url)
    this.urls.delete(name)
  }
}
