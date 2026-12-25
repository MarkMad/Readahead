// npm test: what is written in the library's search (src/lib/library/searchWords.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { around, excerpt, fold, has, placesLike, read, spans } from '../src/lib/library/searchWords.ts'

const names = { in: ['dans', 'in'], for: ['pour', 'for'], places: { notes: ['notes'], bookmarks: ['signets', 'bookmarks'], text: ['texte', 'text', 'intext'] } }
const words = (text) => read(text, names)

test('plain words', () => {
  assert.deepEqual(words('  cold   lamp '), { words: 'cold lamp', asking: null, place: null })
  assert.deepEqual(words(''), { words: '', asking: null, place: null })
  assert.equal(words('Dune: Part One').words, 'Dune: Part One')
  assert.equal(words('begin: x').words, 'begin: x', 'a word that only ends in a key')
})

test('a place being written', () => {
  assert.deepEqual(words('lamp in:no'), { words: 'lamp', asking: { key: 'in', rest: 'no' }, place: null })
  assert.deepEqual(words('in:'), { words: '', asking: { key: 'in', rest: '' }, place: null })
  assert.deepEqual(words('DANS: sig').asking, { key: 'in', rest: 'sig' }, 'capitals, and a space after the colon')
  assert.deepEqual(placesLike('sig', names), ['bookmarks'])
  assert.deepEqual(placesLike('', names), ['notes', 'bookmarks', 'text'])
  assert.deepEqual(placesLike('int', names), ['text'])
})

test('a place written to its end', () => {
  assert.deepEqual(words('in:notes '), { words: '', asking: null, place: 'notes' })
  assert.deepEqual(words('old in:Signets cold lamp'), { words: 'old cold lamp', asking: null, place: 'bookmarks' })
  assert.deepEqual(words('in:nothing lamp'), { words: 'in:nothing lamp', asking: null, place: null })
})

test('a book being written: its name may have spaces', () => {
  assert.deepEqual(words('lamp for:the cold st'), { words: 'lamp', asking: { key: 'for', rest: 'the cold st' }, place: null })
  assert.deepEqual(words('pour: ').asking, { key: 'for', rest: '' })
})

test('the words around a match', () => {
  assert.deepEqual(around('The Cold lamp', 'cold'), { pre: 'The ', match: 'Cold', post: ' lamp' })
  const long = 'one two three four five six seven eight nine ten eleven twelve lamp ' + 'after '.repeat(40)
  const a = around(long, 'lamp')
  assert.ok(a.pre.startsWith('…') && a.pre.length < 45 && a.match === 'lamp' && a.post.endsWith('…'), JSON.stringify(a))
  assert.equal(around('nothing here', 'lamp').post, 'nothing here')
  assert.equal(around('İstanbul lamp', 'lamp').match, 'lamp', 'a letter that gets longer in lower case')
  assert.equal(around('x'.repeat(300) + 'lamp', 'lamp').match, 'lamp', 'one long word before it')
  assert.ok(has('A LAMP', 'lamp') && !has(null, 'lamp'))
})

test('capitals, accents and quotes make no difference, and move nothing', () => {
  for (const text of ['Étranger', 'İSTANBUL', 'Ceață și țară', 'Ёлка', 'ΟΔΟΣ', 'don’t “stop”', 'straße']) assert.equal(fold(text).length, text.length, text)
  assert.ok(has('L’Étranger', "l'etranger") && has('Ёлка', 'елка') && has('țară', 'TARA') && has('ΟΔΟΣ', 'οδος'))
  assert.ok(!has('йод', 'иод'), 'й is a letter of its own')
})

test('every place in a text', () => {
  const text = 'A cold\n   Lamp. The cold lamp, the COLD LAMP'
  assert.deepEqual(spans(text, 'cold lamp').map((p) => text.slice(p.at, p.end)), ['cold\n   Lamp', 'cold lamp', 'COLD LAMP'])
  assert.deepEqual(spans(text, '  '), [])
  assert.equal(spans('a.b axb', 'a.b').length, 1, 'signs mean themselves')
  assert.deepEqual(excerpt(text, spans(text, 'cold lamp')[0]), { pre: 'A ', match: 'cold Lamp', post: '. The cold lamp, the COLD LAMP' })
})
