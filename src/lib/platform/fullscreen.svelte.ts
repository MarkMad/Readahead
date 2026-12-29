import { untrack } from 'svelte'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { settings, updateSettings } from '../settings/settings.svelte'
import { isIos, isMac, isMobile, isWeb } from './platform'

/** Whether the window is full screen. F11 toggles it from anywhere; on a Mac, Control + Command + F (its View menu). */
export const fullscreen = $state({ on: false })

const win = getCurrentWindow()

/** Android's bars (MainActivity.kt): the status bar, and the one with the buttons. */
const phone = (window as unknown as { ReadaheadScreen?: { bars?(show: boolean): void; room?(): string } }).ReadaheadScreen
/** The iPhone and iPad app, which hides its bars too (src-tauri/src/bars.rs). */
const iosApp = isIos && !isWeb
/** A phone that can hide its bars: they go while a book is read, for as long as the setting is on. */
export const phoneFullscreen = iosApp || (!!phone?.bars && !!phone.room)

export async function toggleFullscreen() {
  if (phoneFullscreen) return updateSettings({ phoneFullscreen: !settings.phoneFullscreen })
  const next = !(await win.isFullscreen())
  await win.setFullscreen(next)
  fullscreen.on = next
}

/** Escape leaves full screen first; on a phone that is the back button, and it leaves the book. */
export const escapeLeaves = () => !isMobile && fullscreen.on

export function exitFullscreen() {
  if (fullscreen.on) toggleFullscreen()
}

if (!isMobile) {
  // The window may have been restored in full screen.
  win.isFullscreen().then((v) => (fullscreen.on = v))

  // Stay in step when the window leaves full screen some other way.
  win.onResized(async () => {
    fullscreen.on = await win.isFullscreen()
  })
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'F11' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault()
    toggleFullscreen()
  }
})

/** The keys for full screen, as they are written on this computer. */
export const FULLSCREEN_KEYS = isMac ? '⌃⌘F' : 'F11'

/** On a Mac the keys belong to the View menu, which gets them once nothing in the page has: Command + F alone is Search. */
export function leaveKeysToMenu(page: Window | Document) {
  if (!isMac) return
  const leave = (e: Event) => {
    const { ctrlKey, metaKey, code } = e as KeyboardEvent
    if (ctrlKey && metaKey && code === 'KeyF') e.stopImmediatePropagation()
  }
  page.addEventListener('keydown', leave, true)
}
leaveKeysToMenu(window)

/** In pixels of the page. The bars' sizes are the same whether they are up or not. */
interface Room {
  /** The bars, on the sides they are on. */
  top: number
  right: number
  bottom: number
  left: number
  /** What the camera takes of the left and the right, with the phone on its side. */
  cutLeft: number
  cutRight: number
  /** The camera's hole at the top: how far down it goes, and from where to where. */
  hole: { from: number; to: number; height: number } | null
}

const reading = $state({
  /** How many books are in use: one, or for a moment two as one takes over from another. */
  books: 0,
  /** The reader's controls are up, and Android's bars with them. */
  controls: false,
})
export const camera = $state<{ hole: Room['hole'] }>({ hole: null })

/** A book is in use, until the function returned is called. */
export function readingStarts(): () => void {
  untrack(() => reading.books++)
  return () => untrack(() => reading.books--)
}
export function readingControls(up: boolean) {
  reading.controls = up
}

if (phoneFullscreen) {
  const root = document.documentElement
  const apple = iosApp ? appleRoom() : null
  const measure = () => {
    if (apple) return apple.measure()
    const said = phone!.room!()
    if (!said) return
    const room = JSON.parse(said) as Room
    camera.hole = room.hole
    for (const side of ['top', 'right', 'bottom', 'left'] as const) root.style.setProperty(`--bar-${side}`, `${room[side]}px`)
    root.style.setProperty('--cut-left', `${room.cutLeft}px`)
    root.style.setProperty('--cut-right', `${room.cutRight}px`)
  }
  $effect.root(() => {
    $effect(() => {
      fullscreen.on = settings.phoneFullscreen && reading.books > 0
    })
    // The page keeps the whole screen while the bars are over it: making room for them would move the words about.
    $effect(() => {
      if (!fullscreen.on) return
      measure()
      root.classList.add('full')
      window.addEventListener('resize', measure) // turned on its side
      return () => {
        root.classList.remove('full')
        root.style.removeProperty('--foot-room') // the bars' own room is under the line again
        window.removeEventListener('resize', measure)
      }
    })
    $effect(() => {
      const show = !fullscreen.on || reading.controls
      if (apple) apple.bars(show)
      else phone!.bars!(show)
    })
  })
}

/**
 * An iPhone or iPad says what its bars and its camera take together, and only as it is now (`env(safe-area-inset-*)`):
 * with the status bar hidden, what is left at the top is the camera's, or that of a window's bar on an iPad, which stays.
 */
function appleRoom() {
  const root = document.documentElement
  const probe = document.createElement('div')
  probe.style.cssText =
    'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;box-sizing:content-box;' +
    'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  const insets = () => {
    const { paddingTop, paddingRight, paddingBottom, paddingLeft } = getComputedStyle(probe)
    return { top: parseFloat(paddingTop) || 0, right: parseFloat(paddingRight) || 0, bottom: parseFloat(paddingBottom) || 0, left: parseFloat(paddingLeft) || 0 }
  }
  let hidden = false
  let settling: ReturnType<typeof setTimeout> | undefined
  /** What stays at the top of an iPad, or of an iPhone without a camera in its screen. */
  let stays = 0
  const px = (name: string, n: number) => root.style.setProperty(name, `${n}px`)

  function measure() {
    const now = insets()
    // The notch, or the smaller island, is in the middle at the top of an iPhone held upright. (A status bar alone takes 20.)
    const half = now.top > 50 ? 66 : 106
    const upright = /iPhone/.test(navigator.userAgent) && now.top >= 40
    camera.hole = upright ? { from: innerWidth / 2 - half, to: innerWidth / 2 + half, height: now.top } : null
    for (const side of ['top', 'right', 'bottom', 'left'] as const) px(`--bar-${side}`, now[side])
    px('--cut-left', now.left)
    px('--cut-right', now.right)
    px('--cut-top', upright ? 0 : stays)
    // The line under the page is clear of the screen's round corners.
    px('--foot-room', upright ? 12 : 0)
  }
  /** Once the bars are gone and nothing moves: measured on their way, the page would move with them. */
  function settle() {
    clearTimeout(settling)
    settling = setTimeout(() => {
      if (!hidden) return
      stays = insets().top
      if (fullscreen.on) measure()
    }, 300)
  }
  document.body.append(probe)
  new ResizeObserver(() => {
    if (fullscreen.on) measure()
    settle()
  }).observe(probe, { box: 'border-box' })

  return {
    measure,
    bars(show: boolean) {
      if (hidden === !show) return
      hidden = !show
      void invoke('show_bars', { show }).then(settle, console.error)
    },
  }
}
