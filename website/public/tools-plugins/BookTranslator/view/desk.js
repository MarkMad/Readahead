// The Translate Desk: Select language -> (Download once if needed) -> Wait -> Save to library.

import { LANGUAGES, routeFor, specOf } from '../engine/catalog.js'
import { downloadPair, hasCacheApi, listCached, missingPairsFor } from '../engine/manager.js'
import { icon } from '../icons.js'
import { formatEta, formatMb, languageName } from '../words.js'
import { faceOf, showCover } from './covers.js'

/** Build a `<select>` listing the featured 5 languages first, followed by the remaining supported languages. */
function languageSelect(api, value, { detectedCode = null, detectedTag = '' } = {}) {
  const { el, app } = api
  const featured = LANGUAGES.filter((l) => l.featured)
  const others = LANGUAGES.filter((l) => !l.featured)
  const makeOpt = (l) => {
    const label = `${languageName(app.language, l.code, l.native)} (${l.native})`
    const suffix = detectedCode === l.code && detectedTag ? ` · ${detectedTag}` : ''
    return el('option', { value: l.code }, label + suffix)
  }
  const select = el(
    'select',
    {},
    el('optgroup', { label: 'EN · RU · DE · FR · RO' }, ...featured.map(makeOpt)),
    others.length ? el('optgroup', { label: '···' }, ...others.map(makeOpt)) : null,
  )
  select.value = value
  return select
}

