// Standalone Readahead Plugin Host for readaheadnow.com/tools/*.
// Loads unmodified Readahead plugins (PdfToEpub, BookTranslator, Dictionary) synced into /tools-plugins/<id>/
// and pairs them with a local IndexedDB library, file dropzone, settings dialog, download bar, and
// "Read with Readahead" overlay (with FixationReader bolding + embedded Readahead Web).

import { createToolReader, type ReaderOverlayStrings } from './toolReader'
import { makeSampleEpub, makeSamplePdf } from './toolSamples'
import {
  addToolBook,
  cacheFetch,
  cacheGet,
  cacheList,
  cacheRemove,
  cacheSet,
  clearToolBooks,
  downloadToolBook,
  getToolBook,
  getToolBookBytes,
  getToolBookCover,
  listToolBooks,
  loadPluginData,
  removeToolBook,
  savePluginData,
  triggerFileDownload,
  type ToolBookMeta,
} from './toolStore'

export interface ToolHostConfig {
  pluginId: 'PdfToEpub' | 'BookTranslator' | 'PdfTools' | 'BookEditor'
  /** The one tool of PDF Tools that the page is about, and whether it begins with nothing (pictures to PDF). */
  tool?: { id: string; makes?: boolean } | null
  lang: string
  base: string
  webApp: string
  homeUrl: string
  translateUrl?: string | null
  acceptExtensions?: string[]
  /** Optional per-page setting overrides (e.g. targetLanguage on /tools/translate-epub/to-spanish/). */
  defaultSettings?: Record<string, string | number | boolean>
  strings: {
    failed: string
    dropTitle: string
    dropHint: string
    fileAdded: string
    unsupportedFile: string
    outputReady: string
    downloadBtn: string
    readBtn: string
    translateBtn: string
    filesEmpty: string
    filesTitle: string
    clearFilesBtn: string
    deleteFileBtn: string
    settingsTitle: string
    closeBtn: string
    sampleLoading: string
    sampleReady: string
    reader: ReaderOverlayStrings
  }
}

interface ManifestSetting {
  key: string
  name: string
  description?: string
  type: 'toggle' | 'select' | 'text' | 'number' | 'color'
  default: string | number | boolean
  options?: { value: string; name: string }[]
  min?: number
  max?: number
  step?: number
}

interface PluginManifest {
  id: string
  name: string
  version: string
  permissions?: string[]
  settings?: ManifestSetting[]
}

interface RegisteredPage {
  id: string
  open(element: HTMLElement, given?: unknown): unknown
  close?(): unknown
}

/** DOM builder matching Readahead's plugin runtime (`src/lib/plugins/frame/runtime.js`). */
function el(tag: string, attributes?: Record<string, unknown> | null, ...children: unknown[]): HTMLElement {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes ?? {})) {
    if (value == null || value === false) continue
    if (name.startsWith('on') && typeof value === 'function') node.addEventListener(name.slice(2).toLowerCase(), value as EventListener)
    else if (name === 'style' && typeof value === 'object') Object.assign(node.style, value)
    else if (name === 'value' || name === 'checked') (node as unknown as Record<string, unknown>)[name] = value
    else node.setAttribute(name, value === true ? '' : String(value))
  }
  for (const child of children.flat(Infinity)) {
    if (child != null && child !== false) node.append(child as Node | string)
  }
  return node
}

