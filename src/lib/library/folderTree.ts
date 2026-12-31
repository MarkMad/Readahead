// The folders as a tree, and what is done to several of them at once: moving, merging, deleting, and putting it all
// back. Only the deciding is here (scripts/folder-tree.test.mjs). Each step goes to a `FolderStore`, the library's own
// commands, which know one folder at a time.

export interface Folder {
  id: string
  name: string
  /** null at the top level. */
  parentId: string | null
  /** Custom shelf position chosen by the reader; null if never placed. */
  sortOrder?: number | null
}

export const MAX_DEPTH = 3
export const MAX_FOLDER_NAME = 60

/** A book, as far as folders go. */
export interface Shelved {
  id: string
  folderId: string | null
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

/** The ids of the folder and every folder inside it, each after the one it is in. */
export function subtree(folders: Folder[], id: string): Set<string> {
  const ids = new Set([id])
  for (const child of childFolders(folders, id)) for (const x of subtree(folders, child.id)) ids.add(x)
  return ids
}

/** How many levels the folder and everything in it take up. */
export const height = (folders: Folder[], id: string): number =>
  1 + Math.max(0, ...childFolders(folders, id).map((c) => height(folders, c.id)))

/** The books in the folder or anywhere inside it; the top level holds them all. */
export function booksWithin<B extends Shelved>(books: B[], folders: Folder[], id: string | null): B[] {
  if (!id) return books
  const ids = subtree(folders, id)
  return books.filter((b) => b.folderId && ids.has(b.folderId))
}

/** Every folder in tree order, with its depth (1 is the top level). */
export function flatten(folders: Folder[], parentId: string | null = null, depth = 1): { folder: Folder; depth: number }[] {
  return childFolders(folders, parentId).flatMap((folder) => [{ folder, depth }, ...flatten(folders, folder.id, depth + 1)])
}

/** Whether a folder can go into another (or to the top level) with the folders in it: they only go so deep. */
export const fitsIn = (folders: Folder[], id: string, into: string | null) =>
  !(into && subtree(folders, id).has(into)) && folderPath(folders, into).length + height(folders, id) <= MAX_DEPTH

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Those of `ids` that would find a folder of the same name in `into`: one that is there, or one that goes before them. */
export function clashing(folders: Folder[], ids: string[], into: string | null): Folder[] {
  const names = childFolders(folders, into).filter((f) => !ids.includes(f.id)).map((f) => f.name)
  return ids.flatMap((id) => {
    const folder = folders.find((f) => f.id === id)
    if (!folder) return []
    const taken = names.some((name) => sameName(name, folder.name))
    names.push(folder.name)
    return taken ? [folder] : []
  })
}

/** The folders with no book in them or anywhere inside. */
export function emptyFolders(folders: Folder[], books: Shelved[]): Folder[] {
  const full = new Set<string>()
  for (const { folderId } of books) for (const f of folderPath(folders, folderId)) full.add(f.id)
  return flatten(folders).map((x) => x.folder).filter((f) => !full.has(f.id))
}

export interface FolderStore {
  create: (name: string, parent: string | null) => Promise<{ id: string }>
  rename: (id: string, name: string) => Promise<unknown>
  move: (id: string, parent: string | null) => Promise<unknown>
  /** What is in it moves up a level. */
  remove: (id: string) => Promise<unknown>
  shelve: (book: string, folder: string | null) => Promise<unknown>
}

/** Where everything is. The functions below take their own copy, and keep it up as they go. */
export interface Places {
  folders: Folder[]
  books: Shelved[]
}
const copyOf = (at: Places): Places => ({
  folders: at.folders.map(({ id, name, parentId }) => ({ id, name, parentId })),
  books: at.books.map(({ id, folderId }) => ({ id, folderId })),
})

/** Everything in `from` goes into `to`, and `from` is gone. Folders of the same name in both become one as well. */
async function pour(store: FolderStore, at: Places, from: string, to: string) {
  for (const book of at.books.filter((b) => b.folderId === from)) {
    await store.shelve(book.id, to)
    book.folderId = to
  }
  for (const child of childFolders(at.folders, from)) await put(store, at, child, to)
  await store.remove(from)
  at.folders = at.folders.filter((f) => f.id !== from)
}

async function put(store: FolderStore, at: Places, folder: Folder, into: string | null) {
  const same = childFolders(at.folders, into).find((f) => f.id !== folder.id && sameName(f.name, folder.name))
  if (same) return pour(store, at, folder.id, same.id)
  await store.move(folder.id, into)
  folder.parentId = into
}

/** Move folders into another, where one of the same name takes in what comes. */
export async function moveFolders(store: FolderStore, now: Places, ids: string[], into: string | null) {
  const at = copyOf(now)
  for (const id of ids) {
    const folder = at.folders.find((f) => f.id === id)
    if (folder) await put(store, at, folder, into)
  }
}

/** Make the folders, which are beside each other, into the first of them, called `name`. */
export async function mergeFolders(store: FolderStore, now: Places, ids: string[], name: string) {
  const at = copyOf(now)
  const [first, ...rest] = ids
  for (const id of rest) await pour(store, at, id, first!)
  if (at.folders.find((f) => f.id === first)?.name !== name) await store.rename(first!, name)
}

/** Delete folders with all the folders in them: the deepest first, so that nothing moves up from them meanwhile. */
export async function removeTrees(store: FolderStore, folders: Folder[], ids: string[]) {
  const all = new Set(ids.flatMap((id) => [...subtree(folders, id)]))
  const deepest = flatten(folders).filter(({ folder }) => all.has(folder.id)).sort((a, b) => b.depth - a.depth)
  for (const { folder } of deepest) await store.remove(folder.id)
}

/**
 * Put the folders, and the books in them, back to where they were `before`. A folder made since stays. A deleted one is
 * made anew: what each of those is called by now is returned.
 */
export async function putBack(store: FolderStore, before: Places, now: Places): Promise<Map<string, string>> {
  const at = copyOf(now)
  const anew = new Map<string, string>()
  const idNow = (id: string | null) => (id === null ? null : (anew.get(id) ?? id))
  const names: { id: string; name: string }[] = []

  // From the top down: a folder's place is there before the folder.
  for (const { folder } of flatten(before.folders)) {
    const parent = idNow(folder.parentId)
    let here = at.folders.find((f) => f.id === folder.id)
    // What is still in its place, and goes back later, may have its name.
    const taken = (name: string) => at.folders.some((f) => f !== here && f.parentId === parent && sameName(f.name, name))
    let name = here?.parentId === parent ? here.name : folder.name
    for (let n = 2; here?.parentId !== parent && taken(name); n++) name = `${folder.name.slice(0, MAX_FOLDER_NAME - 4)} ${n}`
    if (!here) {
      const { id } = await store.create(name, parent)
      anew.set(folder.id, id)
      at.folders.push((here = { id, name, parentId: parent }))
    } else if (here.parentId !== parent) {
      if (here.name !== name) await store.rename(here.id, name)
      await store.move(here.id, parent)
      Object.assign(here, { name, parentId: parent })
    }
    if (here.name !== folder.name) names.push({ id: here.id, name: folder.name })
  }
  // Two of the same name beside each other can come from two devices: then the second keeps its number.
  for (const { id, name } of names) await store.rename(id, name).catch(() => {})

  const was = new Map(before.books.map((b) => [b.id, b.folderId]))
  for (const book of at.books) {
    const folder = was.has(book.id) ? idNow(was.get(book.id)!) : book.folderId
    if (folder !== book.folderId) await store.shelve(book.id, folder)
  }
  return anew
}
