// Puts the icon picked in Settings → App icon where this platform has one: the window and its taskbar button
// (Windows, Linux), the launcher (Android), or the browser tab (web). macOS and iOS are not done, so it is not offered there.

import { invoke } from '@tauri-apps/api/core'
import logo from '../../../public/favicon.svg?raw'
import minimal from '../../../icon-notification.svg?raw'
import { isIos, isMobile, isWeb } from '../platform/platform'
import { settings, updateSettings } from '../settings/settings.svelte'
import { APP_ICONS, art, outlined, tileSvg, type AppIconName } from './art'

/** Android's side (AppIcon.kt). */
const android = (window as unknown as { ReadaheadIcon?: { set(name: string): void } }).ReadaheadIcon

export const appIconsHere = isWeb || (!isIos && (isMobile ? !!android : !/Mac/.test(navigator.userAgent)))

/** Android's launcher takes no picture of the reader's own, and its usual icon is on a rounded tile already. */
export const appIconChoices: readonly AppIconName[] = android ? APP_ICONS.filter((n) => n !== 'rounded' && n !== 'custom') : APP_ICONS

const CUSTOM = 'readahead.appIcon'
const SIZE = 256

const own = $state({ picture: localStorage.getItem(CUSTOM) })
export const customPicture = () => own.picture

/** A picture of the icon, or none for the reader's own before one is picked. */
export function iconUrl(name: AppIconName): string | null {
  if (name === 'default') return '/favicon.svg'
  if (name === 'custom') return own.picture
  return `data:image/svg+xml,${encodeURIComponent(tileSvg(art(name, logo, minimal)))}`
}

/** The mark in the app's headers: the black and white icon's drawing, without its tile but with an outline. */
export const headerMark = `data:image/svg+xml,${encodeURIComponent(outlined(logo))}`

async function load(url: string) {
  const img = new Image()
  img.src = url
  await img.decode()
  return img
}

function canvas() {
  const c = document.createElement('canvas')
  c.width = c.height = SIZE
  return c.getContext('2d', { willReadFrequently: true })!
}

/** Keep a picture of the reader's own (its middle, square) and use it. */
export async function pickOwn(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const img = await load(url)
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const to = canvas()
    to.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE)
    own.picture = to.canvas.toDataURL('image/png')
    localStorage.setItem(CUSTOM, own.picture)
    shown = null // another picture under the same name
    updateSettings({ appIcon: 'custom' })
    await applyAppIcon()
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** What has been put in place since the app started: it starts with its own icon. */
let shown: string | null = 'default'

export async function applyAppIcon() {
  if (!appIconsHere || settings.appIcon === shown) return
  const name = settings.appIcon
  shown = name
  // Android remembers it by itself (see the start, below).
  if (android) return android.set(name)
  const url = name === 'default' ? null : iconUrl(name)
  if (isWeb) {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')!
    link.type = !url ? 'image/svg+xml' : url.slice(5, url.indexOf(url.includes(';') ? ';' : ','))
    link.href = url ?? '/favicon.svg'
    return
  }
  let pixels = new Uint8Array()
  if (url) {
    const to = canvas()
    to.drawImage(await load(url), 0, 0, SIZE, SIZE)
    pixels = new Uint8Array(to.getImageData(0, 0, SIZE, SIZE).data.buffer)
  }
  // Another may have been picked while this one was being drawn.
  if (shown === name) await invoke('set_app_icon', pixels)
}

// Android keeps the launcher's icon across starts, so it is only told of a change.
if (android) shown = settings.appIcon
else void applyAppIcon()
// Picked in another window (settings.svelte.ts has read the change already: it listens first).
addEventListener('storage', (e) => {
  if (e.key === CUSTOM) {
    own.picture = e.newValue
    shown = null
  }
  void applyAppIcon()
})
