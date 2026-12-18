// The window, as far as a page can be one. It is the browser tab: it cannot be moved, minimised or maximised from
// inside, so those do nothing.

import { listen } from './event'

const win = {
  label: 'main',
  isFullscreen: async () => !!document.fullscreenElement,
  setFullscreen: async (on: boolean) => {
    if (on) await document.documentElement.requestFullscreen?.()
    else if (document.fullscreenElement) await document.exitFullscreen()
  },
  onResized: async (handler: () => void) => {
    addEventListener('resize', handler)
    return () => removeEventListener('resize', handler)
  },
  isMaximized: async () => false,
  minimize: async () => {},
  toggleMaximize: async () => {},
  startDragging: async () => {},
  close: async () => window.close(),
  onCloseRequested: async (_handler: unknown) => () => {},
  listen,
}

export const getCurrentWindow = () => win
