// Folders and tags (src-tauri/src/organize.rs): a book is in at most one folder and has any number of tags. Nothing is
// dropped right away: a deleted folder and a removed tag stay as marked rows, each with the time it changed, so syncing
// can tell which device had the last word. The stored parents are never shown directly: `Tree` turns them into a
// hierarchy that is always valid (no loops, nothing deeper than MAX_DEPTH).

import type { Handler } from './context'
import type { Db } from './db'

export const MAX_DEPTH = 3
const MAX_FOLDER_NAME = 60
const MAX_TAG_NAME = 30

const now = () => Date.now()

export interface Folder {
  id: string
  name: string
  /** null at the top level. */
  parentId: string | null
  /** Custom shelf position chosen by the reader; null if never placed. */
  sortOrder: number | null
}

interface OrderEntry {
  id: string
  sortOrder: number
}

interface FolderRow {
  name: string
  parentId: string | null
  deleted: boolean
  sortOrder: number | null
}

export class Tree {
  private rows = new Map<string, FolderRow>()
  /** Every folder that exists, with its parent and depth (1 is the top level). */
  private placed = new Map<string, { parent: string | null; depth: number }>()

  static load(db: Db): Tree {
    const tree = new Tree()
    for (const r of db.all<{ id: string; name: string; parent_id: string | null; deleted: number; sort_order: number | null }>(
      'SELECT id, name, parent_id, deleted, sort_order FROM folders',
    )) {
      tree.rows.set(r.id, { name: r.name, parentId: r.parent_id, deleted: r.deleted !== 0, sortOrder: r.sort_order ?? null })
    }
    for (const [id, row] of tree.rows) if (!row.deleted) tree.place(id, new Set())
    return tree
  }

  /** The folder itself if it exists, else the closest one above it that does. */
  resolve(id: string | null): string | null {
    const seen = new Set<string>()
    while (id !== null && !seen.has(id)) {
      seen.add(id)
      const row = this.rows.get(id)
      if (!row) return null
      if (!row.deleted) return id
      id = row.parentId
    }
    return null
  }

  private place(id: string, visiting: Set<string>): number {
    const known = this.placed.get(id)
    if (known) return known.depth
    visiting.add(id)
    let parent = this.resolve(this.rows.get(id)!.parentId)
    if (parent !== null && visiting.has(parent)) parent = null
    let placement: { parent: string | null; depth: number }
    if (parent === null) {
      placement = { parent: null, depth: 1 }
    } else {
      const depth = this.place(parent, visiting)
      // Too deep: sit next to the would-be parent instead of under it.
      placement = depth >= MAX_DEPTH ? { parent: this.placed.get(parent)!.parent, depth } : { parent, depth: depth + 1 }
    }
    this.placed.set(id, placement)
    return placement.depth
  }

  parent(id: string): string | null {
    return this.placed.get(id)?.parent ?? null
  }

  depth(id: string): number {
    return this.placed.get(id)?.depth ?? 0
  }

  children(parent: string | null): string[] {
    return [...this.placed].filter(([, p]) => p.parent === parent).map(([id]) => id)
  }

  /** How many levels the folder and everything in it take up. */
  height(id: string): number {
    return 1 + Math.max(0, ...this.children(id).map((c) => this.height(c)))
  }

  isWithin(id: string, ancestor: string): boolean {
    let at: string | null = id
    while (at !== null) {
      if (at === ancestor) return true
      at = this.parent(at)
    }
    return false
  }

  require(id: string) {
    if (!this.placed.has(id)) throw new Error('That folder no longer exists')
  }

  nameOf(id: string): string {
    return this.rows.get(id)!.name
  }

  checkNameFree(parent: string | null, name: string, except: string | null) {
    const wanted = name.toLowerCase()
    if (this.children(parent).some((c) => c !== except && this.rows.get(c)!.name.toLowerCase() === wanted)) {
      throw new Error(`There is already a folder called “${name}” here`)
    }
  }

  list(): Folder[] {
    return [...this.placed]
      .map(([id, p]) => {
        const row = this.rows.get(id)!
        return { id, name: row.name, parentId: p.parent, sortOrder: row.sortOrder }
      })
      .sort((a, b) => {
        const [x, y] = [a.name.toLowerCase(), b.name.toLowerCase()]
        return x !== y ? (x < y ? -1 : 1) : a.id < b.id ? -1 : 1
      })
  }
}

