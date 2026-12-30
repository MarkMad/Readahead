import { t } from '../i18n'
// Folders and tags. Rust keeps the hierarchy valid (see organize.rs); these helpers just read it.
import { invoke } from '@tauri-apps/api/core'
import type { Folder, FolderStore } from './folderTree'
import type { Book } from './library'

export * from './folderTree'

export const listFolders = () => invoke<Folder[]>('list_folders')
export const createFolder = (name: string, parentId: string | null) => invoke<Folder>('create_folder', { name, parentId })
export const renameFolder = (id: string, name: string) => invoke<void>('rename_folder', { id, name })
export const moveFolder = (id: string, parentId: string | null) => invoke<void>('move_folder', { id, parentId })
/** The folder's books and subfolders move up a level; no book is deleted. */
export const deleteFolder = (id: string) => invoke<void>('delete_folder', { id })
export const setBookFolder = (bookId: string, folderId: string | null) =>
  invoke<void>('set_book_folder', { bookId, folderId })
/** Save custom shelf positions for folders (syncable). */
export const setFoldersOrder = (entries: { id: string; sortOrder: number }[]) =>
  invoke<void>('set_folders_order', { entries })
/** The commands above, for what is done to several folders at once (folderTree.ts). */
export const folderStore: FolderStore = { create: createFolder, rename: renameFolder, move: moveFolder, remove: deleteFolder, shelve: setBookFolder }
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

/** The tags in use on these books, once each, alphabetically. */
export function tagsOf(books: Book[]): string[] {
  const byKey = new Map<string, string>()
  for (const book of books) for (const tag of book.tags) byKey.set(tag.toLowerCase(), tag)
  return [...byKey.values()].sort((a, b) => a.localeCompare(b))
}

export const hasTag = (list: string[], tag: string) => list.some((t) => t.toLowerCase() === tag.toLowerCase())