// Worker bootstrapper mirroring `runtime.js`: imports the plugin's module worker script and waits until it loads,
// so plugins cleanly catch startup errors (e.g. missing OffscreenCanvas in Safari) and fall back to in-page mode.
const WORKER_BOOTSTRAP = `
addEventListener('message', ({ data, ports: [port] }) => {
  import(data).then(
    () => port.postMessage(''),
    (e) => port.postMessage(String(e?.message ?? e) || 'Worker failed to load')
  )
}, { once: true })
`
let workerBootstrapUrl: string | null = null
function getWorkerBootstrapUrl(): string {
  if (!workerBootstrapUrl) {
    workerBootstrapUrl = URL.createObjectURL(new Blob([WORKER_BOOTSTRAP], { type: 'text/javascript' }))
  }
  return workerBootstrapUrl
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export async function mountToolPlugin(stageEl: HTMLElement, config: ToolHostConfig) {
  const pluginBase = `${config.base}tools-plugins/${config.pluginId}/`
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 1024)
  document.documentElement.classList.toggle('mobile', isMobile)
  document.documentElement.classList.toggle('no-motion', window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  // ---- Theme switcher (light / dark)
  const THEME_KEY = 'ra-tools-theme-v1'
  const themeBtn = document.querySelector<HTMLButtonElement>('[data-tool-theme]')
  const applyTheme = (pref: 'light' | 'dark') => {
    document.documentElement.dataset.theme = pref
    document.documentElement.style.colorScheme = pref
  }
  const initialTheme = (() => {
    try {
      const saved = localStorage.getItem(THEME_KEY)
      if (saved === 'light' || saved === 'dark') return saved
    } catch {}
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })()
  applyTheme(initialTheme)
  themeBtn?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    applyTheme(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {}
  })

  // ---- Toast notice
  const noticeEl = document.getElementById('tool-notice')
  let noticeTimer = 0
  const showNotice = async (msg: string) => {
    if (!noticeEl) return
    noticeEl.textContent = msg
    noticeEl.hidden = false
    clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => (noticeEl.hidden = true), 4200)
  }

  // ---- Reader overlay
  const readerOverlay = document.getElementById('tool-reader') as HTMLElement
  const reader = createToolReader(readerOverlay, {
    webApp: config.webApp,
    translateUrl: config.translateUrl,
    strings: config.strings.reader,
  })

  // ---- Output-ready bar (appears right after a plugin produces a converted/translated book)
  const outputBar = document.getElementById('tool-output-bar') as HTMLElement | null
  const outputTitle = outputBar?.querySelector<HTMLElement>('[data-output-title]') ?? null
  const outputDownload = outputBar?.querySelector<HTMLButtonElement>('[data-output-download]') ?? null
  const outputRead = outputBar?.querySelector<HTMLButtonElement>('[data-output-read]') ?? null
  const outputTranslate = outputBar?.querySelector<HTMLAnchorElement>('[data-output-translate]') ?? null
  const outputClose = outputBar?.querySelector<HTMLButtonElement>('[data-output-close]') ?? null
  let latestOutputBook: ToolBookMeta | null = null

  function showOutputReady(book: ToolBookMeta) {
    latestOutputBook = book
    if (!outputBar || !outputTitle) return
    outputTitle.textContent = `${config.strings.outputReady}: ${book.title} (${book.format.toUpperCase()}, ${formatSize(book.size)})`
    if (outputTranslate) {
      const showTr = Boolean(config.translateUrl && book.format === 'epub')
      outputTranslate.hidden = !showTr
      if (showTr && config.translateUrl) outputTranslate.href = `${config.translateUrl}?book=${encodeURIComponent(book.id)}`
    }
    outputBar.hidden = false
  }

  outputDownload?.addEventListener('click', () => {
    if (latestOutputBook) void downloadToolBook(latestOutputBook.id)
  })
  outputRead?.addEventListener('click', () => {
    if (latestOutputBook) void reader.open(latestOutputBook.id)
  })
  outputClose?.addEventListener('click', () => {
    if (outputBar) outputBar.hidden = true
  })

  // ---- Modal dialog host (`api.openDialog` + Host Settings & Files drawers)
  const modalBackdrop = document.getElementById('tool-modal') as HTMLElement
  const modalBox = modalBackdrop.querySelector<HTMLElement>('[data-modal-box]')!
  const modalTitle = modalBackdrop.querySelector<HTMLElement>('[data-modal-title]')!
  const modalCloseBtn = modalBackdrop.querySelector<HTMLButtonElement>('[data-modal-close]')!
  const modalBody = modalBackdrop.querySelector<HTMLElement>('[data-modal-body]')!

  let activeDialogClose: (() => void) | null = null

  function closeModal() {
    if (modalBackdrop.hidden) return
    const fn = activeDialogClose
    activeDialogClose = null
    modalBackdrop.hidden = true
    modalBody.replaceChildren()
    fn?.()
  }

  modalCloseBtn.addEventListener('click', closeModal)
  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeModal()
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modalBackdrop.hidden && !reader.isOpen()) closeModal()
  })

  function openHostDialog({
    title,
    width = 460,
    open,
    close,
  }: {
    title: string
    width?: number
    open(element: HTMLElement, closeFn: () => void): unknown
    close?(): unknown
  }) {
    closeModal()
    const clamped = Math.min(900, Math.max(280, width))
    modalBox.style.width = `min(${clamped}px, calc(100vw - 2rem))`
    modalTitle.textContent = title
    const inside = document.createElement('div')
    modalBody.replaceChildren(inside)
    modalBackdrop.hidden = false

    let closed = false
    const end = () => {
      if (closed) return
      closed = true
      activeDialogClose = null
      modalBackdrop.hidden = true
      modalBody.replaceChildren()
      close?.()
    }
    activeDialogClose = end
    Promise.resolve(open(inside, end)).then(() => {
      const target = inside.querySelector<HTMLElement>('[autofocus], input, textarea, select')
      target?.focus()
    })
    return { close: end }
  }

  // ---- Load plugin manifest & ES module
  let manifest: PluginManifest
  let mod: { default: { onload(api: unknown): unknown; onunload?(): unknown } }
  try {
    ;[manifest, mod] = await Promise.all([
      fetch(`${pluginBase}manifest.json`).then((r) => {
        if (!r.ok) throw new Error(`Manifest HTTP ${r.status}`)
        return r.json()
      }) as Promise<PluginManifest>,
      import(/* @vite-ignore */ `${pluginBase}main.js`),
    ])
  } catch (e) {
    console.error('Failed to load plugin:', e)
    showNotice(config.strings.failed)
    return
  }

  // ---- Plugin settings (persisted per plugin in localStorage)
  const settingsKey = `ra-tool-settings-${config.pluginId}-v1`
  const defaults: Record<string, string | number | boolean> = {}
  for (const s of manifest.settings ?? []) defaults[s.key] = s.default
  let settings: Record<string, string | number | boolean> = { ...defaults }
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey) || 'null')
    if (saved && typeof saved === 'object') settings = { ...defaults, ...saved }
  } catch {}
  if (config.defaultSettings) {
    settings = { ...settings, ...config.defaultSettings }
  }
  const settingListeners = new Set<(changed: string[]) => void>()

  const setSetting = async (key: string, value: string | number | boolean) => {
    if (settings[key] === value) return
    settings[key] = value
    try {
      localStorage.setItem(settingsKey, JSON.stringify(settings))
    } catch {}
    for (const fn of settingListeners) fn([key])
  }

  // ---- Plugin items (`api.items`, used by Dictionary)
  const itemsKey = `ra-tool-items-${config.pluginId}-v1`
  const loadItems = (): Record<string, unknown> => {
    try {
      const raw = JSON.parse(localStorage.getItem(itemsKey) || '{}')
      return raw && typeof raw === 'object' ? raw : {}
    } catch {
      return {}
    }
  }
  const saveItems = (obj: Record<string, unknown>) => {
    try {
      localStorage.setItem(itemsKey, JSON.stringify(obj))
    } catch {}
  }

  // ---- Allowed network hosts from manifest permissions
  const allowedHosts = new Set<string>()
  for (const p of manifest.permissions ?? []) {
    if (p.startsWith('network:')) allowedHosts.add(p.slice('network:'.length))
  }

  // ---- Track active registered page & file count badge
  let mainPage: RegisteredPage | null = null
  const filesBtn = document.querySelector<HTMLButtonElement>('[data-tool-files]')
  const filesCount = document.querySelector<HTMLElement>('[data-tool-files-count]')

  async function refreshFilesBadge() {
    if (!filesCount) return
    const books = await listToolBooks().catch(() => [])
    filesCount.textContent = String(books.length)
    filesCount.hidden = books.length === 0
  }

  async function showPage(given?: unknown) {
    if (!mainPage) return
    await mainPage.close?.()
    stageEl.className = 'ra-page'
    stageEl.replaceChildren()
    await mainPage.open(stageEl, given ?? null)
    await syncEmptyDropBanner()
  }

  /** On BookTranslator (whose native shelf assumes an existing library), show a friendly drop card when empty. */
  const emptyDropBanner = document.getElementById('tool-empty-drop')
  async function syncEmptyDropBanner() {
    if (!emptyDropBanner) return
    // A page about one PDF tool asks for a PDF first.
    if (config.tool) {
      emptyDropBanner.hidden = config.tool.makes || stageEl.childElementCount > 0
      return
    }
    if (config.pluginId !== 'BookTranslator') {
      emptyDropBanner.hidden = true
      return
    }
    const books = await listToolBooks().catch(() => [])
    const hasSupported = books.some((b) => acceptedExts.has(b.format))
    const inDesk = stageEl.classList.contains('bt-desk')
    emptyDropBanner.hidden = inDesk || hasSupported
  }

  /** Whether an `api.library.add` call is coming from our own upload button vs the plugin outputting a new book. */
  let hostAddingInput = false

  // ---- Files drawer (download, read, translate, delete any local book)
  function openFilesDrawer() {
    openHostDialog({
      title: config.strings.filesTitle,
      width: 560,
      async open(container, close) {
        const render = async () => {
          const books = await listToolBooks()
          await refreshFilesBadge()
          if (!books.length) {
            container.replaceChildren(
              el('p', { class: 'ra-empty' }, config.strings.filesEmpty),
              el('div', { class: 'ra-buttons' }, el('button', { class: 'ghost', onclick: close }, config.strings.closeBtn)),
            )
            return
          }
          const rows = books.map((b) => {
            const canTranslate = Boolean(config.translateUrl && ['epub', 'fb2', 'fbz', 'txt', 'md', 'markdown'].includes(b.format))
            return el(
              'div',
              { class: 'tool-file-row' },
              el(
                'div',
                { class: 'tool-file-meta' },
                el('strong', {}, b.title),
                el('span', { class: 'ra-quiet' }, `${b.format.toUpperCase()} · ${formatSize(b.size)}${b.author ? ` · ${b.author}` : ''}`),
              ),
              el(
                'div',
                { class: 'tool-file-actions' },
                el('button', { class: 'ra-main', onclick: () => { close(); void reader.open(b.id) } }, config.strings.readBtn),
                el('button', { onclick: () => void downloadToolBook(b.id) }, config.strings.downloadBtn),
                canTranslate && config.translateUrl
                  ? el('a', { class: 'tool-file-link', href: `${config.translateUrl}?book=${encodeURIComponent(b.id)}` }, config.strings.translateBtn)
                  : null,
                el(
                  'button',
                  {
                    class: 'ghost ra-danger',
                    title: config.strings.deleteFileBtn,
                    'aria-label': config.strings.deleteFileBtn,
                    async onclick() {
                      await removeToolBook(b.id)
                      await render()
                      await showPage()
                    },
                  },
                  '✕',
                ),
              ),
            )
          })
          container.replaceChildren(
            el('div', { class: 'tool-file-list' }, ...rows),
            el(
              'div',
              { class: 'ra-buttons' },
              el(
                'button',
                {
                  class: 'ghost ra-danger',
                  async onclick() {
                    await clearToolBooks()
                    if (outputBar) outputBar.hidden = true
                    await render()
                    await showPage()
                  },
                },
                config.strings.clearFilesBtn,
              ),
              el('button', { class: 'ghost', onclick: close }, config.strings.closeBtn),
            ),
          )
        }
        await render()
      },
    })
  }
  filesBtn?.addEventListener('click', openFilesDrawer)

  // ---- Auto-generated Plugin Settings modal from `manifest.json`
  const settingsBtn = document.querySelector<HTMLButtonElement>('[data-tool-settings]')
  if (settingsBtn && (!manifest.settings || manifest.settings.length === 0)) {
    settingsBtn.hidden = true
  }
  settingsBtn?.addEventListener('click', () => {
    openHostDialog({
      title: `${manifest.name} — ${config.strings.settingsTitle}`,
      width: 480,
      open(container, close) {
        const fields = (manifest.settings ?? []).map((s) => {
          if (s.type === 'toggle') {
            const check = el('input', {
              type: 'checkbox',
              role: 'switch',
              checked: Boolean(settings[s.key]),
              onchange: () => void setSetting(s.key, (check as HTMLInputElement).checked),
            })
            return el(
              'div',
              { class: 'tool-setting-toggle' },
              el('div', {}, el('strong', {}, s.name), s.description ? el('p', { class: 'ra-quiet' }, s.description) : null),
              check,
            )
          }
          if (s.type === 'select') {
            const select = el(
              'select',
              { onchange: () => void setSetting(s.key, (select as HTMLSelectElement).value) },
              ...(s.options ?? []).map((opt) => el('option', { value: opt.value }, opt.name)),
            ) as HTMLSelectElement
            select.value = String(settings[s.key] ?? s.default)
            return el(
              'label',
              { class: 'ra-field' },
              el('span', { class: 'ra-field-label' }, s.name),
              select,
              s.description ? el('span', { class: 'ra-quiet' }, s.description) : null,
            )
          }
          const input = el('input', {
            type: s.type === 'number' ? 'number' : 'text',
            value: String(settings[s.key] ?? s.default ?? ''),
            onchange: () => void setSetting(s.key, s.type === 'number' ? Number((input as HTMLInputElement).value) : (input as HTMLInputElement).value),
          })
          return el('label', { class: 'ra-field' }, el('span', { class: 'ra-field-label' }, s.name), input)
        })
        container.replaceChildren(...fields, el('div', { class: 'ra-buttons' }, el('button', { class: 'ra-main', onclick: close }, config.strings.closeBtn)))
      },
    })
  })

  // ---- Local File Upload & Full-Window Drag-and-Drop
  const acceptedExts = new Set((config.acceptExtensions ?? []).map((e) => e.toLowerCase()))
  const uploadInput = document.querySelector<HTMLInputElement>('[data-tool-file-input]')
  const uploadBtn = document.querySelector<HTMLButtonElement>('[data-tool-upload]')
  const sampleBtn = document.querySelector<HTMLButtonElement>('[data-tool-sample]')
  const dropOverlay = document.getElementById('tool-drop-overlay')

  async function importAndOpenFile(name: string, bytes: Uint8Array) {
    const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
    if (acceptedExts.size && !acceptedExts.has(ext)) {
      await showNotice(config.strings.unsupportedFile)
      return
    }
    hostAddingInput = true
    try {
      const { book } = await addToolBook(name, bytes, { generatedBy: null })
      await refreshFilesBadge()
      await showPage({ id: book.id, tool: config.tool?.id })
    } catch (e) {
      console.error('Could not import file:', e)
      await showNotice(config.strings.unsupportedFile)
    } finally {
      hostAddingInput = false
    }
  }

  uploadBtn?.addEventListener('click', () => uploadInput?.click())
  document.querySelector<HTMLButtonElement>('[data-empty-upload]')?.addEventListener('click', () => uploadInput?.click())
  uploadInput?.addEventListener('change', async () => {
    const file = uploadInput.files?.[0]
    uploadInput.value = ''
    if (!file) return
    await importAndOpenFile(file.name, new Uint8Array(await file.arrayBuffer()))
  })

  const runSample = async (btn?: HTMLButtonElement | null) => {
    if (btn) btn.disabled = true
    try {
      await showNotice(config.strings.sampleLoading)
      const sample = config.pluginId !== 'BookTranslator' ? makeSamplePdf() : makeSampleEpub()
      await importAndOpenFile(sample.name, sample.bytes)
      await showNotice(config.strings.sampleReady)
    } finally {
      if (btn) btn.disabled = false
    }
  }
  sampleBtn?.addEventListener('click', () => void runSample(sampleBtn))
  const emptySampleBtn = document.querySelector<HTMLButtonElement>('[data-empty-sample]')
  emptySampleBtn?.addEventListener('click', () => void runSample(emptySampleBtn))

  if (emptyDropBanner) {
    new MutationObserver(() => void syncEmptyDropBanner()).observe(stageEl, { attributes: true, attributeFilter: ['class'] })
  }

  if (acceptedExts.size && dropOverlay) {
    let dragDepth = 0
    window.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      dragDepth++
      dropOverlay.hidden = false
    })
    window.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
    })
    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1)
      if (dragDepth === 0) dropOverlay.hidden = true
    })
    window.addEventListener('drop', (e) => {
      if (!e.dataTransfer?.files?.length) return
      e.preventDefault()
      dragDepth = 0
      dropOverlay.hidden = true
      const file = e.dataTransfer.files[0]
      if (file) void file.arrayBuffer().then((buf) => importAndOpenFile(file.name, new Uint8Array(buf)))
    })
  }

  // ---- Complete Readahead Plugin API surface
  const api = {
    manifest,
    app: {
      version: '0.18.0',
      language: config.lang,
      platform: 'web' as const,
      mobile: isMobile,
      folders: false,
      window: 'library' as const,
    },
    el,
    asset: (path: string) => `${pluginBase}${path}`,
    async thread(path: string): Promise<Worker> {
      const targetUrl = new URL(`${pluginBase}${path}`, window.location.href).href
      const worker = new Worker(getWorkerBootstrapUrl(), { type: 'module', name: path })
      const { port1, port2 } = new MessageChannel()
      let timer = 0
      try {
        await new Promise<void>((resolve, reject) => {
          port1.onmessage = ({ data }) => (data ? reject(new Error(`${path}: ${data}`)) : resolve())
          worker.onerror = (e) => {
            e.preventDefault()
            reject(new Error(`${path}: ${e.message || 'failed to start'}`))
          }
          timer = window.setTimeout(() => reject(new Error(`${path} timed out`)), 15_000)
          worker.postMessage(targetUrl, [port2])
        })
      } catch (e) {
        worker.terminate()
        throw e
      } finally {
        clearTimeout(timer)
        port1.close()
      }
      worker.onerror = null
      return worker
    },
    on: () => () => {},
    notice: showNotice,
    openDialog: openHostDialog,
    async saveFile(name: string, content: string | Uint8Array): Promise<boolean> {
      triggerFileDownload(name, content)
      return true
    },
    settings: {
      get: (key: string) => settings[key],
      set: setSetting,
      onChange(fn: (changed: string[]) => void) {
        settingListeners.add(fn)
        return () => void settingListeners.delete(fn)
      },
    },
    data: {
      load: () => loadPluginData(config.pluginId),
      save: (value: unknown) => savePluginData(config.pluginId, value),
      onChange: () => () => {},
    },
    items: {
      all: async () => loadItems(),
      async set(key: string, value: unknown) {
        const all = loadItems()
        if (value === null) delete all[key]
        else all[key] = value
        saveItems(all)
      },
      async remove(key: string) {
        const all = loadItems()
        delete all[key]
        saveItems(all)
      },
      onChange: () => () => {},
    },
    cache: {
      list: () => cacheList(config.pluginId),
      get: (key: string) => cacheGet(config.pluginId, key),
      set: (key: string, bytes: Uint8Array) => cacheSet(config.pluginId, key, bytes),
      remove: (key: string) => cacheRemove(config.pluginId, key),
      fetch: (key: string, url: string, opts?: { sha256?: string }) => cacheFetch(config.pluginId, allowedHosts, key, url, opts),
    },
    library: {
      books: () => listToolBooks(),
      async book(id: string) {
        const b = await getToolBook(id)
        if (!b) throw new Error('Book not found')
        return b
      },
      folders: async () => [],
      cover: (id: string) => getToolBookCover(id),
      file: (id: string) => getToolBookBytes(id),
      async open(id: string) {
        await reader.open(id)
      },
      async add(name: string, bytes: Uint8Array) {
        // Distinguish input PDF uploads (via PdfToEpub shelf's "+ Add a PDF") from converted/translated outputs.
        const isShelfInput = config.pluginId === 'PdfToEpub' && /\.pdf$/i.test(name) && stageEl.classList.contains('start')
        const isPluginOutput = !hostAddingInput && !isShelfInput
        const result = await addToolBook(name, bytes, { generatedBy: isPluginOutput ? config.pluginId : null })
        await refreshFilesBadge()
        await syncEmptyDropBanner()
        if (isPluginOutput) showOutputReady(result.book)
        return result
      },
      show: async () => {},
      remove: async (id: string) => {
        await removeToolBook(id)
        await refreshFilesBadge()
        return true
      },
    },
    reader: {
      book: async () => null,
      position: async () => null,
      goTo: async () => {},
      next: async () => {},
      previous: async () => {},
      text: async () => '',
      decorate: () => ({ remove: () => {}, refresh: async () => {} }),
      style: async () => {},
    },
    async fetch(rawUrl: string, options?: { method?: string; headers?: Record<string, string> | Headers; body?: string }) {
      const url = new URL(String(rawUrl))
      if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname)) {
        throw new Error(`Host not permitted by plugin manifest: ${url.hostname}`)
      }
      const res = await fetch(url.href, {
        method: options?.method ?? 'GET',
        headers: options?.headers,
        body: options?.body,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(30_000),
      })
      const bytes = new Uint8Array(await res.arrayBuffer())
      return {
        url: res.url,
        status: res.status,
        ok: res.ok,
        headers: res.headers,
        bytes: () => bytes,
        text: () => new TextDecoder().decode(bytes),
        json: () => JSON.parse(new TextDecoder().decode(bytes)),
      }
    },
    addPage(page: RegisteredPage) {
      mainPage = page
      return {
        remove: () => {
          if (mainPage === page) mainPage = null
        },
        show: async (given?: unknown) => {
          await showPage(given)
        },
        hide: async () => {
          await page.close?.()
          stageEl.replaceChildren()
        },
        openTab: async () => false,
        renameTab: async () => {},
        closeTab: async () => {},
      }
    },
    addBookAction: () => ({ remove: () => {} }),
    addSelectionAction: () => ({ remove: () => {} }),
    addCommand: () => ({ remove: () => {} }),
    addWidget: () => ({ remove: () => {}, refresh: async () => {} }),
    addPanel: () => ({ remove: () => {}, show: async () => {}, hide: async () => {} }),
    addSigns: () => ({ remove: () => {}, refresh: async () => {} }),
    addLibraryView: () => ({ remove: () => {} }),
  }

  try {
    await mod.default.onload(api)
    await refreshFilesBadge()
    const params = new URLSearchParams(window.location.search)
    const initialBookId = params.get('book')
    if (initialBookId) {
      const exists = await getToolBook(initialBookId)
      await showPage(exists ? { id: exists.id, tool: config.tool?.id } : null)
    } else if (config.tool && !config.tool.makes) {
      await syncEmptyDropBanner()
    } else if (config.tool) {
      await showPage({ tool: config.tool.id })
    } else {
      await showPage(null)
    }
  } catch (e) {
    console.error('Plugin onload failed:', e)
    showNotice(config.strings.failed)
  }
}
