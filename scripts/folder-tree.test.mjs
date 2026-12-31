// npm test: what is done to several folders at once (src/lib/library/folderTree.ts), on a library with the same rules
// as the real one (src-tauri/src/organize.rs).
import assert from 'node:assert/strict'
import test from 'node:test'
import * as tree from '../src/lib/library/folderTree.ts'

const { MAX_DEPTH, booksWithin, childFolders, clashing, emptyFolders, fitsIn, folderPath, height, mergeFolders, moveFolders, putBack, removeTrees, subtree } = tree

/** Made of paths: 'Novels/Old/Dune.epub' is a book in a folder in a folder, 'Empty/' a folder. */
function library(...paths) {
  const at = { folders: [], books: [] }
  let next = 0
  const add = (name, parentId) => {
    const folder = { id: `f${next++}`, name, parentId }
    at.folders.push(folder)
    return folder
  }
  for (const path of paths) {
    const steps = path.split('/')
    const title = steps.pop()
    let parent = null
    for (const name of steps) parent = (childFolders(at.folders, parent).find((f) => f.name === name) ?? add(name, parent)).id
    if (title) at.books.push({ id: title, folderId: parent })
  }
  const find = (id) => at.folders.find((f) => f.id === id) ?? assert.fail(`no folder ${id}`)
  const free = (name, parent, except) =>
    assert.ok(!childFolders(at.folders, parent).some((f) => f.id !== except && f.name.toLowerCase() === name.toLowerCase()), `two ${name}`)
  const store = {
    async create(name, parent) {
      if (parent) find(parent)
      assert.ok(folderPath(at.folders, parent).length < MAX_DEPTH)
      free(name, parent)
      return add(name, parent)
    },
    async rename(id, name) {
      free(name, find(id).parentId, id)
      find(id).name = name
    },
    async move(id, parent) {
      assert.ok(fitsIn(at.folders, id, parent), 'does not fit')
      free(find(id).name, parent, id)
      find(id).parentId = parent
    },
    async remove(id) {
      const { parentId } = find(id)
      for (const f of childFolders(at.folders, id)) f.parentId = parentId
      for (const b of at.books) if (b.folderId === id) b.folderId = parentId
      at.folders = at.folders.filter((f) => f.id !== id)
    },
    async shelve(book, folder) {
      if (folder) find(folder)
      at.books.find((b) => b.id === book).folderId = folder
    },
  }
  const id = (path) => path.split('/').reduce((parent, name) => (childFolders(at.folders, parent).find((f) => f.name === name) ?? assert.fail(`no ${path}`)).id, null)
  const pathOf = (folder) => folderPath(at.folders, folder).map((f) => `${f.name}/`).join('')
  const paths_ = () => [...at.books.map((b) => pathOf(b.folderId) + b.id), ...at.folders.filter((f) => !childFolders(at.folders, f.id).length && !at.books.some((b) => b.folderId === f.id)).map((f) => pathOf(f.id))].sort()
  return { at, store, id, ids: (...list) => list.map(id), paths: paths_, copy: () => structuredClone(at) }
}

/** Do it, see how it is then, and undo it. */
async function check(lib, change, expected) {
  const [was, before] = [lib.paths(), lib.copy()]
  await change()
  assert.deepEqual(lib.paths(), [...expected].sort())
  await putBack(lib.store, before, lib.at)
  assert.deepEqual(lib.paths(), was)
}

test('several folders move together', async () => {
  const lib = library('A/1', 'B/C/2', 'Into/3')
  await check(lib, () => moveFolders(lib.store, lib.at, lib.ids('A', 'B'), lib.id('Into')), ['Into/A/1', 'Into/B/C/2', 'Into/3'])
})

