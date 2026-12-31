// npm test: the zip of a backup in the web version (src/lib/backend/web/store/zipFile.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ZipReader, ZipWriter } from '../src/lib/backend/web/store/zipFile.ts'

const bytes = (text) => new TextEncoder().encode(text)
const text = (b) => new TextDecoder().decode(b)

test('what is written can be read again', async () => {
  const zip = new ZipWriter()
  zip.add('library.sqlite', bytes('again and '.repeat(1000)), true)
  zip.add('books/Война и мир [12345678].txt', bytes('Князь'))
  zip.add('empty', new Uint8Array())
  const file = zip.finish()
  assert.ok(file.size < 2000)
  const back = await ZipReader.open(file)
  assert.deepEqual(back.names(), ['library.sqlite', 'books/Война и мир [12345678].txt', 'empty'])
  assert.equal(text(await back.read('library.sqlite')), 'again and '.repeat(1000))
  assert.equal(text(await back.read('books/Война и мир [12345678].txt')), 'Князь')
  assert.equal((await back.read('empty')).length, 0)
  assert.equal(await back.read('nothing'), null)
})

test('a file that is not a zip, or only half of one, is not read', async () => {
  const zip = new ZipWriter()
  zip.add('a', bytes('some text'))
  const file = zip.finish()
  assert.equal(await ZipReader.open(file.slice(0, file.size - 30)), null)
  assert.equal(await ZipReader.open(new Blob(['PK and nothing else'])), null)
  assert.equal(await ZipReader.open(new Blob([])), null)
})
