import { untrack } from 'svelte'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { settings, updateSettings } from '../settings/settings.svelte'
import { isMobile } from './platform'

/** Whether the window is full screen. F11 toggles it from anywhere. */
export const fullscreen = $state({ on: false })

const win = getCurrentWindow()

/** Android's bars (MainActivity.kt): the status bar, and the one with the buttons. */
const phone = (window as unknown as { ReadaheadScreen?: { bars?(show: boolean): void; room?(): string } }).ReadaheadScreen
/** A phone that can hide its bars: they go while a book is read, for as long as the setting is on. */
export const phoneFullscreen = !!phone?.bars && !!phone.room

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
  const measure = () => {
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
        window.removeEventListener('resize', measure)
      }
    })
    $effect(() => phone!.bars!(!fullscreen.on || reading.controls))
  })
}
