// The /tools/edit-epub/ page: takes an EPUB and hands it to Readahead's book editor, in the same overlay the other tools
// read books in. The editing and saving are all the app's own.

import type { ToolHostConfig } from './toolHost'
import { createToolReader } from './toolReader'
import { makeSampleEpub } from './toolSamples'
import { addToolBook } from './toolStore'

const THEME_KEY = 'ra-tools-theme-v1'

export function mountEditor(config: ToolHostConfig) {
  const q = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)
  document.documentElement.classList.toggle('mobile', /Android|iPhone|iPad|iPod/i.test(navigator.userAgent))
  document.documentElement.classList.toggle('no-motion', window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  q('[data-tool-theme]')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {}
  })

  const notice = q('#tool-notice')
  let noticeTimer = 0
  const say = (message: string) => {
    if (!notice) return
    notice.textContent = message
    notice.hidden = false
    clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => (notice.hidden = true), 4200)
  }

  const reader = createToolReader(q('#tool-reader')!, { webApp: config.webApp, translateUrl: null, strings: config.strings.reader })

  async function edit(name: string, bytes: Uint8Array) {
    if (!/\.epub$/i.test(name)) return say(config.strings.unsupportedFile)
    // The app takes no more than this from a page (freeBookLink.ts), and says nothing when it gets more.
    if (bytes.byteLength > 150 * 1024 * 1024) return say(config.strings.reader.dropHint)
    try {
      const { book } = await addToolBook(name, bytes, { generatedBy: null })
      await reader.open(book.id, true)
    } catch (e) {
      console.error('Could not open file:', e)
      say(config.strings.failed)
    }
  }
  const editFile = async (file: File) => edit(file.name, new Uint8Array(await file.arrayBuffer()))

  const input = q<HTMLInputElement>('[data-tool-file-input]')
  for (const button of document.querySelectorAll('[data-tool-upload], [data-empty-upload]')) {
    button.addEventListener('click', () => input?.click())
  }
  input?.addEventListener('change', () => {
    const file = input.files?.[0]
    input.value = ''
    if (file) void editFile(file)
  })
  for (const button of document.querySelectorAll('[data-tool-sample], [data-empty-sample]')) {
    button.addEventListener('click', () => {
      const sample = makeSampleEpub()
      void edit(sample.name, sample.bytes)
    })
  }

  const overlay = q('#tool-drop-overlay')
  let depth = 0
  const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'))
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    depth++
    if (overlay) overlay.hidden = false
  })
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault()
  })
  window.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1)
    if (!depth && overlay) overlay.hidden = true
  })
  window.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0]
    if (!file) return
    e.preventDefault()
    depth = 0
    if (overlay) overlay.hidden = true
    void editFile(file)
  })
}
