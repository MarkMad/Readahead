// A small layer over sqlite-wasm's object API: rows come back as plain objects, and parameters are numbered (?1, ?2…)
// as in the desktop app's SQL, which this library keeps word for word.

import type { Database } from '@sqlite.org/sqlite-wasm'

export type Param = string | number | boolean | null | undefined | Uint8Array
export type Row = Record<string, string | number | null>

const bind = (params: Param[]) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p))

export class Db {
  private depth = 0

  constructor(private raw: Database) {}

  all<T = Row>(sql: string, ...params: Param[]): T[] {
    return this.raw.exec({ sql, bind: bind(params), rowMode: 'object', returnValue: 'resultRows' }) as T[]
  }

  one<T = Row>(sql: string, ...params: Param[]): T | undefined {
    return this.all<T>(sql, ...params)[0]
  }

  run(sql: string, ...params: Param[]): void {
    this.raw.exec({ sql, bind: bind(params) })
  }

  /** Everything in `fn` happens, or none of it does. */
  tx<T>(fn: () => T): T {
    if (this.depth++) {
      try {
        return fn()
      } finally {
        this.depth--
      }
    }
    this.raw.exec('BEGIN')
    try {
      const result = fn()
      this.raw.exec('COMMIT')
      return result
    } catch (e) {
      this.raw.exec('ROLLBACK')
      throw e
    } finally {
      this.depth--
    }
  }

  exec(sql: string): void {
    this.raw.exec(sql)
  }
}
