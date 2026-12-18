// What to tell the person when the library cannot be kept (the browser does not allow it, or another tab has it), and
// asking the browser to keep it when it can: a library the browser may clear to make room is not much of one.

import { t } from '../../../i18n'
import type { StorageInfo } from './commands'

/** Tell the person something, in a box they can close. */
export function notify(text: string) {
  const box = document.createElement('div')
  box.setAttribute('role', 'alert')
  box.style.cssText =
    'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000;max-width:min(560px,calc(100vw - 32px));' +
    'display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:12px;font:14px/1.4 system-ui,sans-serif;' +
    'background:#2d2d2d;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.28)'
  const message = document.createElement('span')
  message.textContent = text
  const close = document.createElement('button')
  close.textContent = t('web.dismiss')
  close.style.cssText = 'flex:none;border:0;border-radius:8px;padding:4px 10px;background:#fff2;color:inherit;font:inherit;cursor:pointer'
  close.onclick = () => box.remove()
  box.append(message, close)
  document.body.append(box)
}

export function checkStorage(info: StorageInfo) {
  if (info.problem) {
    notify(t(info.problem === 'another-tab' ? 'web.anotherTab' : 'web.notSaved'))
    return
  }
  // Without this the browser may clear the library when it is short of space.
  void navigator.storage?.persist?.().catch(() => {})
}
