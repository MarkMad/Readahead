// npm test: RTF files as HTML (src/lib/formats/rtf.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { readRtf } from '../src/lib/formats/rtf.ts'

const pictures = []
function read(rtf) {
  pictures.length = 0
  return readRtf(typeof rtf === 'string' ? Uint8Array.from(rtf, (c) => c.charCodeAt(0)) : rtf, (type, data) => {
    pictures.push({ type, data: [...data] })
    return `pic:${pictures.length}`
  })
}
const html = (rtf) => read(rtf).html

test('words, bold, italic and what a group takes over', () => {
  assert.equal(html(String.raw`{\rtf1\ansi Plain {\b bold {\i both} bold} \i slanted\i0  end.\par}`), '<p>Plain <b>bold </b><b><i>both</i></b><b> bold</b> <i>slanted</i> end.</p>')
  assert.equal(html(String.raw`{\rtf1 H{\sub 2}O, x{\super 2}, {\ul under}, {\strike gone}\par}`), '<p>H<sub>2</sub>O, x<sup>2</sup>, <u>under</u>, <s>gone</s></p>')
  assert.equal(html(String.raw`{\rtf1 {\b bold\plain  plain}{\caps loud}{\v hidden}{\deleted old}\par}`), '<p><b>bold</b> plainLOUD</p>')
})

test('markup in the file stays text', () => {
  assert.equal(html(String.raw`{\rtf1 <script>"x" & \{y\} \\\par}`), '<p>&lt;script&gt;&quot;x&quot; &amp; {y} \\</p>')
  assert.ok(!html(String.raw`{\rtf1{\field{\*\fldinst HYPERLINK "javascript:alert(1)"}{\fldrslt here}}\par}`).includes('javascript'))
  assert.equal(html(String.raw`{\rtf1{\*\bkmkstart a" onclick="x}t\par}`), '<p><a id="bk-a-22--20-onclick-3d--22-x"></a>t</p>')
})

test('letters of other alphabets', () => {
  // By the font, by the file, and as Unicode with a stand-in to pass over.
  assert.equal(html(String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0\fcharset0 Arial;}{\f1\fcharset204 Arial Cyr;}}\f1\'cf\'f0\'e8\'e2\'e5\'f2\f0 , caf\'e9\par}`), '<p>Привет, café</p>')
  assert.equal(html(String.raw`{\rtf1\ansi\ansicpg1251{\fonttbl{\f0\fcharset0 Arial;}}\f0\'cf\'f0\'e8\'e2\'e5\'f2\par}`), '<p>Привет</p>')
  assert.equal(html(String.raw`{\rtf1\ansi\ansicpg1251{\fonttbl{\f0\fcharset204 A;}{\f1\fcharset0 A;}}\f0\'e9\f1\'e9\par}`), '<p>йé</p>')
  assert.equal(html(String.raw`{\rtf1\uc1\u1055?\u1088\'3f\uc0\u1080\u1074{\uc2\u1077??}\u1090\par}`), '<p>Привет</p>')
  assert.equal(html(String.raw`{\rtf1\ansicpg932{\fonttbl{\f0\fcharset128 M;}}\f0\'93\'fa\'96\'7b\par}`), '<p>日本</p>')
  assert.equal(html(String.raw`{\rtf1\uc1\u-10179?\u-8704?\par}`), '<p>😀</p>')
  assert.equal(html(String.raw`{\rtf1\ldblquote Yes\rdblquote\emdash it\rquote s 5\~km\par}`), '<p>“Yes”—it’s 5\u00a0km</p>')
})

test('paragraphs: alignment, indents and empty lines', () => {
  assert.equal(html(String.raw`{\rtf1\pard\qc middle\par\pard plain\par}`), '<p style="text-align:center">middle</p>\n<p>plain</p>')
  assert.equal(
    html(String.raw`{\rtf1\pard\fi360 one\par two\par\par three\par}`),
    '<p style="text-indent:1.5em;margin-top:0em;margin-bottom:0">one</p>\n<p style="text-indent:1.5em;margin-top:0em;margin-bottom:0">two</p>\n<p style="text-indent:1.5em;margin-top:1em;margin-bottom:0">three</p>',
  )
  assert.equal(html('{\\rtf1 split\r\n over lines\\line next\\\nnew}'), '<p>split over lines<br>next</p>\n<p>new</p>')
})