/** Trim and collapse the spaces of a name typed by the user. */
function clean(name: string, max: number): string {
  const cleaned = name.split(/\s+/).filter(Boolean).join(' ')
  if (!cleaned) throw new Error('Enter a name')
  if ([...cleaned].length > max) throw new Error(`Names can be up to ${max} characters`)
  return cleaned
}

// A change time that is later than the one it replaces, even if that came from a device with a faster clock.
const NEWER = 'MAX(?1, updated_at + 1)'

function create(db: Db, rawName: string, parent: string | null): Folder {
  const name = clean(rawName, MAX_FOLDER_NAME)
  const tree = Tree.load(db)
  if (parent !== null) {
    tree.require(parent)
    if (tree.depth(parent) >= MAX_DEPTH) throw new Error(`Folders can only go ${MAX_DEPTH} levels deep`)
  }
  tree.checkNameFree(parent, name, null)
  const id = crypto.randomUUID().replaceAll('-', '')
  db.run('INSERT INTO folders (id, name, parent_id, updated_at) VALUES (?1, ?2, ?3, ?4)', id, name, parent, now())
  return { id, name, parentId: parent, sortOrder: null }
}

function rename(db: Db, id: string, rawName: string) {
  const name = clean(rawName, MAX_FOLDER_NAME)
  const tree = Tree.load(db)
  tree.require(id)
  tree.checkNameFree(tree.parent(id), name, id)
  db.run(`UPDATE folders SET name = ?3, updated_at = ${NEWER} WHERE id = ?2`, now(), id, name)
}

function setParent(db: Db, id: string, parent: string | null) {
  db.run(`UPDATE folders SET parent_id = ?3, updated_at = ${NEWER} WHERE id = ?2`, now(), id, parent)
}

function moveTo(db: Db, id: string, parent: string | null) {
  const tree = Tree.load(db)
  tree.require(id)
  if (parent !== null) {
    tree.require(parent)
    if (tree.isWithin(parent, id)) throw new Error('A folder cannot be moved into itself')
    if (tree.depth(parent) + tree.height(id) > MAX_DEPTH) throw new Error(`Folders can only go ${MAX_DEPTH} levels deep`)
  }
  tree.checkNameFree(parent, tree.nameOf(id), id)
  setParent(db, id, parent)
}

function setFolderOf(db: Db, bookId: string, folder: string | null) {
  db.run('UPDATE books SET folder_id = ?2, folder_at = MAX(?3, folder_at + 1) WHERE id = ?1', bookId, folder, now())
}

/** Delete a folder. Its books and subfolders move up to where it was; no book is deleted. */
function remove(db: Db, id: string) {
  db.tx(() => {
    const tree = Tree.load(db)
    tree.require(id)
    const parent = tree.parent(id)
    for (const child of tree.children(id)) setParent(db, child, parent)
    for (const { id: book, folder_id } of db.all<{ id: string; folder_id: string }>('SELECT id, folder_id FROM books WHERE folder_id IS NOT NULL')) {
      if (tree.resolve(folder_id) === id) setFolderOf(db, book, parent)
    }
    // The parent is kept: a book another device puts in this folder meanwhile ends up there.
    db.run(`UPDATE folders SET deleted = 1, parent_id = ?3, updated_at = ${NEWER} WHERE id = ?2`, now(), id, parent)
  })
}

/** Make `tags` the book's tags. Tags that differ only in capitals are the same tag. */
function setTagsOf(db: Db, bookId: string, tags: string[]) {
  const wanted = new Map<string, string>()
  for (const tag of tags) {
    const name = clean(tag, MAX_TAG_NAME)
    if (!wanted.has(name.toLowerCase())) wanted.set(name.toLowerCase(), name)
  }
  db.tx(() => {
    const have = db.all<{ key: string }>('SELECT key FROM book_tags WHERE book_id = ?1 AND removed = 0', bookId).map((r) => r.key)
    for (const key of have.filter((k) => !wanted.has(k))) {
      db.run(`UPDATE book_tags SET removed = 1, updated_at = ${NEWER} WHERE book_id = ?2 AND key = ?3`, now(), bookId, key)
    }
    for (const [key, name] of [...wanted].filter(([k]) => !have.includes(k))) {
      // Spell it the way other books already do.
      const existing = db.one<{ name: string }>('SELECT name FROM book_tags WHERE key = ?1 AND removed = 0 ORDER BY updated_at LIMIT 1', key)
      db.run(
        `INSERT INTO book_tags (book_id, key, name, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(book_id, key) DO UPDATE SET
             name = excluded.name, removed = 0, updated_at = MAX(excluded.updated_at, updated_at + 1)`,
        bookId, key, existing?.name ?? name, now(),
      )
    }
  })
}

