// The books a search looks in (LibrarySearch): picked one by one, by folder, or all of them. A folder is a quick way to
// pick the books in it, so one of them can be left out again.
import { flatten, subtree, type Folder } from './folders'
import type { Book } from './library'

export type Picked = ReadonlySet<string>

export interface Shelf {
  folder: Folder
  /** 1 is the top level. */
  depth: number
  /** The books in it or anywhere inside it. */
  ids: string[]
}

/** The folders that have books, in tree order. */
export function shelves(books: Book[], folders: Folder[]): Shelf[] {
  const own = new Map<string, string[]>()
  for (const b of books) if (b.folderId) (own.get(b.folderId) ?? own.set(b.folderId, []).get(b.folderId)!).push(b.id)
  return flatten(folders)
    .map(({ folder, depth }) => ({ folder, depth, ids: [...subtree(folders, folder.id)].flatMap((id) => own.get(id) ?? []) }))
    .filter((s) => s.ids.length)
}

/** Whether these are picked: all, some or none of them. */
export function ticked(picked: Picked, ids: string[]): 'all' | 'some' | 'none' {
  let n = 0
  for (const id of ids) if (picked.has(id)) n++
  return !n ? 'none' : n === ids.length ? 'all' : 'some'
}

export const withThese = (picked: Picked, ids: string[]): Picked => new Set([...picked, ...ids])
export function without(picked: Picked, ids: string[]): Picked {
  const gone = new Set(ids)
  return new Set([...picked].filter((id) => !gone.has(id)))
}
export const toggle = (picked: Picked, ids: string[]) => (ticked(picked, ids) === 'all' ? without(picked, ids) : withThese(picked, ids))

/** The folders picked whole, without those inside another such, and the books picked besides. */
export function outline(picked: Picked, all: Shelf[]): { shelves: Shelf[]; books: string[] } {
  const whole: Shelf[] = []
  const covered = new Set<string>()
  // Tree order: a folder comes before those in it.
  for (const s of all) {
    if (ticked(picked, s.ids) !== 'all' || s.ids.every((id) => covered.has(id))) continue
    whole.push(s)
    for (const id of s.ids) covered.add(id)
  }
  return { shelves: whole, books: [...picked].filter((id) => !covered.has(id)) }
}
