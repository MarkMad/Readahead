import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { factsFromName, fontFacts } from '../src/lib/settings/fontFile.ts'

const facts = (file) => Object.values(factsFromName(file)).join(' / ')
const real = (path, name = 'x.woff') => Object.values(fontFacts(readFileSync(new URL(`../node_modules/${path}`, import.meta.url)), name)).join(' / ')

test('a font file says its family, weight and slant itself', () => {
  const at = '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-'
  assert.equal(real(`${at}400-normal.woff`), 'Atkinson Hyperlegible / 400 / normal')
  assert.equal(real(`${at}700-italic.woff`), 'Atkinson Hyperlegible / 700 / italic')
})

test('or its name says it, for a file that cannot be read', () => {
  assert.equal(facts('Merriweather-BoldItalic.woff2'), 'Merriweather / 700 / italic')
  assert.equal(facts('OpenSans-SemiBold.woff2'), 'Open Sans / 600 / normal')
  assert.equal(facts('OpenSans-ExtraLight.woff2'), 'Open Sans / 200 / normal')
  assert.equal(facts('lora-v35-latin-700italic.woff2'), 'Lora / 700 / italic')
  assert.equal(facts('atkinson-hyperlegible-latin-400-normal.woff2'), 'Atkinson Hyperlegible / 400 / normal')
  assert.equal(facts('Literata[opsz,wght].woff2'), 'Literata / 100 900 / normal')
  assert.equal(facts('Inter-Italic-VariableFont_wght.woff2'), 'Inter / 100 900 / italic')
  assert.equal(facts('my font.woff2'), 'My Font / 400 / normal')
  assert.equal(facts("a'} body{}.woff2"), 'A Body / 400 / normal')
  assert.equal(real('@fontsource-variable/lora/files/lora-latin-wght-italic.woff2', 'lora-latin-wght-italic.woff2'), 'Lora / 100 900 / italic')
  assert.equal(Object.values(fontFacts(new Uint8Array(3), 'Broken.ttf')).join(' / '), 'Broken / 400 / normal')
})