test('headings, by the name or the level of their style', () => {
  const head = String.raw`{\rtf1{\stylesheet{\s0 Normal;}{\s1\b heading 1;}{\s2\outlinelevel1 Kapitel;}{\*\cs3 heading 3;}{\s4 Title;}}`
  assert.equal(html(head + String.raw`\pard\s4 Dune\par\pard\s1\b One\b0\par\pard\s2 Two\par\pard\s3 text\par\pard\outlinelevel2 Three\par}`), '<h1>Dune</h1>\n<h1>One</h1>\n<h2>Two</h2>\n<p>text</p>\n<h3>Three</h3>')
})

test('what is not text is left out', () => {
  const book = read(String.raw`{\rtf1{\colortbl;\red0;}{\info{\title My \'e9tude}{\author A. B.}{\operator nobody}}{\*\generator Riched20;}{\header top}{\*\unknown {\b x} y}text{\footer bottom}\par}`)
  assert.deepEqual(book, { html: '<p>text</p>', title: 'My étude', author: 'A. B.' })
})

test('tables and lists', () => {
  assert.equal(
    html(String.raw`{\rtf1 before\par\trowd\cellx100\cellx200\pard\intbl a\cell b\par c\cell\row\trowd\pard\intbl d\cell\cell\row\pard after\par}`),
    '<p>before</p>\n<table><tr><td>a</td><td><p>b</p><p>c</p></td></tr><tr><td>d</td><td></td></tr></table>\n<p>after</p>',
  )
  assert.equal(
    html(String.raw`{\rtf1{\fonttbl{\f0\fcharset0 A;}{\f3\fcharset2 Symbol;}}{\listtext\pard\plain\f3\'b7\tab}\pard\fi-360\li720 item\par}`),
    '<p style="margin-left:3em;text-indent:-1.5em">•\u2003item</p>',
  )
})

test('pictures, written in letters or as they are, and only those that can be shown', () => {
  assert.equal(html(String.raw`{\rtf1{\*\shppict{\pict\pngblip\picwgoal1500 8950` + '\n' + String.raw`4e47}}{\nonshppict{\pict\wmetafile8 0100}}\par}`), '<p><img src="pic:1" alt="" style="width:100px;height:auto"></p>')
  assert.deepEqual(pictures, [{ type: 'image/png', data: [0x89, 0x50, 0x4e, 0x47] }])
  assert.equal(html('{\\rtf1{\\pict\\jpegblip\\bin4 \xff\xd8}{}after\\par}'), '<p><img src="pic:1" alt="">after</p>')
  assert.deepEqual(pictures[0].data, [0xff, 0xd8, 0x7d, 0x7b])
  assert.equal(html(String.raw`{\rtf1{\pict\emfblip 0100}only words\par}`), '<p>only words</p>')
})

test('links, bookmarks and footnotes', () => {
  assert.equal(html(String.raw`{\rtf1 See {\field{\*\fldinst{HYPERLINK "https://a.b/?x=1&y=2"}}{\fldrslt{\ul here}}} now\par}`), '<p>See <a href="https://a.b/?x=1&amp;y=2">here</a> now</p>')
  assert.equal(html(String.raw`{\rtf1{\field{\*\fldinst HYPERLINK \\l "_Toc1"}{\fldrslt One}}\par{\*\bkmkstart _Toc1}One{\*\bkmkend _Toc1}\par}`), '<p><a href="#bk--5f-Toc1">One</a></p>\n<p><a id="bk--5f-Toc1"></a>One</p>')
  assert.equal(
    html(String.raw`{\rtf1 Word{\super\chftn{\footnote\pard\plain{\super\chftn} The note.}} goes on.\par}`),
    '<p>Word<a href="#note-1"><sup>1</sup></a> goes on.</p>\n<hr>\n<p id="note-1">1. The note.</p>',
  )
})

test('a file that breaks off, or has too many braces, still opens', () => {
  assert.equal(html(String.raw`{\rtf1 {\b half`), '<p><b>half</b></p>')
  assert.equal(html(String.raw`{\rtf1 all}} more`), '<p>all</p>')
  assert.equal(html(''), '')
})
