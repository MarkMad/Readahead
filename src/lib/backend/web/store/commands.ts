// Every command the library has, as the worker runs them.

import type { Ctx, Handler } from './context'
import backup from './backup'
import catalogs from './catalogs'
import characters from './characters'
import library from './library'
import organize from './organize'
import plugins from './plugins'
import stats from './stats'
import sync from './sync/commands'

export interface StorageInfo {
  /** Whether the library is kept between visits. */
  persistent: boolean
  /** Why it is not, when it is not. */
  problem: 'another-tab' | 'unsupported' | null
  detail: string | null
}

export function handlers(info: StorageInfo): Record<string, Handler> {
  return { ...library, ...organize, ...catalogs, ...characters, ...plugins, ...stats, ...sync, ...backup, storage_info: () => info }
}

export type { Ctx }
