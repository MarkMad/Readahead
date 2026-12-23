// The update manifest: node --test scripts/manifest.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { manifest, manifestProblems, missing } from './manifest.mjs'

const signed = [
  'Readahead_1.2.3_x64-setup.exe',
  'Readahead_1.2.3_x64_en-US.msi',
  'Readahead_1.2.3_amd64.AppImage',
  'Readahead_1.2.3_amd64.deb',
  'Readahead-1.2.3-1.x86_64.rpm',
  'Readahead_1.2.3_aarch64.AppImage',
  'Readahead_1.2.3_arm64.deb',
  'Readahead-1.2.3-1.aarch64.rpm',
  'Readahead_1.2.3_universal.app.tar.gz',
]
const files = [...signed, ...signed.map((n) => `${n}.sig`), 'Readahead_1.2.3_universal.dmg', 'Readahead-v1.2.3-android-arm64.apk']
const made = () => manifest('v1.2.3', files, (n) => `signature of ${n}\n`, 'notes')

test('a whole release has nothing missing', () => {
  assert.deepEqual(missing(files), [])
  assert.deepEqual(manifestProblems(made(), '1.2.3'), [])
})

test('a missing file or signature is named', () => {
  assert.deepEqual(missing(files.filter((n) => !n.endsWith('.dmg'))), ['no Mac disk image'])
  assert.deepEqual(missing(files.filter((n) => n !== 'Readahead_1.2.3_amd64.deb.sig')), ['no signature for Readahead_1.2.3_amd64.deb'])
  assert.deepEqual(missing(files.filter((n) => !n.includes('app.tar.gz'))), ['no update for darwin-aarch64-app'])
})

test('two versions of a file are not a release', () => {
  assert.match(missing([...files, 'Readahead_1.2.2_x64-setup.exe']).join(), /more than one Windows installer/)
})

test('each app finds its own package', () => {
  const { platforms, android } = made()
  const base = 'https://github.com/TimurCravtov/Readahead/releases/download/v1.2.3'
  assert.deepEqual(platforms['linux-x86_64-deb'], { signature: 'signature of Readahead_1.2.3_amd64.deb.sig', url: `${base}/Readahead_1.2.3_amd64.deb` })
  assert.equal(platforms['windows-x86_64-nsis'].url, `${base}/Readahead_1.2.3_x64-setup.exe`)
  assert.equal(platforms['darwin-x86_64'].url, platforms['darwin-aarch64'].url)
  assert.equal(android.url, `${base}/Readahead-v1.2.3-android-arm64.apk`)
  // The updater rejects the whole file over one entry without a signature.
  for (const entry of Object.values(platforms)) assert.ok(entry.signature)
})
