import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FILE, playNotes, sections } from './changelog.mjs'

test('playNotes keeps all bullets when a release fits within 500 characters', () => {
  const md = `## 0.19.0 — 2026-12-26

### New

- Notes take **Markdown** and \`$x^2$\` math, shown formatted as you type.
- Read [the guide](https://readaheadnow.com/) for more.

### Fixed

- The web version asks before closing a tab.
`
  const out = playNotes(md, '0.19.0')
  assert.equal(
    out,
    [
      '• Notes take Markdown and $x^2$ math, shown formatted as you type.',
      '• Read the guide for more.',
      '• Fixed: The web version asks before closing a tab.',
    ].join('\n'),
  )
  assert.ok(out.length <= 500)
})

test('playNotes fits every real version in CHANGELOG.md within 500 characters', () => {
  const md = readFileSync(FILE, 'utf8')
  const versions = sections(md).filter((s) => s.version && s.body)
  assert.ok(versions.length > 0)
  for (const s of versions) {
    const out = playNotes(md, s.version)
    assert.ok(out.length > 0, `${s.version} should not be empty`)
    assert.ok(out.length <= 500, `${s.version} exceeded 500 chars (${out.length})`)
  }
})

test('playNotes truncates a single oversized bullet cleanly', () => {
  const md = `## 1.0.0 — 2026-12-30

### New

- ${'word '.repeat(150).trim()}
`
  const out = playNotes(md, '1.0.0')
  assert.ok(out.length <= 500)
  assert.ok(out.endsWith('…'))
})
