// npm test: articles from a link: the address typed, what came from it, and the EPUB made of it. Finding the article in a
// page needs a browser's DOM, so that part is not here.

import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'

registerHooks({ resolve: (name, context, next) => next(/^\.{1,2}\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context) })
const { addressIn, decodePage, fileName, kindOf, siteAtEnd, siteInTitle, titleWithSite, withoutSite } = await import('../src/lib/articles/link.ts')
const { makeEpub } = await import('../src/lib/articles/epub.ts')

const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const FORMATS = ['epub', 'pdf', 'txt', 'md', 'fb2']

test('the address in what was typed or pasted', () => {
  assert.equal(addressIn('  https://example.com/a?b=1#c '), 'https://example.com/a?b=1#c')
  assert.equal(addressIn('example.com/post'), 'https://example.com/post')
  assert.equal(addressIn('Read this: https://example.com/post.'), 'https://example.com/post')
  assert.equal(addressIn('(see https://example.com/post)'), 'https://example.com/post')
  assert.equal(addressIn('https://en.wikipedia.org/wiki/Dune_(novel)'), 'https://en.wikipedia.org/wiki/Dune_(novel)')
  assert.equal(addressIn('https://пример.рф/статья')?.startsWith('https://xn--'), true)
  for (const not of ['', 'hello', 'two words.com', 'file:///etc/passwd', 'javascript:alert(1)', 'me@example.com', 'C:\\books\\a.pdf']) assert.equal(addressIn(not), null, not)
})

test('a page, a book, or neither', () => {
  const page = bytes('<!-- hi -->\n<!DOCTYPE html><html><p>Text</p></html>')
  assert.equal(kindOf(page, '', 'https://a.com/x', FORMATS), 'page')
  // A "not found" page in place of the file.
  assert.equal(kindOf(page, 'application/pdf', 'https://a.com/x.pdf', FORMATS), 'page')
  assert.equal(kindOf(bytes('%PDF-1.7'), 'text/html', 'https://arxiv.org/pdf/1706.03762', FORMATS), 'pdf')
  assert.equal(kindOf(bytes(`PK\x03\x04${' '.repeat(26)}mimetypeapplication/epub+zip`), '', 'https://a.com/get?id=1', FORMATS), 'epub')
  assert.equal(kindOf(bytes('<?xml version="1.0"?><FictionBook>'), 'application/xml', 'https://a.com/b.fb2', FORMATS), 'fb2')
  assert.equal(kindOf(bytes('Call me Ishmael.'), 'text/plain; charset=utf-8', 'https://a.com/moby', FORMATS), 'txt')
  assert.equal(kindOf(bytes('\x89PNG'), 'image/png', 'https://a.com/a.png', FORMATS), null)
  assert.equal(fileName('https://a.com/books/Moby%20Dick.pdf?dl=1', 'pdf'), 'Moby Dick.pdf')
  assert.equal(fileName('https://a.com/', 'pdf'), 'a.com.pdf')
})

test('a page is read in its own encoding', () => {
  const cyrillic = Uint8Array.of(0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2)
  const said = bytes('<meta charset="windows-1251">')
  assert.equal(decodePage(cyrillic, 'text/html; charset=windows-1251'), 'Привет')
  assert.ok(decodePage(Uint8Array.of(...said, ...cyrillic), 'text/html').endsWith('Привет'))
  // It says one thing and is another.
  assert.equal(decodePage(new TextEncoder().encode('Привет'), 'text/html; charset=iso-8859-1'), 'Привет')
  assert.equal(decodePage(bytes('caf\xe9'), ''), 'café')
  assert.equal(decodePage(bytes('ok'), 'text/html; charset=nonsense'), 'ok')
})

const article = (more = {}) => ({
  title: 'Cats & <Dogs>', heading: 'Cats', author: 'A. Writer', site: 'The "Site"', published: '2026-01-31', about: 'Site: A & B\n\nAbout', url: 'https://www.example.com/a?b=1&c=2', lang: 'en', rtl: false,
  body: '<p>Text\u0000</p>', headings: [], pictures: [], cover: null, ...more,
})
const open = (a) => Object.fromEntries(Object.entries(unzipSync(makeEpub(a))).map(([name, b]) => [name, /\.(jpg|png)$/.test(name) ? b : strFromU8(b)]))