test('folders of the same name become one, and so do those in them', async () => {
  const lib = library('New/Novels/1', 'New/Novels/Old/2', 'New/Novels/Odd/3', 'novels/4', 'novels/old/5')
  assert.deepEqual(clashing(lib.at.folders, lib.ids('New/Novels'), null).map((f) => f.name), ['Novels'])
  await check(lib, () => moveFolders(lib.store, lib.at, lib.ids('New/Novels'), null), ['New/', 'novels/1', 'novels/old/2', 'novels/Odd/3', 'novels/4', 'novels/old/5'])
})

test('two of the same name from different places meet where they go', () => {
  const folders = [
    { id: 'a', name: 'X', parentId: 'p' }, { id: 'b', name: 'x', parentId: 'q' }, { id: 'c', name: 'Y', parentId: 'q' },
    { id: 'p', name: 'P', parentId: null }, { id: 'q', name: 'Q', parentId: null },
  ]
  assert.deepEqual(clashing(folders, ['a', 'b', 'c'], null).map((f) => f.id), ['b'])
  // Where they are already, they do not meet themselves.
  assert.deepEqual(clashing(folders, ['a'], 'p'), [])
})

test('folders merge into the first, under a name of any of them', async () => {
  const lib = library('A/1', 'B/2', 'B/In/3', 'C/In/4')
  await check(lib, () => mergeFolders(lib.store, lib.at, lib.ids('A', 'B', 'C'), 'C'), ['C/1', 'C/2', 'C/In/3', 'C/In/4'])
})

test('deleted folders take the ones in them along, and come back', async () => {
  const lib = library('A/B/C/', 'A/D/', 'E/', 'F/1')
  await check(lib, () => removeTrees(lib.store, lib.at.folders, lib.ids('A', 'E')), ['F/1'])
})

test('a folder deleted by itself comes back over what moved up from it', async () => {
  // The inner “Old” has the outer one's name, and is in its place meanwhile.
  const lib = library('Old/Old/1', 'Old/Old/Deep/2', 'Old/3')
  await check(lib, () => lib.store.remove(lib.id('Old')), ['Old/1', 'Old/Deep/2', '3'])
})

test('undoing leaves alone what was made since', async () => {
  const lib = library('A/1', 'B/2')
  const before = lib.copy()
  await moveFolders(lib.store, lib.at, lib.ids('A'), lib.id('B'))
  await lib.store.create('Since', null)
  lib.at.books.push({ id: 'new', folderId: lib.id('Since') })
  await putBack(lib.store, before, lib.at)
  assert.deepEqual(lib.paths(), ['A/1', 'B/2', 'Since/new'])
})

test('a deleted folder is known by a new id', async () => {
  const lib = library('A/1')
  const [before, old] = [lib.copy(), lib.id('A')]
  await lib.store.remove(old)
  const anew = await putBack(lib.store, before, lib.at)
  assert.deepEqual([...anew], [[old, lib.id('A')]])
})

test('what fits where', () => {
  const lib = library('A/B/', 'C/D/', 'E/')
  const [a, d, e] = lib.ids('A', 'C/D', 'E')
  assert.equal(height(lib.at.folders, a), 2)
  assert.equal(fitsIn(lib.at.folders, a, lib.id('C')), true)
  assert.equal(fitsIn(lib.at.folders, a, d), false)
  assert.equal(fitsIn(lib.at.folders, e, d), true)
  assert.equal(fitsIn(lib.at.folders, a, lib.id('A/B')), false)
  assert.equal(fitsIn(lib.at.folders, a, a), false)
  assert.equal(fitsIn(lib.at.folders, d, null), true)
})

test('empty folders are those with no book anywhere inside', () => {
  const lib = library('A/B/1', 'A/C/', 'D/E/', '2')
  assert.deepEqual(emptyFolders(lib.at.folders, lib.at.books).map((f) => f.name), ['C', 'D', 'E'])
  assert.equal(booksWithin(lib.at.books, lib.at.folders, lib.id('A')).length, 1)
  assert.equal(subtree(lib.at.folders, lib.id('A')).size, 3)
})
