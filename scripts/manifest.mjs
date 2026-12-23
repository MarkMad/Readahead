// latest.json, which the apps read to find updates, made from a release's files:
//
//   node scripts/manifest.mjs v0.16.0 assets   checks that folder has every platform's file and writes latest.json in it
//
// The desktop updater looks for `<system>-<processor>-<package>` first, the package being the one the app was installed
// from, and then for `<system>-<processor>`. It needs a signature in every entry of `platforms` and rejects the whole
// file without one, so Android's link, which has none, goes beside `platforms`.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FILE as CHANGELOG, recent } from './changelog.mjs'

const REPO = 'https://github.com/TimurCravtov/Readahead'

/** What people download: every release has one file for each. */
export const DOWNLOADS = [
  { what: 'Windows installer', file: /_x64-setup\.exe$/ },
  { what: 'Windows .msi', file: /_x64_[\w-]+\.msi$/ },
  { what: 'Linux AppImage (x64)', file: /_amd64\.AppImage$/ },
  { what: 'Linux .deb (x64)', file: /_amd64\.deb$/ },
  { what: 'Linux .rpm (x64)', file: /\.x86_64\.rpm$/ },
  { what: 'Linux AppImage (arm64)', file: /_aarch64\.AppImage$/ },
  { what: 'Linux .deb (arm64)', file: /_arm64\.deb$/ },
  { what: 'Linux .rpm (arm64)', file: /\.aarch64\.rpm$/ },
  { what: 'Mac disk image', file: /_universal\.dmg$/ },
  { what: 'Android APK', file: /\.apk$/ },
]

/** The signed files the desktop apps update with, and the names the updater finds each by. */
export const UPDATES = [
  { file: /_x64-setup\.exe$/, platforms: ['windows-x86_64-nsis'] },
  { file: /_x64_[\w-]+\.msi$/, platforms: ['windows-x86_64-msi', 'windows-x86_64'] },
  { file: /_amd64\.AppImage$/, platforms: ['linux-x86_64-appimage', 'linux-x86_64'] },
  { file: /_amd64\.deb$/, platforms: ['linux-x86_64-deb'] },
  { file: /\.x86_64\.rpm$/, platforms: ['linux-x86_64-rpm'] },
  { file: /_aarch64\.AppImage$/, platforms: ['linux-aarch64-appimage', 'linux-aarch64'] },
  { file: /_arm64\.deb$/, platforms: ['linux-aarch64-deb'] },
  { file: /\.aarch64\.rpm$/, platforms: ['linux-aarch64-rpm'] },
  // One app for both kinds of Mac.
  { file: /_universal\.app\.tar\.gz$/, platforms: ['darwin-aarch64-app', 'darwin-aarch64', 'darwin-x86_64-app', 'darwin-x86_64'] },
]

/** What is wrong with a release's list of files, in words; empty if it has everything once. */
export function missing(names) {
  const problems = []
  const one = (pattern, what) => {
    const found = names.filter((n) => pattern.test(n))
    if (found.length !== 1) problems.push(found.length ? `more than one ${what} (${found.join(', ')})` : `no ${what}`)
    return found
  }
  for (const { what, file } of DOWNLOADS) one(file, what)
  for (const { file, platforms } of UPDATES) {
    const what = `update for ${platforms[0]}`
    // A download that is missing is already on the list.
    const found = DOWNLOADS.some((d) => String(d.file) === String(file)) ? names.filter((n) => file.test(n)) : one(file, what)
    for (const name of found) if (!names.includes(`${name}.sig`)) problems.push(`no signature for ${name}`)
  }
  return problems
}

/** What is wrong with a release's latest.json, in words. */
export function manifestProblems(manifest, version) {
  const problems = []
  if (manifest.version?.replace(/^v/, '') !== version) problems.push(`latest.json says version ${manifest.version}`)
  for (const key of UPDATES.flatMap((u) => u.platforms)) {
    const entry = manifest.platforms?.[key]
    if (!entry?.url || !entry.signature) problems.push(`latest.json has no update for ${key}`)
  }
  if (!manifest.android?.url) problems.push('latest.json has no android.url')
  return problems
}

/** The manifest for `tag`. `signature` gives the text of a .sig file. */
export function manifest(tag, names, signature, notes, date = new Date()) {
  const url = (name) => `${REPO}/releases/download/${tag}/${name}`
  const platforms = {}
  for (const { file, platforms: keys } of UPDATES) {
    const name = names.find((n) => file.test(n))
    for (const key of keys) platforms[key] = { signature: signature(`${name}.sig`).trim(), url: url(name) }
  }
  const apk = names.find((n) => /\.apk$/.test(n))
  // The newest versions' notes, each under its heading: the apps show the ones newer than their own
  // (src/lib/updates/changelog.ts), however many versions behind they are.
  return { version: tag.replace(/^v/, ''), notes, pub_date: date.toISOString(), platforms, android: { url: url(apk) } }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tag, dir] = process.argv.slice(2)
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '') || !dir) {
    console.error('usage: node scripts/manifest.mjs vX.Y.Z <folder>')
    process.exit(1)
  }
  const names = readdirSync(dir).filter((n) => n !== 'latest.json')
  const version = tag.slice(1)
  const problems = missing(names)
  for (const n of names) if (!n.includes(version)) problems.push(`${n} is not from ${version}`)
  if (problems.length) {
    console.error(`${dir} is not a whole release: ${problems.join('; ')}.`)
    process.exit(1)
  }
  const out = manifest(tag, names, (n) => readFileSync(join(dir, n), 'utf8'), recent(readFileSync(CHANGELOG, 'utf8'), 10))
  writeFileSync(join(dir, 'latest.json'), `${JSON.stringify(out, null, 2)}\n`)
  console.log(`Wrote ${join(dir, 'latest.json')} for ${Object.keys(out.platforms).join(', ')} and Android.`)
}