export function openDesk(api, t, element, { book, parsed, job: initialJob, onStartJob, onTranslateAgain, onBack, onModels, onOpenBook }) {
  const { el, app, settings } = api
  let closed = false
  let currentJob = initialJob ?? null
  let unlisten = null
  let downloading = null

  element.classList.add('bt-desk')

  const cover = faceOf(api, book)
  showCover(api, cover, book.id)

  const backBtn = el('button', { class: 'ghost bt-btn-ico', onclick: onBack }, icon('back', 16), t.allBooks)
  const modelsBtn = el('button', { class: 'ghost bt-btn-ico', onclick: () => onModels(() => !closed && !currentJob && renderSetup()) }, icon('globe', 16), t.models)
  const topbar = el('div', { class: 'bt-topbar' }, backBtn, modelsBtn)
  const card = el('div', { class: 'bt-card' })
  element.replaceChildren(topbar, card)

  const hero = () =>
    el(
      'div',
      { class: 'bt-hero' },
      cover,
      el(
        'div',
        { class: 'bt-hero-meta' },
        el('h1', {}, parsed?.title || book.title),
        (parsed?.author || book.author) ? el('div', { class: 'bt-sub' }, parsed?.author || book.author) : null,
        parsed ? el('div', { class: 'bt-stats' }, `${String(book.format).toUpperCase()} · ${t.bookStats(parsed.chapters.length, parsed.totalUnits)}`) : null,
      ),
    )

  // Initial language selections (always pick a target different from detected source)
  const detected = parsed?.detectedLanguage || 'en'
  let fromLang = currentJob?.from || detected
  const defaultTarget = String(settings.get('targetLanguage') || 'en')
  let toLang = currentJob?.to || (defaultTarget !== fromLang ? defaultTarget : fromLang === 'en' ? 'ru' : 'en')
  let bilingual = currentJob ? currentJob.bilingual : Boolean(settings.get('bilingual'))

  // ---- Screen 1: Select language & check offline models
  async function renderSetup() {
    if (closed) return
    const tier = String(settings.get('quality') || 'fast')
    const cached = await listCached(api)
    if (closed) return

    const fromSelect = languageSelect(api, fromLang, { detectedCode: detected, detectedTag: t.detectedTag })
    const toSelect = languageSelect(api, toLang)
    const statusBox = el('div', { class: 'bt-status' })
    const actionRow = el('div', { class: 'bt-actions' })

    const bilingualId = 'bt-bilingual-toggle'
    const bilingualCheck = el('input', {
      id: bilingualId,
      type: 'checkbox',
      role: 'switch',
      checked: bilingual,
      onchange() {
        bilingual = bilingualCheck.checked
      },
    })

    const updateStatus = () => {
      fromLang = fromSelect.value
      toLang = toSelect.value

      if (!hasCacheApi(api)) {
        statusBox.replaceChildren(el('div', { class: 'bt-banner warn', role: 'alert' }, t.modelsUnavailable))
        actionRow.replaceChildren(el('button', { class: 'ra-main', disabled: true }, t.startTranslate))
        return
      }

      if (fromLang === toLang) {
        statusBox.replaceChildren(el('div', { class: 'bt-banner warn' }, t.sameLanguage))
        actionRow.replaceChildren(el('button', { class: 'ra-main', disabled: true }, t.startTranslate))
        return
      }

      const route = routeFor(fromLang, toLang)
      const missing = missingPairsFor(cached, fromLang, toLang, tier)
      const missingBytes = missing.reduce((sum, p) => sum + (specOf(p, tier)?.totalSize ?? 0), 0)
      const pivotLine = route.length > 1 ? el('span', { class: 'bt-banner-sub' }, t.pivotNote(fromLang.toUpperCase(), toLang.toUpperCase())) : null

      if (!missing.length) {
        statusBox.replaceChildren(
          el('div', { class: 'bt-banner ok' }, icon('check', 16), el('div', { class: 'bt-banner-body' }, el('span', {}, t.readyOffline), pivotLine)),
        )
      } else {
        statusBox.replaceChildren(
          el(
            'div',
            { class: 'bt-banner info' },
            icon('download', 16),
            el('div', { class: 'bt-banner-body' }, el('span', {}, t.needsDownload(missing.length, formatMb(app.language, missingBytes))), pivotLine),
          ),
        )
      }

      const goBtn = el(
        'button',
        {
          class: 'ra-main bt-btn-ico',
          autofocus: true,
          onclick: () => beginFlow(missing, tier),
        },
        icon(missing.length ? 'download' : 'translate', 16),
        missing.length ? t.downloadAndTranslate(formatMb(app.language, missingBytes)) : t.startTranslate,
      )
      actionRow.replaceChildren(el('button', { class: 'ghost', onclick: onBack }, t.cancel), goBtn)
    }

    fromSelect.addEventListener('change', updateStatus)
    toSelect.addEventListener('change', updateStatus)

    const swapBtn = el(
      'button',
      {
        type: 'button',
        class: 'ghost nav bt-swap-btn',
        title: t.swap,
        'aria-label': t.swap,
        onclick() {
          const prevFrom = fromSelect.value
          fromSelect.value = toSelect.value
          toSelect.value = prevFrom
          updateStatus()
        },
      },
      icon('swap', 16),
    )

    const langGrid = el(
      'div',
      { class: 'bt-lang-grid' },
      el('label', { class: 'ra-field' }, el('span', { class: 'ra-field-label' }, t.fromLanguage), fromSelect),
      swapBtn,
      el('label', { class: 'ra-field' }, el('span', { class: 'ra-field-label' }, t.toLanguage), toSelect),
    )

    const bilingualRow = el('div', { class: 'bt-toggle-row' }, el('label', { for: bilingualId }, t.bilingual), bilingualCheck)

    card.replaceChildren(hero(), langGrid, bilingualRow, statusBox, actionRow)
    updateStatus()
  }

  // ---- Optional one-time model download, then immediately start offline translation
  async function beginFlow(missing, tier) {
    if (missing.length) {
      downloading = { active: true }
      const statusLine = el('p', { role: 'status' })
      const barFill = el('b', { style: { width: '0%' } })
      card.replaceChildren(hero(), statusLine, el('i', { class: 'bt-bar' }, barFill))
      try {
        for (let i = 0; i < missing.length; i++) {
          const pair = missing[i]
          statusLine.textContent = t.downloadingModel(pair.toUpperCase(), i + 1, missing.length)
          await downloadPair(api, pair, tier, (p) => {
            if (closed) return
            const pairFrac = p.bytesTotal ? p.bytesDone / p.bytesTotal : 0
            const totalFrac = (i + pairFrac) / missing.length
            barFill.style.width = `${Math.max(4, Math.round(totalFrac * 100))}%`
          })
        }
      } catch (e) {
        downloading = null
        if (closed) return
        card.replaceChildren(
          hero(),
          el('div', { class: 'bt-banner warn', role: 'alert' }, e instanceof Error ? e.message : String(e)),
          el('div', { class: 'bt-actions' }, el('button', { class: 'ghost', onclick: renderSetup }, t.back)),
        )
        return
      }
      downloading = null
      if (closed) return
    }

    const beamSize = Number(settings.get('beam')) === 2 ? 2 : 1
    currentJob = onStartJob({ from: fromLang, to: toLang, tier, beamSize, bilingual })
    attachJob(currentJob)
  }

  // ---- Screen 2 & 3: Wait (live progress) -> Save to library -> Done
  function attachJob(job) {
    unlisten?.()
    let shownState = ''
    let statusLine = null
    let barFill = null
    let metaLeft = null
    let metaRight = null
    let prevSrcText = null
    let prevDstText = null
    let currText = null
    let pauseBtn = null

    const drawProgress = () => {
      const pct = job.total ? Math.min(100, (job.done / job.total) * 100) : 0
      if (barFill) barFill.style.width = `${pct.toFixed(1)}%`
      if (statusLine) {
        statusLine.textContent =
          job.state === 'loading'
            ? t.loadingModel
            : job.state === 'paused'
              ? t.paused
              : `${t.translating} (${job.from.toUpperCase()} → ${job.to.toUpperCase()})`
      }
      if (metaLeft) {
        metaLeft.textContent =
          job.chapterCount > 1 && job.chapterIndex
            ? `${t.chapterOf(job.chapterIndex, job.chapterCount)} · ${t.paraOf(job.done, job.total)}`
            : t.paraOf(job.done, job.total)
      }
      if (metaRight) metaRight.textContent = job.state === 'translating' ? formatEta(t, job.etaMs) : ''
      if (prevSrcText) prevSrcText.textContent = job.previewSource || '—'
      if (prevDstText) prevDstText.textContent = job.previewTarget || '—'
      if (currText) currText.textContent = job.currentSource || '—'
      if (pauseBtn) {
        pauseBtn.replaceChildren(icon(job.state === 'paused' ? 'play' : 'pause', 16), job.state === 'paused' ? t.resume : t.pause)
      }
    }

    const renderJob = () => {
      if (closed) return
      const state = job.state

      if (state === 'loading' || state === 'translating' || state === 'paused') {
        if (shownState !== 'running') {
          shownState = 'running'
          statusLine = el('p', { role: 'status', style: { margin: 0, fontWeight: 600 } })
          barFill = el('b')
          metaLeft = el('span')
          metaRight = el('span')
          prevSrcText = el('p', { class: 'bt-prev-text bt-src' }, '—')
          prevDstText = el('p', { class: 'bt-prev-text bt-dst' }, '—')
          currText = el('p', { class: 'bt-curr-text' }, '—')
          const previewBox = el(
            'div',
            { class: 'bt-preview' },
            el(
              'div',
              { class: 'bt-prev-pair' },
              el('div', { class: 'bt-prev-col' }, el('span', { class: 'bt-prev-label' }, t.previousOriginal(job.from.toUpperCase())), prevSrcText),
              el('div', { class: 'bt-prev-col' }, el('span', { class: 'bt-prev-label' }, t.previousTranslated(job.to.toUpperCase())), prevDstText),
            ),
            el('div', { class: 'bt-curr-row' }, el('span', { class: 'bt-prev-label' }, t.nowTranslating), currText),
          )
          pauseBtn = el('button', {
            class: 'ghost bt-btn-ico',
            onclick() {
              if (job.state === 'paused') job.resume()
              else job.pause()
            },
          })
          const cancelBtn = el(
            'button',
            {
              class: 'ghost ra-danger',
              onclick() {
                job.cancel()
                currentJob = null
                onTranslateAgain()
              },
            },
            t.cancel,
          )
          const bgBtn = el('button', { class: 'ra-main', onclick: onBack }, t.background)
          card.replaceChildren(
            hero(),
            statusLine,
            el('i', { class: 'bt-bar' }, barFill),
            el('div', { class: 'bt-progress-meta' }, metaLeft, metaRight),
            previewBox,
            el('p', { class: 'ra-quiet', style: { margin: 0, fontSize: '0.84rem' } }, t.backgroundHint),
            el('div', { class: 'bt-actions' }, cancelBtn, el('span', { class: 'bt-spacer' }), pauseBtn, bgBtn),
          )
        }
        drawProgress()
        return
      }

      if (state === 'ready' || state === 'saving') {
        if (shownState === state) return
        shownState = state
        const titleInput = el('input', { value: job.suggestedTitle || book.title, disabled: state === 'saving' })
        const authorInput = el('input', { value: job.suggestedAuthor ?? book.author ?? '', disabled: state === 'saving' })
        const saveBtn = el(
          'button',
          {
            class: 'ra-main bt-btn-ico',
            autofocus: true,
            disabled: state === 'saving',
            async onclick() {
              if (!titleInput.value.trim()) return titleInput.focus()
              try {
                const saved = await job.save({ title: titleInput.value, author: authorInput.value })
                if (saved) api.notice(t.savedNotice(saved.title))
              } catch (e) {
                api.notice(e instanceof Error ? e.message : String(e))
              }
            },
          },
          icon('save', 16),
          state === 'saving' ? t.saving : t.saveToLibrary,
        )
        const discardBtn = el(
          'button',
          {
            class: 'ghost',
            disabled: state === 'saving',
            onclick() {
              job.cancel()
              currentJob = null
              onTranslateAgain()
            },
          },
          t.translateAgain,
        )
        card.replaceChildren(
          ...[
            hero(),
            el('div', { class: 'bt-banner ok' }, icon('check', 16), el('span', {}, `${t.readyToSave} (${job.from.toUpperCase()} → ${job.to.toUpperCase()})`)),
            el('p', { class: 'ra-quiet', style: { margin: 0 } }, t.readyToSaveHint),
            job.error ? el('div', { class: 'bt-banner warn', role: 'alert' }, job.error) : null,
            el('label', { class: 'ra-field' }, el('span', { class: 'ra-field-label' }, t.title), titleInput),
            el('label', { class: 'ra-field' }, el('span', { class: 'ra-field-label' }, t.author), authorInput),
            el('div', { class: 'bt-actions' }, discardBtn, saveBtn),
          ].filter(Boolean),
        )
        return
      }

      if (state === 'saved') {
        if (shownState === 'saved') return
        shownState = 'saved'
        const sizeLabel = job.epubBytes ? t.sizeMb(formatMb(app.language, job.epubBytes.length)) : ''
        card.replaceChildren(
          ...[
            hero(),
            el('div', { class: 'bt-banner ok', role: 'status' }, icon('check', 16), el('span', {}, t.savedDone(job.savedBook?.title || job.suggestedTitle))),
            sizeLabel ? el('p', { class: 'ra-quiet', style: { margin: 0 } }, sizeLabel) : null,
            el(
              'div',
              { class: 'bt-actions' },
              el('button', { class: 'ghost', onclick: onBack }, t.translateAnother),
              el('button', { class: 'ghost bt-btn-ico', onclick: onTranslateAgain }, icon('translate', 16), t.translateAgain),
              job.savedBook
                ? el('button', { class: 'ra-main bt-btn-ico', autofocus: true, onclick: () => onOpenBook(job.savedBook.id) }, icon('book', 16), t.openBook)
                : null,
            ),
          ].filter(Boolean),
        )
        return
      }

      if (state === 'failed') {
        if (shownState === 'failed') return
        shownState = 'failed'
        card.replaceChildren(
          hero(),
          el('div', { class: 'bt-banner warn', role: 'alert' }, `${t.failed}: ${job.error || ''}`),
          el(
            'div',
            { class: 'bt-actions' },
            el('button', { class: 'ghost', onclick: onBack }, t.allBooks),
            el('button', { class: 'ra-main', onclick: onTranslateAgain }, t.retry),
          ),
        )
      }
    }

    unlisten = job.listen(renderJob)
    renderJob()
  }

  if (currentJob && currentJob.book.id === book.id && currentJob.state !== 'cancelled') {
    attachJob(currentJob)
  } else {
    renderSetup()
  }

  return {
    close() {
      closed = true
      unlisten?.()
    },
  }
}
