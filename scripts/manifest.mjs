// latest.json, which the apps read to find updates, and altstore.json, made from a release's files:
//
//   node scripts/manifest.mjs v0.16.0 assets   checks that folder has every platform's file and writes both in it
//
// The desktop updater looks for `<system>-<processor>-<package>` first, the package being the one the app was installed
// from, and then for `<system>-<processor>`. It needs a signature in every entry of `platforms` and rejects the whole
// file without one, so Android's and iOS's links, which have none, go beside `platforms`.
//
// altstore.json is the source AltStore and SideStore read to install the .ipa and keep it up to date.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FILE as CHANGELOG, notes as notesOf, recent } from './changelog.mjs'

const REPO = 'https://github.com/TimurCravtov/Readahead'

const IPA = /-ios-unsigned\.ipa$/

/** What people download: every release has one file for each. */
export const DOWNLOADS = [
  { what: 'Windows installer', file: /_x64-setup\.exe$/ },
  { what: 'Windows .msi', file: /_x64_[\w-]+\.msi$/ },
  { what: 'portable Windows app', file: /_x64-portable\.zip$/ },
  { what: 'Linux AppImage (x64)', file: /_amd64\.AppImage$/ },
  { what: 'Linux .deb (x64)', file: /_amd64\.deb$/ },
  { what: 'Linux .rpm (x64)', file: /\.x86_64\.rpm$/ },
  { what: 'Linux AppImage (arm64)', file: /_aarch64\.AppImage$/ },
  { what: 'Linux .deb (arm64)', file: /_arm64\.deb$/ },
  { what: 'Linux .rpm (arm64)', file: /\.aarch64\.rpm$/ },
  { what: 'Mac disk image', file: /_universal\.dmg$/ },
  { what: 'Android APK', file: /\.apk$/ },
  { what: 'iOS .ipa', file: IPA },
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
  if (!manifest.ios?.url) problems.push('latest.json has no ios.url')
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
  const ipa = names.find((n) => IPA.test(n))
  // The newest versions' notes, each under its heading: the apps show the ones newer than their own
  // (src/lib/updates/changelog.ts), however many versions behind they are.
  return { version: tag.replace(/^v/, ''), notes, pub_date: date.toISOString(), platforms, android: { url: url(apk) }, ios: { url: url(ipa) } }
}

/** What an Info.plist says the app wants to use, such as the microphone, and what for. */
export const usesOf = (plist) =>
  Object.fromEntries([...plist.matchAll(/<key>(NS\w+UsageDescription)<\/key>\s*<string>([^<]*)<\/string>/g)].map(([, key, why]) => [key, why]))

/**
 * The source for AltStore and SideStore, with this one version. `ipa` is the file: its name and bytes. `app.uses`: see
 * `usesOf`.
 */
export function altstore(tag, ipa, notes, app, date = new Date()) {
  const raw = 'https://raw.githubusercontent.com/TimurCravtov/Readahead/main'
  return {
    name: 'Readahead',
    // The source's own, not the app's: AltStore needs one.
    identifier: `${app.identifier}.source`,
    subtitle: 'Your way to read anything',
    website: REPO,
    iconURL: `${raw}/src-tauri/icons/ios/AppIcon-512@2x.png`,
    apps: [
      {
        name: 'Readahead',
        bundleIdentifier: app.identifier,
        developerName: 'Timur Cravtov',
        subtitle: 'Your way to read anything',
        localizedDescription: 'An ebook reader for EPUB, PDF, MOBI, FB2, comics and documents, with highlights, notes and sync.',
        iconURL: `${raw}/src-tauri/icons/ios/AppIcon-512@2x.png`,
        screenshotURLs: [],
        versions: [
          {
            version: tag.replace(/^v/, ''),
            // Without milliseconds, which not every version of their date reader takes.
            date: date.toISOString().replace(/\.\d+Z$/, 'Z'),
            localizedDescription: notes,
            downloadURL: `${REPO}/releases/download/${tag}/${ipa.name}`,
            size: ipa.bytes.length,
            sha256: createHash('sha256').update(ipa.bytes).digest('hex'),
            minOSVersion: app.minimumSystemVersion,
          },
        ],
        // AltStore refuses an app that asks for more than is written here.
        appPermissions: { entitlements: [], privacy: app.uses },
      },
    ],
    news: [],
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tag, dir] = process.argv.slice(2)
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '') || !dir) {
    console.error('usage: node scripts/manifest.mjs vX.Y.Z <folder>')
    process.exit(1)
  }
  const names = readdirSync(dir).filter((n) => !['latest.json', 'altstore.json'].includes(n))
  const version = tag.slice(1)
  const problems = missing(names)
  for (const n of names) if (!n.includes(version)) problems.push(`${n} is not from ${version}`)
  if (problems.length) {
    console.error(`${dir} is not a whole release: ${problems.join('; ')}.`)
    process.exit(1)
  }
  const changelog = readFileSync(CHANGELOG, 'utf8')
  const write = (name, value) => writeFileSync(join(dir, name), `${JSON.stringify(value, null, 2)}\n`)
  const out = manifest(tag, names, (n) => readFileSync(join(dir, n), 'utf8'), recent(changelog, 10))
  write('latest.json', out)

  const config = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(`../src-tauri/${name}`, import.meta.url)), 'utf8'))
  const ipa = names.find((n) => IPA.test(n))
  const app = {
    identifier: config('tauri.conf.json').identifier,
    minimumSystemVersion: config('tauri.ios.conf.json').bundle.iOS.minimumSystemVersion,
    uses: usesOf(readFileSync(fileURLToPath(new URL('../src-tauri/Info.ios.plist', import.meta.url)), 'utf8')),
  }
  write('altstore.json', altstore(tag, { name: ipa, bytes: readFileSync(join(dir, ipa)) }, notesOf(changelog, tag), app))
  console.log(`Wrote latest.json and altstore.json in ${dir}, for ${Object.keys(out.platforms).join(', ')}, Android and iOS.`)
}