test('the book of an article', () => {
  const cover = { file: 'p2.png', mime: 'image/png', bytes: Uint8Array.of(2) }
  const made = makeEpub(article())
  // Readers know an EPUB by what is written at its start.
  assert.equal(strFromU8(made.subarray(30, 58)), 'mimetypeapplication/epub+zip')
  const files = open(article({
    pictures: [{ file: 'p1.jpg', mime: 'image/jpeg', bytes: Uint8Array.of(1) }], cover,
    headings: [{ id: 'a', text: 'One', level: 2 }, { id: 'b', text: 'Within', level: 3 }, { id: 'c', text: 'Two & more', level: 2 }],
  }))
  assert.match(files['book.opf'], /<dc:title>Cats &amp; &lt;Dogs&gt;<\/dc:title>/)
  assert.match(files['book.opf'], /<dc:description>&lt;p&gt;Site: A &amp;amp; B&lt;\/p&gt;&lt;p&gt;About&lt;\/p&gt;<\/dc:description>/)
  assert.match(files['book.opf'], /<dc:creator>A\. Writer<\/dc:creator>/)
  assert.match(files['book.opf'], /href="p2\.png" media-type="image\/png" properties="cover-image"/)
  assert.deepEqual([files['p1.jpg'][0], files['p2.png'][0]], [1, 2])
  assert.match(files['nav.xhtml'], /#a">One<\/a><ol><li><a href="article\.xhtml#b">Within<\/a><\/li><\/ol><\/li><li><a href="article\.xhtml#c">Two &amp; more/)
  assert.match(files['article.xhtml'], /<a href="https:\/\/www\.example\.com\/a\?b=1&amp;c=2">example\.com<\/a>/)
  assert.ok(!files['article.xhtml'].includes('\u0000'))
})

test('the website comes first in the title, once', () => {
  assert.equal(titleWithSite('Korean food', 'BBC News'), 'BBC News: Korean food')
  assert.equal(titleWithSite('Alice | Project Gutenberg', 'Project Gutenberg'), 'Project Gutenberg: Alice')
  assert.equal(titleWithSite('Wired is 30', 'Wired'), 'Wired is 30')
  assert.equal(titleWithSite('A (b) [c]', 'C++ (site)'), 'C++ (site): A (b) [c]')
  assert.equal(siteInTitle('Heat map - Wikipedia', 'Heat map'), 'Wikipedia')
  assert.equal(siteInTitle('A story | World | The Paper', 'A story'), 'The Paper')
  assert.equal(siteInTitle('A story', 'A story'), '')
})

test('a heading does not end with the website', () => {
  assert.equal(withoutSite('“Houston, We’ve Had a Problem” - NASA', 'NASA'), '“Houston, We’ve Had a Problem”')
  assert.equal(withoutSite('A story | The Paper', 'the paper'), 'A story')
  assert.equal(withoutSite('The anti-NASA', 'NASA'), 'The anti-NASA')
  assert.equal(withoutSite('NASA', 'NASA'), 'NASA')
  assert.equal(withoutSite('A story', ''), 'A story')
  assert.equal(siteAtEnd('Heat map - Wikipedia', 'en.wikipedia.org'), 'Wikipedia')
  assert.equal(siteAtEnd('A story | World | The Guardian', 'theguardian.com'), 'The Guardian')
  assert.equal(siteAtEnd('Apollo - Part two', 'nasa.gov'), '')
})

test('the same article is the same book', () => {
  assert.deepEqual(makeEpub(article()), makeEpub(article()))
  const bare = open(article({ author: '', site: '', published: '', about: '', lang: 'not a language!' }))
  assert.match(bare['book.opf'], /<dc:language>und<\/dc:language>/)
  // Somebody's: the website's, if it does not say.
  assert.match(bare['book.opf'], /<dc:creator>example\.com<\/dc:creator>/)
})
