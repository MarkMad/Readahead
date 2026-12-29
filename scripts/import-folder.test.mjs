// npm test: which files of an imported folder are taken, and the library folder each goes to
// (src/lib/library/importFolder.ts). Looking through the folder is tested in src-tauri/src/library/scan.rs.

import assert from 'node:assert/strict'
import test from 'node:test'
import { chosen, folderMaker, kindsIn, leftOut, markOf, outline, placeOf, together, tooDeep } from '../src/lib/library/importFolder.ts'

const file = (path, size = 1) => {
  const parts = path.split('/')
  return { path: `/Books/${path}`, name: parts.at(-1), dirs: parts.slice(0, -1), size }
}
const books = {
  root: '/Books',
  name: 'Books',
  more: false,
  files: ['loose.epub', 'Asimov/Foundation.EPUB', 'Asimov/Robots/I Robot.fb2', 'Asimov/Robots/Early/Short/Robbie.pdf', 'Lem/Solaris.epub', 'Lem/readme.txt'].map((p) => file(p)),
}
const as = (structure, wrap = false, without = []) => ({ structure, wrap, without })
const places = (options, levels = 3) => books.files.map((f) => placeOf(f, books, options, levels).join('/'))

test('file types are counted, and a readme among books is left out to begin with', () => {
  assert.deepEqual(kindsIn(books.files), [{ kind: 'epub', count: 3 }, { kind: 'fb2', count: 1 }, { kind: 'pdf', count: 1 }, { kind: 'text', count: 1 }])
  assert.deepEqual(leftOut(books.files), ['text', 'office'])
  assert.deepEqual(leftOut([file('a.txt'), file('b.docx')]), [])
  assert.deepEqual(chosen(books.files, as('keep', false, ['text', 'epub'])).map((f) => f.name), ['I Robot.fb2', 'Robbie.pdf'])
})

test('folders are kept, cut to the outer ones, or dropped', () => {
  assert.deepEqual(places(as('keep')), ['', 'Asimov', 'Asimov/Robots', 'Asimov/Robots/Early', 'Lem', 'Lem'])
  assert.deepEqual(places(as('top')), ['', 'Asimov', 'Asimov', 'Asimov', 'Lem', 'Lem'])
  assert.deepEqual(places(as('flat')), ['', '', '', '', '', ''])
  assert.deepEqual(places(as('flat', true)), Array(6).fill('Books'))
  assert.deepEqual(places(as('keep', true)), ['Books', 'Books/Asimov', 'Books/Asimov/Robots', 'Books/Asimov/Robots', 'Books/Lem', 'Books/Lem'])
})

test('fewer levels are left inside a library folder', () => {
  assert.deepEqual(places(as('keep'), 1), ['', 'Asimov', 'Asimov', 'Asimov', 'Lem', 'Lem'])
  assert.deepEqual(places(as('keep'), 0), ['', '', '', '', '', ''])
  assert.equal(tooDeep(books.files, books, as('keep'), 3), true)
  assert.equal(tooDeep(books.files, books, as('top'), 3), false)
})

test('the picture of what there will be', () => {
  assert.deepEqual(outline(books.files, books, as('keep'), 3), {
    loose: 1,
    folders: [
      { name: 'Asimov', depth: 0, count: 1 },
      { name: 'Robots', depth: 1, count: 1 },
      { name: 'Early', depth: 2, count: 1 },
      { name: 'Lem', depth: 0, count: 2 },
    ],
  })
})

test('a folder that is there is used again, and one is made only once', async () => {
  const made = []
  const create = async (name, parentId) => {
    const folder = { id: `new-${made.length}`, name, parentId }
    made.push(folder)
    return folder
  }
  const folderFor = folderMaker([{ id: 'a', name: 'ASIMOV', parentId: null }, { id: 'x', name: 'Lem', parentId: 'a' }], null, create)
  assert.equal(await folderFor([]), null)
  assert.equal(await folderFor(['Asimov']), 'a')
  assert.equal(await folderFor(['Lem']), 'new-0')
  assert.equal(await folderFor(['Asimov', 'Robots']), 'new-1')
  assert.equal(await folderFor(['asimov', 'robots']), 'new-1')
  assert.deepEqual(made, [{ id: 'new-0', name: 'Lem', parentId: null }, { id: 'new-1', name: 'Robots', parentId: 'a' }])
  assert.equal(await folderMaker([], 'here', create)([]), 'here')
})

test('names fit the library: no long ones, one form of the same letters', () => {
  const at = (dir) => placeOf({ ...file('x.epub'), dirs: [dir] }, books, as('keep'), 3)
  assert.equal(at('й'.normalize('NFD'))[0], 'й')
  assert.equal([...at('я'.repeat(90))[0]].length, 60)
  assert.deepEqual(at('  '), [])
})

test('several dropped folders become one, each under its own name', () => {
  const lem = { root: '/Lem', name: 'Lem', more: false, files: [file('Stories/Trurl.epub')] }
  assert.equal(together([books], []), books)
  const all = together([lem, books], [file('dune.epub')])
  assert.deepEqual([all.root, all.name, all.files.length], ['', '', 8])
  assert.deepEqual(all.files[1].dirs, ['Lem', 'Stories'])
  assert.deepEqual(placeOf(all.files[0], all, as('keep', true), 3), [])
})

test('a file is known again, until it changes or moves', () => {
  assert.equal(markOf(file('a.epub', 5)), markOf(file('a.epub', 5)))
  assert.equal(new Set([file('a.epub', 5), file('a.epub', 6), file('b.epub', 5)].map(markOf)).size, 3)
})
