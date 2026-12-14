import { t } from '../i18n'
// Folders and tags. Rust keeps the hierarchy valid (see organize.rs); these helpers just read it.
import { invoke } from '@tauri-apps/api/core'
import type { Book } from './library'

export interface Folder {
  id: string
  name: string
  /** null at the top level. */
  parentId: string | null
}

export const MAX_DEPTH = 3

export const listFolders = () => invoke<Folder[]>('list_folders')
export const createFolder = (name: string, parentId: string | null) => invoke<Folder>('create_folder', { name, parentId })
export const renameFolder = (id: string, name: string) => invoke<void>('rename_folder', { id, name })
export const moveFolder = (id: string, parentId: string | null) => invoke<void>('move_folder', { id, parentId })
/** The folder's books and subfolders move up a level; no book is deleted. */
export const deleteFolder = (id: string) => invoke<void>('delete_folder', { id })
export const setBookFolder = (bookId: string, folderId: string | null) =>
  invoke<void>('set_book_folder', { bookId, folderId })
export const setBookTags = (bookId: string, tags: string[]) => invoke<void>('set_book_tags', { bookId, tags })

/** The longest tag name Rust accepts (organize.rs). */
export const MAX_TAG_NAME = 30

export type TagAction = 'rename' | 'merge' | 'delete'

/**
 * Take the tags in `from` off every book; with `to`, the books that had one get `to` instead. That renames a tag,
 * merges several, or (without `to`) deletes them.
 */
export async function changeTags(books: Book[], from: string[], to?: string) {
  const name = to?.trim().replace(/\s+/g, ' ')
  // Checked before anything is taken off a book.
  if (to !== undefined && (!name || [...name].length > MAX_TAG_NAME)) {
    throw new Error(t('tags.nameLength', { max: MAX_TAG_NAME }))
  }
  const gone = name ? [...from, name] : from
  const changed = books.filter((b) => b.tags.some((t) => hasTag(gone, t)))
  const rest = (b: Book) => b.tags.filter((t) => !hasTag(gone, t))
  // Off every book first: while one still has the name, Rust keeps its old spelling.
  for (const b of changed) await setBookTags(b.id, rest(b))
  if (name) for (const b of changed) await setBookTags(b.id, [...rest(b), name])
}

export const childFolders = (folders: Folder[], parentId: string | null) => folders.filter((f) => f.parentId === parentId)

/** From the top level down to the folder itself; empty for the top level. */
export function folderPath(folders: Folder[], id: string | null): Folder[] {
  const path: Folder[] = []
  let at = folders.find((f) => f.id === id)
  while (at && path.length < MAX_DEPTH) {
    path.unshift(at)
    const parent: string | null = at.parentId
    at = folders.find((f) => f.id === parent)
  }
  return path
}

/** The ids of the folder and every folder inside it. */
export function subtree(folders: Folder[], id: string): Set<string> {
  const ids = new Set([id])
  for (const child of childFolders(folders, id)) for (const x of subtree(folders, child.id)) ids.add(x)
  return ids
}

/** How many levels the folder and everything in it take up. */
export const height = (folders: Folder[], id: string): number =>
  1 + Math.max(0, ...childFolders(folders, id).map((c) => height(folders, c.id)))

/** The books in the folder or anywhere inside it; the top level holds them all. */
export function booksWithin(books: Book[], folders: Folder[], id: string | null): Book[] {
  if (!id) return books
  const ids = subtree(folders, id)
  return books.filter((b) => b.folderId && ids.has(b.folderId))
}

/** Every folder in tree order, with its depth (1 is the top level). */
export function flatten(folders: Folder[], parentId: string | null = null, depth = 1): { folder: Folder; depth: number }[] {
  return childFolders(folders, parentId).flatMap((folder) => [{ folder, depth }, ...flatten(folders, folder.id, depth + 1)])
}

/** The tags in use on these books, once each, alphabetically. */
export function tagsOf(books: Book[]): string[] {
  const byKey = new Map<string, string>()
  for (const book of books) for (const tag of book.tags) byKey.set(tag.toLowerCase(), tag)
  return [...byKey.values()].sort((a, b) => a.localeCompare(b))
}

export const hasTag = (list: string[], tag: string) => list.some((t) => t.toLowerCase() === tag.toLowerCase())
