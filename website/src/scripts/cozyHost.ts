// Standalone Readahead Plugin Host Shim for readaheadnow.com/cozy.
// Loads the unmodified Library3D plugin (synced into /cozy-lib3d/) with 12 verified public-domain classics and opens
// any picked book straight into the embedded Readahead web reader (free allowlisted slugs only).
import type { FreeBook } from '../lib/freeBooks'

interface CozyConfig {
  lang: string
  base: string
  webApp: string
  books: FreeBook[]
  folders: { id: string; name: string }[]
  strings: {
    backToRoom: string
    openFullApp: string
    freeEdition: string
    loadingBook: string
    failed: string
  }
}

interface ManifestSetting {
  key: string
  default: unknown
}

const DATA_KEY = 'ra-cozy-data-v1'
const SETTINGS_KEY = 'ra-cozy-settings-v1'

/** DOM helper matching Readahead's plugin runtime (`src/lib/plugins/frame/runtime.js`). */
function el(tag: string, attributes?: Record<string, unknown>, ...children: unknown[]): HTMLElement {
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

/** Paint a rich clothbound hardcover art canvas for each public-domain classic (instant, zero third-party requests). */
function makeClassicCover(book: FreeBook): Promise<Blob | null> {
  const w = 512
  const h = 768
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve(null)

  const [r, g, b] = book.color
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, `rgb(${Math.min(255, r + 18)} ${Math.min(255, g + 16)} ${Math.min(255, b + 14)})`)
  grad.addColorStop(0.55, `rgb(${r} ${g} ${b})`)
  grad.addColorStop(1, `rgb(${Math.max(0, r - 24)} ${Math.max(0, g - 22)} ${Math.max(0, b - 20)})`)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  // Subtle linen cloth weave
  ctx.fillStyle = 'rgb(255 255 255 / 0.035)'
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1)
  ctx.fillStyle = 'rgb(0 0 0 / 0.045)'
  for (let x = 0; x < w; x += 5) ctx.fillRect(x, 0, 1, h)
  // Spine crease shadow on left edge
  const crease = ctx.createLinearGradient(0, 0, 34, 0)
  crease.addColorStop(0, 'rgb(0 0 0 / 0.36)')
  crease.addColorStop(0.5, 'rgb(255 255 255 / 0.08)')
  crease.addColorStop(1, 'rgb(0 0 0 / 0)')
  ctx.fillStyle = crease
  ctx.fillRect(0, 0, 34, h)

  const gold = 'rgb(232 199 124 / 0.88)'
  const ink = '#f6ecd7'
  ctx.strokeStyle = gold
  ctx.lineWidth = 4
  ctx.strokeRect(32, 32, w - 64, h - 64)
  ctx.lineWidth = 1.5
  ctx.strokeRect(44, 44, w - 88, h - 88)

  // Corner diamonds
  ctx.fillStyle = gold
  for (const [cx, cy] of [[44, 44], [w - 44, 44], [44, h - 44], [w - 44, h - 44]]) {
    ctx.beginPath()
    ctx.moveTo(cx, cy - 8)
    ctx.lineTo(cx + 8, cy)
    ctx.lineTo(cx, cy + 8)
    ctx.lineTo(cx - 8, cy)
    ctx.closePath()
    ctx.fill()
  }

  // Year badge
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = gold
  ctx.font = '600 20px Georgia, "Times New Roman", serif'
  ctx.fillText(String(book.year), w / 2, 112)

  // Ornament line
  ctx.fillRect(w / 2 - 44, 138, 88, 1.5)

  // Title wrapped nicely
  const shortTitle = book.title.length > 36 ? book.title.split(/\s*[;:]\s*/)[0] : book.title
  const fontSize = shortTitle.length > 22 ? 44 : shortTitle.length > 14 ? 52 : 60
  ctx.font = `700 ${fontSize}px Georgia, "Times New Roman", serif`
  ctx.fillStyle = ink
  const words = shortTitle.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > w - 136) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  const lh = fontSize * 1.2
  const startY = 320 - ((lines.length - 1) * lh) / 2
  lines.forEach((l, i) => ctx.fillText(l, w / 2, startY + i * lh))

  // Center diamond ornament
  const midY = startY + lines.length * lh + 26
  ctx.fillStyle = gold
  ctx.fillRect(w / 2 - 58, midY, 116, 1.5)
  ctx.beginPath()
  ctx.arc(w / 2, midY + 0.75, 4.5, 0, Math.PI * 2)
  ctx.fill()

  // Author
  ctx.fillStyle = ink
  ctx.font = 'italic 28px Georgia, "Times New Roman", serif'
  ctx.fillText(book.author, w / 2, 560)

  // Subtle public-domain edition stamp
  ctx.fillStyle = 'rgb(246 236 215 / 0.58)'
  ctx.font = '600 13px system-ui, -apple-system, sans-serif'
  ctx.fillText('PUBLIC DOMAIN · READAHEAD', w / 2, h - 78)

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'))
}

