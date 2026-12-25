// Interactive "How Long Will War and Peace Take You?" Reading vs. Listening Calculator
// Uses curated public-domain classics + 100% local in-browser EPUB word counting + real Kokoro TTS samples.
import type { FreeBook, KokoroSample } from '../lib/freeBooks'
import { countEpubWords, type LocalEpubStats } from './epubWordCount'

interface SampleMeta {
  text: string
  seconds: number
}

interface HowLongConfig {
  lang: string
  base: string
  webApp: string
  books: FreeBook[]
  samples: Record<KokoroSample, SampleMeta>
  strings: {
    wordsLabel: string
    pagesLabel: string
    listeningCardTitle: string
    hoursSaved: string
    finishBy: string
    kokoroHeading: string
    kokoroPlay: string
    kokoroStop: string
    openFreeBtn: string
    dropReading: string
    dropError: string
    copyResult: string
    copiedResult: string
  }
}

/** Natural base speech rate of Kokoro at 1.0× (~165 WPM). */
const BASE_LISTEN_WPM = 165
const SPEEDS = [1, 1.25, 1.5, 2, 2.5, 3, 4] as const

const fmt = (template: string, vars: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))

function formatDuration(hours: number): string {
  const mins = Math.max(1, Math.round(hours * 60))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h === 0) return `${m}m`
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

function formatFinishDate(hours: number, dailyMins: number, lang: string): string {
  const days = Math.max(1, Math.ceil((hours * 60) / Math.max(5, dailyMins)))
  const target = new Date(Date.now() + days * 86_400_000)
  try {
    return new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', year: target.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }).format(target)
  } catch {
    return target.toDateString()
  }
}

