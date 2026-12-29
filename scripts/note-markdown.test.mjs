// npm test: what counts as math in a note, and a note as it goes into a Markdown export (src/lib/notes/syntax.ts).

import assert from 'node:assert/strict'
import test from 'node:test'
import { BLOCK_MATH, DISPLAY_MATH, INLINE_MATH, forMarkdownExport, mayBeMarkdown } from '../src/lib/notes/syntax.ts'

const inline = (s) => INLINE_MATH.exec(s)?.[1] ?? null

test('math between single dollars', () => {
  assert.equal(inline('$x$ and so on'), 'x')
  assert.equal(inline('$a_b + c^2$'), 'a_b + c^2')
  assert.equal(inline(String.raw`$\$5$`), String.raw`\$5`)
  assert.equal(inline('$[x]>0$.'), '[x]>0')
})

test('money stays money', () => {
  for (const s of ['$5 and $10', '$ x$', '$x $', '$5$10', '$$', '$a\nb$']) assert.equal(inline(s), null, s)
})

test('math of its own', () => {
  assert.equal(DISPLAY_MATH.exec('$$x+1$$ here')[1], 'x+1')
  assert.equal(BLOCK_MATH.exec('$$\n\\sum_i i\n$$')[1].trim(), '\\sum_i i')
  assert.equal(BLOCK_MATH.exec('$$x$$\nwords')[1], 'x')
  // Two on a line are two formulas in a line, and one left open takes no more than its paragraph.
  assert.equal(BLOCK_MATH.exec('$$a$$ and $$b$$'), null)
  assert.equal(BLOCK_MATH.exec('$$\nx\n\nwords $$'), null)
})

test('a plain note needs no renderer', () => {
  for (const s of ['Just words.', 'Two\nlines, one question?', 'Chapter 12: "so it goes"']) assert.equal(mayBeMarkdown(s), false, s)
  for (const s of ['**bold**', '$x$', '# Head', '- item', '1. one', 'see https://example.com', 'a `b`']) assert.equal(mayBeMarkdown(s), true, s)
})

test('export: headings go below the one over the note', () => {
  assert.equal(forMarkdownExport('# A\n## B\nwords', 3), '#### A\n##### B\nwords')
  assert.equal(forMarkdownExport('###### deep', 4), '###### deep')
  assert.equal(forMarkdownExport('Title\n===\nSub\n---', 3), '#### Title\n##### Sub')
})

test('export: what is left open is closed', () => {
  assert.equal(forMarkdownExport('```js\ncode', 3), '```js\ncode\n```')
  assert.equal(forMarkdownExport('~~~~\n```\n', 3), '~~~~\n```\n\n~~~~')
  assert.equal(forMarkdownExport('$$\nx', 3), '$$\nx\n$$')
  assert.equal(forMarkdownExport('$$x$$', 3), '$$x$$')
})

test('export: HTML and script links are made harmless, code and math are left alone', () => {
  assert.equal(forMarkdownExport('<script>alert(1)</script>', 3), '\\<script>alert(1)\\</script>')
  assert.equal(forMarkdownExport('<img src=x onerror=a()> <!-- c', 3), '\\<img src=x onerror=a()> \\<!-- c')
  assert.equal(forMarkdownExport('[a](javascript:alert(1)) [b](https://x.org)', 3), '[a](#alert(1)) [b](https://x.org)')
  assert.equal(forMarkdownExport('[r]: data:text/html,x', 3), '[r]: #text/html,x')
  assert.equal(forMarkdownExport('a < b, <https://x.org>, `<b>`, $a<b$', 3), 'a < b, <https://x.org>, `<b>`, $a<b$')
  assert.equal(forMarkdownExport('```\n<script>\n```', 3), '```\n<script>\n```')
})
