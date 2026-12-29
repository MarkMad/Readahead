// Unified book inspection and background translation job controller.
// Supports EPUB, FB2, FBZ, TXT, and Markdown, producing a ready-to-save translated EPUB.

import { openTranslator } from '../engine/runner.js'
import { openEpub } from './epub.js'
import { openFb2 } from './fb2.js'
import { openTextBook } from './text.js'

export const SUPPORTED_FORMATS = ['epub', 'fb2', 'fbz', 'txt', 'md', 'markdown']

/** Open and inspect a book from Readahead's library (detecting its language and chapter/paragraph count). */
export async function inspectBook(api, book) {
  const format = String(book.format ?? '').toLowerCase()
  if (!SUPPORTED_FORMATS.includes(format)) {
    throw new Error(`Unsupported book format: ${format}`)
  }
  const bytes = await api.library.file(book.id)
  if (format === 'epub') return openEpub(bytes, book)
  if (format === 'fb2' || format === 'fbz') return openFb2(bytes, format, book)
  return openTextBook(bytes, format, book)
}

/**
 * Start a controllable translation job for an inspected book.
 * States: `'loading'` -> `'translating'` | `'paused'` -> `'ready'` (awaiting Save) -> `'saving'` -> `'saved'` | `'cancelled'` | `'failed'`.
 */
export function startTranslationJob(api, book, parsed, { from, to, tier = 'fast', beamSize = 1, bilingual = false, onUpdate }) {
  const listeners = new Set()
  if (onUpdate) listeners.add(onUpdate)

  let paused = false
  let cancelled = false
  let resumeWaiter = null
  let translator = null

  const job = {
    book,
    from,
    to,
    tier,
    bilingual,
    state: 'loading',
    done: 0,
    total: parsed.totalUnits,
    chapterIndex: 0,
    chapterCount: parsed.chapters.length,
    startedAt: 0,
    elapsedMs: 0,
    etaMs: null,
    previewSource: '',
    previewTarget: '',
    currentSource: '',
    suggestedTitle: parsed.title || book.title,
    suggestedAuthor: parsed.author || book.author || '',
    epubBytes: null,
    savedBook: null,
    error: null,
    listen(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    pause() {
      if (job.state !== 'translating') return
      paused = true
      job.state = 'paused'
      emit()
    },
    resume() {
      if (job.state !== 'paused') return
      paused = false
      job.state = 'translating'
      resumeWaiter?.()
      resumeWaiter = null
      emit()
    },
    cancel() {
      cancelled = true
      paused = false
      resumeWaiter?.()
      resumeWaiter = null
      translator?.close()
      translator = null
      if (job.state !== 'saved' && job.state !== 'failed') {
        job.state = 'cancelled'
        emit()
      }
    },
    async save({ title, author }) {
      if (job.state !== 'ready') return null
      job.state = 'saving'
      emit()
      try {
        const finalTitle = (title || job.suggestedTitle || book.title).trim()
        const finalAuthor = (author ?? job.suggestedAuthor ?? '').trim()
        const bytes = await parsed.build({ title: finalTitle, author: finalAuthor, targetLang: to, bilingual })
        job.epubBytes = bytes
        const safeName = `${finalTitle.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim() || 'Translated'}.epub`
        const { book: added } = await api.library.add(safeName, bytes)
        job.savedBook = added
        job.state = 'saved'
        emit()
        return added
      } catch (e) {
        job.error = e instanceof Error ? e.message : String(e)
        job.state = 'ready'
        emit()
        throw e
      }
    },
  }

  function emit() {
    for (const fn of listeners) fn(job)
  }

  const waitIfPaused = async () => {
    while (paused && !cancelled) {
      await new Promise((resolve) => {
        resumeWaiter = resolve
      })
    }
  }

  ;(async () => {
    try {
      translator = await openTranslator(api, { from, to, tier, beamSize })
      if (cancelled) {
        translator.close()
        return
      }
      job.state = 'translating'
      job.startedAt = Date.now()
      emit()

      // Translate title first so the Save screen already has a localized suggested title.
      if (parsed.title) {
        const [trTitle] = await translator.translateBatch([parsed.title], { shouldStop: () => cancelled, waitIfPaused })
        if (!cancelled && trTitle?.trim()) job.suggestedTitle = trTitle.trim()
      }

      let doneSoFar = 0
      let activeMs = 0
      let segmentStart = Date.now()

      for (let c = 0; c < parsed.chapters.length; c++) {
        if (cancelled) break
        await waitIfPaused()
        if (cancelled) break
        job.chapterIndex = c + 1
        const chapter = parsed.chapters[c]
        if (!chapter.units.length) continue

        const texts = chapter.units.map((u) => u.text)
        let lastChapterDone = 0
        segmentStart = Date.now()
        const translated = await translator.translateBatch(texts, {
          shouldStop: () => cancelled,
          waitIfPaused: async () => {
            if (!paused) return
            activeMs += Date.now() - segmentStart
            await waitIfPaused()
            segmentStart = Date.now()
          },
          onStart(source) {
            if (source) {
              job.currentSource = source.slice(0, 260)
              emit()
            }
          },
          onUnit(chDone, _chTotal, item) {
            const delta = chDone - lastChapterDone
            lastChapterDone = chDone
            doneSoFar += delta
            job.done = doneSoFar
            const elapsed = activeMs + (Date.now() - segmentStart)
            job.elapsedMs = elapsed
            if (doneSoFar >= 3 && job.total > doneSoFar) {
              job.etaMs = Math.round((elapsed / doneSoFar) * (job.total - doneSoFar))
            }
            if (item?.source && item?.target) {
              job.previewSource = item.source.slice(0, 320)
              job.previewTarget = item.target.slice(0, 320)
            }
            emit()
          },
        })
        activeMs += Date.now() - segmentStart
        if (cancelled) break

        for (let i = 0; i < chapter.units.length; i++) {
          const out = translated[i] ?? texts[i]
          chapter.units[i].apply(out, bilingual)
        }
        emit()
      }

      translator.close()
      translator = null
      if (cancelled) return

      // Pre-build once to show final size, or build on Save (pre-building takes ~200ms and lets user see exact MB!).
      job.done = job.total
      job.etaMs = 0
      job.state = 'ready'
      emit()
    } catch (e) {
      translator?.close()
      translator = null
      if (cancelled) return
      job.error = e instanceof Error ? e.message : String(e)
      job.state = 'failed'
      emit()
    }
  })()

  return job
}