export function initHowLong(root: HTMLElement, config: HowLongConfig) {
  const s = config.strings
  const params = new URLSearchParams(window.location.search)
  const bySlug = new Map(config.books.map((b) => [b.slug, b]))

  let selectedFree: FreeBook = bySlug.get(params.get('book') || '') ?? config.books[0]!
  let localEpub: LocalEpubStats | null = null
  let readWpm = Math.min(600, Math.max(100, Number(params.get('wpm')) || 238))
  let dailyMins = 30
  let listenSpeed: number = 2

  // Elements
  const bookChips = [...root.querySelectorAll<HTMLButtonElement>('[data-book-slug]')]
  const dropZone = root.querySelector<HTMLElement>('[data-drop-zone]')!
  const fileInput = root.querySelector<HTMLInputElement>('[data-file-input]')!
  const dropStatus = root.querySelector<HTMLElement>('[data-drop-status]')!
  const clearLocalBtn = root.querySelector<HTMLButtonElement>('[data-clear-local]')!

  const activeTitle = root.querySelector<HTMLElement>('[data-active-title]')!
  const activeAuthor = root.querySelector<HTMLElement>('[data-active-author]')!
  const activeWords = root.querySelector<HTMLElement>('[data-active-words]')!
  const activePages = root.querySelector<HTMLElement>('[data-active-pages]')!

  const wpmSlider = root.querySelector<HTMLInputElement>('[data-wpm-slider]')!
  const wpmValue = root.querySelector<HTMLElement>('[data-wpm-value]')!
  const presetBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-wpm-preset]')]
  const dailySlider = root.querySelector<HTMLInputElement>('[data-daily-slider]')!
  const dailyValue = root.querySelector<HTMLElement>('[data-daily-value]')!
  const speedBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-listen-speed]')]

  const readTimeEl = root.querySelector<HTMLElement>('[data-read-time]')!
  const readFinishEl = root.querySelector<HTMLElement>('[data-read-finish]')!
  const listenTitleEl = root.querySelector<HTMLElement>('[data-listen-title]')!
  const listenTimeEl = root.querySelector<HTMLElement>('[data-listen-time]')!
  const listenFinishEl = root.querySelector<HTMLElement>('[data-listen-finish]')!
  const savedBadge = root.querySelector<HTMLElement>('[data-saved-badge]')!

  const workdaysEl = root.querySelector<HTMLElement>('[data-workdays]')!
  const moviesEl = root.querySelector<HTMLElement>('[data-movies]')!
  const commutesEl = root.querySelector<HTMLElement>('[data-commutes]')!

  const kokoroHeading = root.querySelector<HTMLElement>('[data-kokoro-heading]')!
  const kokoroQuote = root.querySelector<HTMLElement>('[data-kokoro-quote]')!
  const kokoroBtn = root.querySelector<HTMLButtonElement>('[data-kokoro-play]')!
  const kokoroBar = root.querySelector<HTMLElement>('[data-kokoro-progress]')!

  const freeActionWrap = root.querySelector<HTMLElement>('[data-free-action]')!
  const openFreeBtn = root.querySelector<HTMLButtonElement>('[data-open-free]')!
  const localActionWrap = root.querySelector<HTMLElement>('[data-local-action]')!
  const copyBtn = root.querySelector<HTMLButtonElement>('[data-copy-summary]')!

  // Embedded free-book reader modal (same architecture as /cozy, strictly allowlisted free books only)
  const overlay = document.getElementById('calc-reader') as HTMLElement
  const readerTitle = document.getElementById('calc-reader-title') as HTMLElement
  const readerAuthor = document.getElementById('calc-reader-author') as HTMLElement
  const readerExternal = document.getElementById('calc-reader-external') as HTMLAnchorElement
  const readerFrameHost = document.getElementById('calc-reader-frame-host') as HTMLElement
  const readerBackBtn = document.getElementById('calc-reader-back') as HTMLButtonElement
  let iframe: HTMLIFrameElement | null = null
  let iframeReady = false

  function closeReader() {
    overlay.hidden = true
  }
  readerBackBtn.addEventListener('click', closeReader)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !overlay.hidden) closeReader()
  })
  window.addEventListener('message', (e) => {
    const data = e.data as { type?: string } | null
    if (data?.type === 'readahead-embed-ready') iframeReady = true
    if (data?.type === 'readahead-embed-close') closeReader()
  })

  function openFreeClassic(book: FreeBook) {
    stopAudio()
    readerTitle.textContent = book.title
    readerAuthor.textContent = book.author
    const cleanWebApp = config.webApp.replace(/\/$/, '')
    readerExternal.href = `${cleanWebApp}/?book=${encodeURIComponent(book.slug)}`
    const embedUrl = `${cleanWebApp}/?book=${encodeURIComponent(book.slug)}&embed=1`
    if (!iframe) {
      iframe = document.createElement('iframe')
      iframe.title = `${book.title} — Readahead`
      iframe.className = 'calc-iframe'
      iframe.setAttribute('allow', 'clipboard-read; clipboard-write')
      iframe.src = embedUrl
      readerFrameHost.replaceChildren(iframe)
    } else if (iframeReady && iframe.contentWindow) {
      iframe.contentWindow.postMessage({ type: 'readahead-open-free-book', slug: book.slug }, '*')
    } else {
      iframe.src = embedUrl
    }
    overlay.hidden = false
  }

  // ---- Real Kokoro audio player with live speed switching & word highlighting

  const audio = new Audio()
  audio.preload = 'none'
  let playing = false
  let activeSampleSlug: KokoroSample = selectedFree.sample
  let quoteSpans: HTMLSpanElement[] = []
  let rafId = 0

  function renderQuoteWords(sampleSlug: KokoroSample) {
    const meta = config.samples[sampleSlug] ?? config.samples['war-and-peace']
    const words = meta.text.split(/\s+/)
    quoteSpans = words.map((w) => {
      const span = document.createElement('span')
      span.textContent = w
      return span
    })
    kokoroQuote.replaceChildren()
    quoteSpans.forEach((span, i) => {
      if (i > 0) kokoroQuote.append(' ')
      kokoroQuote.append(span)
    })
  }

  function updateAudioProgress() {
    if (!playing) return
    const dur = audio.duration || config.samples[activeSampleSlug]?.seconds || 5
    const ratio = Math.min(1, Math.max(0, audio.currentTime / dur))
    kokoroBar.style.width = `${(ratio * 100).toFixed(1)}%`
    const activeIdx = Math.min(quoteSpans.length - 1, Math.floor(ratio * quoteSpans.length))
    quoteSpans.forEach((el, idx) => el.classList.toggle('is-spoken', idx <= activeIdx))
    rafId = requestAnimationFrame(updateAudioProgress)
  }

  function stopAudio() {
    playing = false
    cancelAnimationFrame(rafId)
    audio.pause()
    audio.currentTime = 0
    kokoroBar.style.width = '0%'
    quoteSpans.forEach((el) => el.classList.remove('is-spoken'))
    kokoroBtn.textContent = fmt(s.kokoroPlay, { speed: listenSpeed })
  }

  audio.addEventListener('ended', stopAudio)
  audio.addEventListener('error', stopAudio)

  kokoroBtn.addEventListener('click', () => {
    if (playing) {
      stopAudio()
      return
    }
    const targetSample = localEpub ? 'war-and-peace' : selectedFree.sample
    const src = `${config.base}audio/kokoro-${targetSample}.mp3`
    if (activeSampleSlug !== targetSample || !audio.src.endsWith(src)) {
      activeSampleSlug = targetSample
      audio.src = src
      renderQuoteWords(targetSample)
    }
    audio.preservesPitch = true
    audio.playbackRate = listenSpeed
    audio.currentTime = 0
    playing = true
    kokoroBtn.textContent = s.kokoroStop
    audio.play().then(
      () => {
        rafId = requestAnimationFrame(updateAudioProgress)
      },
      () => stopAudio(),
    )
  })

  // ---- Render state

  let currentSummary = ''

  function render() {
    const title = localEpub ? localEpub.title : selectedFree.title
    const author = localEpub ? localEpub.author : `${selectedFree.author} (${selectedFree.year})`
    const words = localEpub ? localEpub.words : selectedFree.words
    const pages = localEpub ? localEpub.pages : selectedFree.pages

    activeTitle.textContent = title
    activeAuthor.textContent = author
    activeWords.textContent = `${words.toLocaleString()} ${s.wordsLabel}`
    activePages.textContent = `${pages.toLocaleString()} ${s.pagesLabel}`

    wpmSlider.value = String(readWpm)
    wpmValue.textContent = `${readWpm} WPM`
    dailySlider.value = String(dailyMins)
    dailyValue.textContent = `${dailyMins}`

    for (const btn of bookChips) {
      btn.classList.toggle('is-active', !localEpub && btn.dataset.bookSlug === selectedFree.slug)
    }
    for (const btn of speedBtns) {
      btn.classList.toggle('is-active', Number(btn.dataset.listenSpeed) === listenSpeed)
    }

    const readHours = words / (readWpm * 60)
    const listenWpm = BASE_LISTEN_WPM * listenSpeed
    const listenHours = words / (listenWpm * 60)

    readTimeEl.textContent = formatDuration(readHours)
    readFinishEl.textContent = fmt(s.finishBy, { min: dailyMins, date: formatFinishDate(readHours, dailyMins, config.lang) })

    listenTitleEl.textContent = fmt(s.listeningCardTitle, { speed: listenSpeed })
    listenTimeEl.textContent = formatDuration(listenHours)
    listenFinishEl.textContent = fmt(s.finishBy, { min: dailyMins, date: formatFinishDate(listenHours, dailyMins, config.lang) })

    const diffHours = readHours - listenHours
    if (diffHours > 0.25) {
      savedBadge.hidden = false
      savedBadge.textContent = fmt(s.hoursSaved, { time: formatDuration(diffHours) })
    } else {
      savedBadge.hidden = true
    }

    workdaysEl.textContent = (readHours / 8).toFixed(1)
    moviesEl.textContent = String(Math.max(1, Math.round(readHours / 2)))
    commutesEl.textContent = String(Math.max(1, Math.round(listenHours * 2)))

    kokoroHeading.textContent = fmt(s.kokoroHeading, { speed: listenSpeed })
    if (!playing) {
      kokoroBtn.textContent = fmt(s.kokoroPlay, { speed: listenSpeed })
      const sampleSlug = localEpub ? 'war-and-peace' : selectedFree.sample
      if (sampleSlug !== activeSampleSlug || !quoteSpans.length) {
        activeSampleSlug = sampleSlug
        renderQuoteWords(sampleSlug)
      }
    } else {
      audio.playbackRate = listenSpeed
    }

    freeActionWrap.hidden = !!localEpub
    localActionWrap.hidden = !localEpub
    clearLocalBtn.hidden = !localEpub
    if (!localEpub) {
      openFreeBtn.textContent = fmt(s.openFreeBtn, { title: selectedFree.title })
    }

    currentSummary = `${title} (${words.toLocaleString()} words): ${formatDuration(readHours)} reading at ${readWpm} WPM, or ${formatDuration(listenHours)} listening at ${listenSpeed}× with Readahead's offline Kokoro voice. https://readaheadnow.com/how-long`
  }

  // ---- Events

  for (const btn of bookChips) {
    btn.addEventListener('click', () => {
      const found = bySlug.get(btn.dataset.bookSlug || '')
      if (!found) return
      localEpub = null
      dropStatus.textContent = ''
      selectedFree = found
      stopAudio()
      render()
    })
  }

  wpmSlider.addEventListener('input', () => {
    readWpm = Number(wpmSlider.value)
    render()
  })
  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      readWpm = Number(btn.dataset.wpmPreset)
      render()
    })
  }
  dailySlider.addEventListener('input', () => {
    dailyMins = Number(dailySlider.value)
    render()
  })
  for (const btn of speedBtns) {
    btn.addEventListener('click', () => {
      const next = Number(btn.dataset.listenSpeed)
      if (SPEEDS.includes(next as (typeof SPEEDS)[number])) {
        listenSpeed = next
        render()
      }
    })
  }

  openFreeBtn.addEventListener('click', () => {
    if (!localEpub) openFreeClassic(selectedFree)
  })

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentSummary)
      copyBtn.textContent = s.copiedResult
      setTimeout(() => (copyBtn.textContent = s.copyResult), 2000)
    } catch {}
  })

  clearLocalBtn.addEventListener('click', () => {
    localEpub = null
    dropStatus.textContent = ''
    fileInput.value = ''
    render()
  })

  async function handleEpubFile(file: File | undefined) {
    if (!file) return
    dropStatus.textContent = s.dropReading
    try {
      localEpub = await countEpubWords(file)
      dropStatus.textContent = ''
      stopAudio()
      render()
    } catch {
      dropStatus.textContent = s.dropError
    }
  }

  fileInput.addEventListener('change', () => void handleEpubFile(fileInput.files?.[0]))
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault()
    dropZone.classList.add('is-drag')
  })
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('is-drag'))
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault()
    dropZone.classList.remove('is-drag')
    void handleEpubFile(e.dataTransfer?.files?.[0])
  })

  render()
}
