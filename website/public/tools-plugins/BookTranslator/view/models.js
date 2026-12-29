// Offline language pack manager dialog.
// Lets the reader download Mozilla Firefox Translations (MPL-2.0) pairs once, import local files air-gapped,
// or delete cached packs to free disk space.

import { LANGUAGES, MODELS, specOf } from '../engine/catalog.js'
import { downloadPair, hasCacheApi, importLocalPair, installedSizeOf, isPairInstalled, listCached, removePair, totalCachedBytes } from '../engine/manager.js'
import { icon } from '../icons.js'
import { formatMb, languageName } from '../words.js'

/** Open the Offline Models dialog. Calls `onChanged()` whenever models are installed or removed. */
export function openModelsDialog(api, t, { onChanged } = {}) {
  const { el, app, settings } = api
  const tier = String(settings.get('quality') || 'fast')
  let closed = false
  let busyPair = null

  api.openDialog({
    title: t.models,
    width: 560,
    async open(element, close) {
      if (!hasCacheApi(api)) {
        element.replaceChildren(
          el('p', { class: 'bt-banner warn', role: 'alert' }, t.modelsUnavailable),
          el('div', { class: 'ra-buttons' }, el('button', { class: 'ghost', onclick: close }, t.close)),
        )
        return
      }

      const fileInput = el('input', { type: 'file', multiple: true, accept: '.bin,.spm', hidden: true })
      let importTargetPair = null
      fileInput.addEventListener('change', async () => {
        const files = [...(fileInput.files ?? [])]
        fileInput.value = ''
        if (!files.length || !importTargetPair) return
        const pair = importTargetPair
        importTargetPair = null
        busyPair = pair
        await render()
        try {
          await importLocalPair(api, pair, tier, files)
          api.notice(t.modelsImported(pair.toUpperCase()))
          onChanged?.()
        } catch (e) {
          api.notice(e instanceof Error ? e.message : String(e))
        } finally {
          busyPair = null
          if (!closed) await render()
        }
      })

      const featuredCodes = new Set(LANGUAGES.filter((l) => l.featured && l.code !== 'en').map((l) => l.code))
      const allPairs = Object.keys(MODELS).sort()
      const featuredPairs = []
      const morePairs = []
      for (const pair of allPairs) {
        const [a, b] = pair.split('-')
        const other = a === 'en' ? b : a
        if (featuredCodes.has(other)) featuredPairs.push(pair)
        else morePairs.push(pair)
      }

      const labelOf = (pair) => {
        const [from, to] = pair.split('-')
        return `${languageName(app.language, from)} → ${languageName(app.language, to)}`
      }

      async function render() {
        const cached = await listCached(api)
        if (closed) return

        const totalLine = el('p', { class: 'bt-models-summary' }, `${t.modelsHint} `, el('strong', {}, t.modelsTotal(formatMb(app.language, totalCachedBytes(cached)))))
        const list = el('div', { class: 'bt-models-list' })

        const addSection = (heading, pairs) => {
          list.append(el('div', { class: 'bt-model-group' }, heading))
          for (const pair of pairs) {
            const spec = specOf(pair, tier)
            if (!spec) continue
            const installed = isPairInstalled(cached, pair, tier)
            const sizeBytes = installed ? installedSizeOf(cached, pair, tier) : spec.totalSize
            const isBusy = busyPair === pair

            const buttons = []
            if (isBusy) {
              buttons.push(el('span', { class: 'ra-chip' }, t.modelsDownloading))
            } else if (installed) {
              buttons.push(el('span', { class: 'ra-chip' }, t.modelsInstalled))
              buttons.push(
                el(
                  'button',
                  {
                    class: 'ghost ra-danger',
                    title: t.modelsRemove,
                    disabled: Boolean(busyPair),
                    async onclick() {
                      busyPair = pair
                      await render()
                      try {
                        await removePair(api, pair)
                        onChanged?.()
                      } finally {
                        busyPair = null
                        if (!closed) await render()
                      }
                    },
                  },
                  icon('trash', 15),
                ),
              )
            } else {
              buttons.push(
                el(
                  'button',
                  {
                    class: 'ghost',
                    title: t.modelsImportHint,
                    disabled: Boolean(busyPair),
                    onclick() {
                      importTargetPair = pair
                      fileInput.click()
                    },
                  },
                  icon('upload', 15),
                ),
              )
              buttons.push(
                el(
                  'button',
                  {
                    class: 'bt-btn-ico',
                    disabled: Boolean(busyPair),
                    async onclick() {
                      busyPair = pair
                      await render()
                      try {
                        await downloadPair(api, pair, tier)
                        onChanged?.()
                      } catch (e) {
                        api.notice(e instanceof Error ? e.message : String(e))
                      } finally {
                        busyPair = null
                        if (!closed) await render()
                      }
                    },
                  },
                  icon('download', 15),
                  t.modelsDownload,
                ),
              )
            }

            list.append(
              el(
                'div',
                { class: 'bt-model-row' },
                el('div', { class: 'bt-pair' }, labelOf(pair), el('div', { class: 'bt-meta' }, `${formatMb(app.language, sizeBytes)} MB · v${spec.version}`)),
                el('div', { class: 'bt-row-btns' }, ...buttons),
              ),
            )
          }
        }

        addSection(t.modelsFeatured, featuredPairs)
        if (morePairs.length) addSection(t.modelsMore, morePairs)

        const foot = el(
          'div',
          { class: 'ra-buttons' },
          el('button', { class: 'ghost', onclick: close }, t.close),
        )
        element.replaceChildren(fileInput, el('div', { class: 'bt-models' }, totalLine, list), foot)
      }

      await render()
    },
    close() {
      closed = true
    },
  })
}