export async function mountCozyRoom(stageEl: HTMLElement, config: CozyConfig) {
  const libBase = `${config.base}cozy-lib3d/`
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 1024)
  document.documentElement.classList.toggle('mobile', isMobile)
  document.documentElement.classList.toggle('no-motion', window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  const noticeEl = document.getElementById('cozy-notice')
  let noticeTimer = 0
  const showNotice = (msg: string) => {
    if (!noticeEl) return
    noticeEl.textContent = msg
    noticeEl.hidden = false
    clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => (noticeEl.hidden = true), 3800)
  }

  // Load manifest defaults & plugin module directly from synced Library3D files
  const [manifest, mod] = await Promise.all([
    fetch(`${libBase}manifest.json`).then((r) => r.json()) as Promise<{ id: string; name: string; version: string; settings?: ManifestSetting[] }>,
    import(/* @vite-ignore */ `${libBase}main.js`),
  ])

  const defaults: Record<string, unknown> = {}
  for (const s of manifest.settings ?? []) defaults[s.key] = s.default
  // Evening rain with warm walnut & sage shows off the fireplace, rain window, lamp, and cat right away.
  defaults.light = 'evening'
  defaults.weather = 'rain'

  let settings: Record<string, unknown> = { ...defaults }
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null')
    if (saved && typeof saved === 'object') settings = { ...defaults, ...saved }
  } catch {}

  const settingListeners = new Set<(changed: string[]) => void>()
  const coverCache = new Map<string, Promise<Blob | null>>()
  const now = Date.now()

  // Map our 12 allowlisted classics into Readahead's Book plugin data shape.
  // Pride and Prejudice sits beside the armchair on the side table as the "currently reading" book.
  const pluginBooks = config.books.map((b, idx) => ({
    id: b.slug,
    title: b.title,
    author: b.author,
    format: 'epub',
    addedAt: now - (config.books.length - idx) * 86_400_000,
    lastReadAt: b.slug === 'pride-and-prejudice' ? now - 60_000 : null,
    location: null,
    progress: b.slug === 'pride-and-prejudice' ? 0.14 : 0,
    page: null,
    totalPages: b.pages,
    read: null,
    tags: [b.folder],
    series: '',
    seriesIndex: '',
    publisher: 'Project Gutenberg',
    language: 'en',
    published: String(b.year),
    isbn: '',
    description: `${b.description} (${b.words.toLocaleString()} words · free public-domain edition)`,
    folder: b.folder,
  }))
  const bySlug = new Map(config.books.map((b) => [b.slug, b]))

  // ---- Embedded Free-Book Reader Overlay

  const overlay = document.getElementById('cozy-reader') as HTMLElement
  const readerTitle = document.getElementById('cozy-reader-title') as HTMLElement
  const readerAuthor = document.getElementById('cozy-reader-author') as HTMLElement
  const readerExternal = document.getElementById('cozy-reader-external') as HTMLAnchorElement
  const readerFrameHost = document.getElementById('cozy-reader-frame-host') as HTMLElement
  const readerBackBtn = document.getElementById('cozy-reader-back') as HTMLButtonElement

  let iframe: HTMLIFrameElement | null = null
  let iframeReady = false
  let activePlace: { open(el: HTMLElement): void; close?(): void } | null = null
  let readerOpen = false

  function closeReader() {
    if (!readerOpen) return
    readerOpen = false
    overlay.hidden = true
    document.body.classList.remove('reading-open')
    // Remount the 3D room so Library3D plays its native "put the book back onto its shelf" animation.
    if (activePlace) {
      stageEl.replaceChildren()
      activePlace.open(stageEl)
    }
  }

  readerBackBtn.addEventListener('click', closeReader)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && readerOpen) closeReader()
  })
  window.addEventListener('message', (e) => {
    const data = e.data as { type?: string } | null
    if (data?.type === 'readahead-embed-ready') iframeReady = true
    if (data?.type === 'readahead-embed-close') closeReader()
  })

  function openFreeBook(slug: string) {
    const book = bySlug.get(slug)
    if (!book) return
    // Pause WebGL + ambient audio while reading so the phone/laptop stays cool and quiet.
    activePlace?.close?.()
    readerTitle.textContent = book.title
    readerAuthor.textContent = book.author
    const cleanWebApp = config.webApp.replace(/\/$/, '')
    const directUrl = `${cleanWebApp}/?book=${encodeURIComponent(book.slug)}`
    const embedUrl = `${cleanWebApp}/?book=${encodeURIComponent(book.slug)}&embed=1`
    readerExternal.href = directUrl

    if (!iframe) {
      iframe = document.createElement('iframe')
      iframe.title = `${book.title} — Readahead`
      iframe.className = 'cozy-iframe'
      iframe.setAttribute('allow', 'clipboard-read; clipboard-write')
      iframe.src = embedUrl
      readerFrameHost.replaceChildren(iframe)
    } else if (iframeReady && iframe.contentWindow) {
      iframe.title = `${book.title} — Readahead`
      iframe.contentWindow.postMessage({ type: 'readahead-open-free-book', slug: book.slug }, '*')
    } else {
      iframe.title = `${book.title} — Readahead`
      iframe.src = embedUrl
    }

    readerOpen = true
    overlay.hidden = false
    document.body.classList.add('reading-open')
  }

  // ---- Plugin API surface

  const api = {
    manifest,
    app: { language: config.lang, mobile: isMobile, window: 'library', folders: false },
    el,
    asset: (path: string) => `${libBase}${path}`,
    async thread(path: string) {
      return new Worker(new URL(`${libBase}${path}`, window.location.href), { type: 'module', name: path })
    },
    on: () => () => {},
    notice: showNotice,
    settings: {
      get: (key: string) => settings[key],
      set(key: string, value: unknown) {
        if (settings[key] === value) return
        settings[key] = value
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
        } catch {}
        for (const fn of settingListeners) fn([key])
      },
      onChange(fn: (changed: string[]) => void) {
        settingListeners.add(fn)
        return () => void settingListeners.delete(fn)
      },
    },
    data: {
      async load() {
        try {
          return JSON.parse(localStorage.getItem(DATA_KEY) || 'null')
        } catch {
          return null
        }
      },
      async save(value: unknown) {
        try {
          // Don't persist huge cover caches; keep room lighting/sound preferences snappy.
          const v = value && typeof value === 'object' ? { ...(value as Record<string, unknown>), covers: {} } : value
          localStorage.setItem(DATA_KEY, JSON.stringify(v))
        } catch {}
      },
      onChange: () => () => {},
    },
    library: {
      books: async () => pluginBooks,
      folders: async () => config.folders,
      cover: (id: string) => {
        const book = bySlug.get(id)
        if (!book) return Promise.resolve(null)
        let pending = coverCache.get(id)
        if (!pending) {
          pending = makeClassicCover(book)
          coverCache.set(id, pending)
        }
        return pending
      },
      open: async (id: string) => openFreeBook(id),
    },
    addLibraryView(place: { open(el: HTMLElement): void; close?(): void }) {
      activePlace = place
      place.open(stageEl)
      return { remove: () => place.close?.() }
    },
    addPage(place: { open(el: HTMLElement): void; close?(): void }) {
      activePlace = place
      place.open(stageEl)
      return { remove: () => place.close?.() }
    },
  }

  try {
    await mod.default.onload(api)
  } catch (e) {
    console.error(e)
    showNotice(config.strings.failed)
  }
}