/** The tags of every book that has some, in alphabetical order. */
export function allTags(db: Db): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const r of db.all<{ book_id: string; name: string }>('SELECT book_id, name FROM book_tags WHERE removed = 0 ORDER BY key')) {
    out.set(r.book_id, [...(out.get(r.book_id) ?? []), r.name])
  }
  return out
}

function setOrder(db: Db, table: 'books' | 'folders', entries: OrderEntry[]) {
  if (!entries.length) return
  const at = now()
  const sql =
    table === 'books'
      ? 'UPDATE books SET sort_order = ?2, sort_at = MAX(?3, sort_at + 1) WHERE id = ?1'
      : 'UPDATE folders SET sort_order = ?2, sort_at = MAX(?3, sort_at + 1) WHERE id = ?1 AND deleted = 0'
  db.tx(() => {
    for (const entry of entries) {
      if (!Number.isFinite(entry.sortOrder)) throw new Error('Invalid sort order')
      const order = entry.sortOrder === 0 ? 0 : entry.sortOrder
      db.run(sql, entry.id, order, at)
    }
  })
}

const commands: Record<string, Handler> = {
  list_folders: (c) => Tree.load(c.db).list(),
  create_folder: (c, { name, parentId }: { name: string; parentId?: string | null }) => create(c.db, name, parentId ?? null),
  rename_folder: (c, { id, name }: { id: string; name: string }) => rename(c.db, id, name),
  move_folder: (c, { id, parentId }: { id: string; parentId?: string | null }) => moveTo(c.db, id, parentId ?? null),
  delete_folder: (c, { id }: { id: string }) => remove(c.db, id),

  set_book_folder(c, { bookId, folderId }: { bookId: string; folderId?: string | null }) {
    if (folderId) Tree.load(c.db).require(folderId)
    setFolderOf(c.db, bookId, folderId ?? null)
  },

  /** Mark a book read or unread; null leaves it to how far the reader got. */
  set_book_read(c, { bookId, read }: { bookId: string; read?: boolean | null }) {
    c.db.run('UPDATE books SET read = ?2, read_at = MAX(?3, read_at + 1) WHERE id = ?1', bookId, read ?? null, now())
  },

  set_books_order: (c, { entries }: { entries: OrderEntry[] }) => setOrder(c.db, 'books', entries),
  set_folders_order: (c, { entries }: { entries: OrderEntry[] }) => setOrder(c.db, 'folders', entries),

  get_rules(c) {
    const rules = c.db.one<{ value: string }>("SELECT value FROM meta WHERE key = 'rules.json'")?.value ?? '[]'
    const updatedAt = Number(c.db.one<{ value: string }>("SELECT value FROM meta WHERE key = 'rules.at'")?.value ?? 0) || 0
    return { rules, updatedAt }
  },

  save_rules(c, { rules }: { rules: string }) {
    const parsed = JSON.parse(rules)
    if (!Array.isArray(parsed)) throw new Error('Rules must be a JSON array')
    const prev = Number(c.db.one<{ value: string }>("SELECT value FROM meta WHERE key = 'rules.at'")?.value ?? 0) || 0
    const at = Math.max(now(), prev + 1)
    c.db.tx(() => {
      c.db.run("INSERT INTO meta (key, value) VALUES ('rules.json', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value", rules)
      c.db.run("INSERT INTO meta (key, value) VALUES ('rules.at', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(at))
    })
    return at
  },

  set_book_tags: (c, { bookId, tags }: { bookId: string; tags: string[] }) => setTagsOf(c.db, bookId, tags),
}

export default commands
