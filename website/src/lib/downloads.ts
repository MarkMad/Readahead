// The ways to get the app on each system: the stores that have it (site.config.mjs), and the latest release's files.
import config from '../../site.config.mjs'
import { REPO } from './site'

const STORES = {
  microsoft: { name: 'Microsoft Store', url: config.stores.microsoft },
  googlePlay: { name: 'Google Play', url: config.stores.googlePlay },
  appStore: { name: 'App Store', url: config.stores.appStore },
}

interface File {
  /** What its link says: a word from src/i18n (download), or a kind of file, the same in every language. */
  label: 'setup' | 'portable' | 'AppImage' | '.deb' | '.rpm' | '.dmg' | 'APK'
  /** How its name ends in the release. */
  ends: string
  /** Not every release has it: hidden until the latest one does. */
  maybe?: true
}

const system = (id: 'windows' | 'mac' | 'linux' | 'android' | 'ios', store: keyof typeof STORES | null, files: File[]) => ({
  id,
  store: store && STORES[store].url ? STORES[store] : null,
  /** The first is the one for most people. */
  files,
})

export const SYSTEMS = [
  system('windows', 'microsoft', [
    { label: 'setup', ends: '-setup.exe' },
    { label: 'portable', ends: '-portable.zip', maybe: true },
  ]),
  system('mac', null, [{ label: '.dmg', ends: '.dmg' }]),
  system('linux', null, [
    { label: 'AppImage', ends: '_amd64.AppImage' },
    { label: '.deb', ends: '_amd64.deb' },
    { label: '.rpm', ends: '.x86_64.rpm' },
  ]),
  system('android', 'googlePlay', [{ label: 'APK', ends: '.apk' }]),
  // An iPhone cannot open the file by itself.
  system('ios', 'appStore', []),
]

/** Where a file's link goes until the browser has looked up the file itself (latest.ts). */
export const LATEST = `${REPO}/releases/latest`
export const IOS_HOW = `${REPO}#iphone-and-ipad`
