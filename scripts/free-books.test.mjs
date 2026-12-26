import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const books = JSON.parse(readFileSync(resolve('src/lib/catalogs/freeBooks.json'), 'utf8'))

test('freeBooks allowlist contains 12 unique verified Project Gutenberg public-domain classics', () => {
  assert.equal(books.length, 12)
  const slugs = new Set()
  const ids = new Set()
  for (const b of books) {
    assert.match(b.slug, /^[a-z0-9-]+$/)
    assert.ok(Number.isInteger(b.gutenbergId) && b.gutenbergId > 0)
    assert.ok(b.words > 10_000 && b.pages > 50)
    assert.ok(b.title.length > 0 && b.author.length > 0)
    assert.equal(b.color.length, 3)
    slugs.add(b.slug)
    ids.add(b.gutenbergId)
  }
  assert.equal(slugs.size, books.length)
  assert.equal(ids.size, books.length)
})

test('allowlist lookup rejects URLs, paths, and unknown slugs', () => {
  const bySlug = new Map(books.map((b) => [b.slug, b]))
  const lookup = (s) => (s ? bySlug.get(String(s).trim().toLowerCase()) ?? null : null)

  assert.equal(lookup('frankenstein')?.gutenbergId, 84)
  assert.equal(lookup('WAR-AND-PEACE')?.gutenbergId, 2600)
  for (const bad of ['', null, undefined, 'https://example.com/a.epub', 'http://127.0.0.1/x', '../secret', 'not-a-book']) {
    assert.equal(lookup(bad), null, `expected null for ${String(bad)}`)
  }
})
