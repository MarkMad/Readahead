// Book Translator: offline neural translation of EPUB, FB2, TXT, and Markdown books inside Readahead.
// Flow: click Translate -> select language -> wait (offline worker thread) -> save as a new EPUB in your library.

import { SUPPORTED_FORMATS, inspectBook, startTranslationJob } from './book/translate.js'
import { LOOK } from './look.js'
import { openDesk } from './view/desk.js'
import { openModelsDialog } from './view/models.js'
import { openShelf } from './view/shelf.js'
import { formatEta, wordsIn } from './words.js'

let cleanup = null

export default {
  async onload(api) {
    const { el, app } = api
    const t = wordsIn(app.language)
    document.head.append(el('style', {}, LOOK))

    let activeJob = null
    let activeParsed = null
    let view = null
    let container = null
    let turn = 0

    function clear() {
      view?.close?.()
      view = null
      container?.classList.remove('bt-start', 'bt-desk')
      container?.replaceChildren()
    }

    const showModels = (onChanged) => openModelsDialog(api, t, { onChanged })

    async function showShelf() {
      const mine = ++turn
      clear()
      const books = await api.library.books()
      if (mine !== turn || !container) return
      view = openShelf(api, t, container, {
        books,
        job: activeJob,
        onPick: (book) => showBook(book),
        onOpenJob: () => activeJob && showBook(activeJob.book, { knownParsed: activeParsed }),
        onModels: () => showModels(),
      })
    }

    const isLiveJob = (job) => Boolean(job && ['loading', 'translating', 'paused', 'ready', 'saving'].includes(job.state))

    async function showBook(book, { knownParsed = null, fresh = false } = {}) {
      const mine = ++turn
      clear()
      const fmt = String(book.format ?? '').toLowerCase()
      if (!SUPPORTED_FORMATS.includes(fmt)) {
        container.replaceChildren(
          el('div', { class: 'ra-empty' }, el('p', {}, t.unsupportedFormat), el('button', { class: 'ghost', onclick: showShelf }, t.allBooks)),
        )
        return
      }

      if (fresh && activeJob?.book.id === book.id) {
        if (isLiveJob(activeJob)) activeJob.cancel()
        activeJob = null
        activeParsed = null
      }

      const resumeJob = !fresh && isLiveJob(activeJob) && activeJob.book.id === book.id ? activeJob : null
      let parsed = knownParsed
      if (!parsed) {
        if (resumeJob && activeParsed) {
          parsed = activeParsed
        } else {
          container.replaceChildren(el('div', { class: 'ra-empty' }, el('p', { role: 'status' }, t.opening)))
          try {
            parsed = await inspectBook(api, book)
          } catch (e) {
            if (mine !== turn || !container) return
            console.warn('Could not open book for translation:', e)
            container.replaceChildren(
              el('div', { class: 'ra-empty' }, el('p', {}, t.openFailed), el('button', { class: 'ghost', onclick: showShelf }, t.allBooks)),
            )
            return
          }
        }
      }
      if (mine !== turn || !container) return

      view = openDesk(api, t, container, {
        book,
        parsed,
        job: resumeJob,
        onStartJob(options) {
          if (isLiveJob(activeJob)) activeJob.cancel()
          activeParsed = parsed
          activeJob = startTranslationJob(api, book, parsed, {
            ...options,
            onUpdate(job) {
              scheduleWidget()
              if (!container && job.state === 'ready') {
                api.notice(`${t.readyToSave}: “${job.suggestedTitle}”`)
              }
            },
          })
          scheduleWidget()
          return activeJob
        },
        onTranslateAgain: () => showBook(book, { fresh: true }),
        onBack: showShelf,
        onModels: showModels,
        onOpenBook: (id) => api.library.open(id),
      })
    }

    const page = api.addPage({
      id: 'translate',
      name: t.name,
      icon: 'translate',
      where: 'library',
      async open(place, given) {
        container = place
        const book = given?.id ? await api.library.book(given.id).catch(() => null) : null
        if (book) await showBook(book)
        else await showShelf()
      },
      close() {
        turn++
        clear()
        container = null
      },
    })

    // Book ⋯ menu / right-click action: click -> Translate -> select language -> wait -> save
    api.addBookAction({
      id: 'translate-book',
      name: t.translateBook,
      icon: 'translate',
      formats: SUPPORTED_FORMATS,
      run: (book) => page.show({ id: book.id }),
    })

    // Command while reading a book
    api.addCommand({
      id: 'translate-current',
      name: t.translateCurrent,
      icon: 'translate',
      where: 'book',
      async run() {
        const book = await api.reader.book()
        if (!book) return
        if (!SUPPORTED_FORMATS.includes(String(book.format ?? '').toLowerCase())) {
          await api.notice(t.unsupportedFormat)
          return
        }
        await page.show({ id: book.id })
      },
    })

    // Command to manage offline models directly
    api.addCommand({
      id: 'offline-models',
      name: t.models,
      icon: 'globe',
      run: () => showModels(),
    })

    // Library top widget showing background translation progress and "ready to save" prompt
    const widget =
      app.window === 'library' &&
      api.addWidget({
        id: 'translating',
        name: t.name,
        icon: 'translate',
        render() {
          const job = activeJob
          if (!job || job.state === 'saved' || job.state === 'cancelled' || job.state === 'failed') return null
          const part = job.total ? job.done / job.total : 0
          const eta = job.state === 'translating' ? formatEta(t, job.etaMs) : ''
          const line =
            job.state === 'ready'
              ? `${t.readyToSave} — ${t.saveToLibrary}`
              : job.state === 'paused'
                ? `${t.paused} · ${t.paraOf(job.done, job.total)}`
                : job.state === 'loading'
                  ? t.loadingModel
                  : [t.paraOf(job.done, job.total), eta].filter(Boolean).join(' · ')
          return {
            book: job.book.id,
            label: `${t.name} (${job.from.toUpperCase()} → ${job.to.toUpperCase()})`,
            title: job.book.title,
            text: line,
            progress: job.state === 'ready' ? 1 : part,
            open: () => page.show({ id: job.book.id }),
          }
        },
      })

    let wasShown = false
    let widgetTimer = 0
    function scheduleWidget() {
      if (!widget) return
      const active = Boolean(activeJob && !['saved', 'cancelled', 'failed'].includes(activeJob.state))
      if (!active && !wasShown) return
      const draw = () => {
        widgetTimer = 0
        wasShown = active
        widget.refresh()
      }
      if (active !== wasShown || activeJob?.state === 'ready' || activeJob?.state === 'paused') {
        clearTimeout(widgetTimer)
        draw()
      } else {
        widgetTimer ||= setTimeout(draw, 1000)
      }
    }

    cleanup = () => {
      clearTimeout(widgetTimer)
      activeJob?.cancel()
      activeJob = null
    }
  },
  onunload() {
    cleanup?.()
    cleanup = null
  },
}
