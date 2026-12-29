// The last questions, and then how the book comes along (making.js). Closed, it goes on in the background.

import { startMaking } from '../making.js'

const LANGUAGES = 'en fr de es it pt nl pl ro ru uk be bg ca cs da el et eu fi ga hr hu id is ja ko la lt lv nb sk sl sq sr sv tr vi zh ar fa he hi'.split(' ')

export function openFinish(api, t, session, { format = 'epub', onOpen }) {
  const { el, settings, app } = api
  const { about, pages } = session
  const nameOf = (code) => {
    try {
      const name = new Intl.DisplayNames([app.language], { type: 'language' }).of(code)
      return name[0].toLocaleUpperCase(app.language) + name.slice(1)
    } catch {
      return code
    }
  }
  const field = (label, input) => el('label', { class: 'ra-field' }, el('span', { class: 'ra-field-label' }, label), input)
  const defaultPdfTitle = (name) => (/\bocr\b/i.test(name) ? name : `${name} (OCR)`)
  const initialFormat = session.job?.format ?? format

  let closed = () => {}
  api.openDialog({
    title: initialFormat === 'pdf' ? t.savePdf : t.make,
    width: 460,
    open(element, close) {
      const buttons = (...all) => el('div', { class: 'ra-buttons' }, all)
      const line = el('p', { role: 'status' })
      const fill = el('b')
      let shown = ''
      function draw(job) {
        line.textContent = job.line
        fill.style.width = `${(job.part * 100).toFixed(1)}%`
        if (job.state === shown) return
        shown = job.state
        const cancel = el('button', { class: 'ghost', onclick: () => (job.cancel(), close()) }, t.cancel)
        const over = (text, ...more) => element.replaceChildren(el('p', { class: 'warn', role: 'alert' }, text), buttons(...more))
        const done = el('button', { class: 'ghost', onclick: close }, t.close)
        if (shown === 'waiting' || shown === 'making') element.replaceChildren(line, el('i', { class: 'bar-of' }, fill), el('p', { class: 'ra-quiet' }, t.meanwhile), buttons(cancel, el('button', { class: 'ra-main', onclick: close }, t.background)))
        else if (shown === 'done') {
          const size = (job.size / 1048576).toLocaleString(app.language, { maximumFractionDigits: 1, minimumFractionDigits: 1 })
          element.replaceChildren(
            el('p', { role: 'status' }, t.isMade(job.title)),
            el('p', { class: 'ra-quiet' }, t.size(size)),
            buttons(el('button', { class: 'ghost', onclick: close }, t.stay), el('button', { class: 'ra-main', autofocus: true, onclick: () => (close(), onOpen(job.book.id)) }, t.open)),
          )
        } else if (shown === 'unread') over(t.notRead, el('button', { class: 'ghost', onclick: () => show(startMaking(api, t, session, { asPictures: true, format: job.format })) }, job.format === 'pdf' ? t.saveNow : t.makeNow), el('button', { class: 'ra-main', onclick: () => show(startMaking(api, t, session, { format: job.format })) }, t.again))
        else if (shown === 'gone') over(t.notFinished(job.title), done)
        else if (shown === 'failed') over(job.format === 'pdf' ? t.notMadePdf : t.notMade, done)
      }
      let leave = () => {}
      function show(job) {
        leave()
        job.isWatched = true
        const unlisten = job.listen(() => draw(job))
        leave = () => {
          job.isWatched = false
          unlisten()
        }
        draw(job)
      }
      closed = () => leave()
      if (session.job) return show(session.job)

      let chosen = format === 'pdf' ? 'pdf' : 'epub'
      const baseTitle = about.title || session.book.title
      const titles = { epub: baseTitle, pdf: about.pdfTitle || defaultPdfTitle(baseTitle) }
      let pdfTitleEdited = !!about.pdfTitle

      const title = el('input', {
        value: titles[chosen],
        oninput() {
          titles[chosen] = title.value
          if (chosen === 'pdf') pdfTitleEdited = true
          else if (!pdfTitleEdited) titles.pdf = defaultPdfTitle(title.value.trim() || session.book.title)
        },
      })
      const author = el('input', { value: about.author ?? '' })
      const own = String(session.spoken()).toLowerCase().split('-')[0]
      const codes = [...new Set([own, ...LANGUAGES])].map((c) => [c, nameOf(c)]).sort((a, b) => a[1].localeCompare(b[1]))
      const language = el('select', {}, codes.map(([c, name]) => el('option', { value: c }, name)))
      language.value = own
      const isPart = !!about.cover?.page
      const cover = el('select', {}, el('option', { value: 'first' }, t.coverFirst), isPart ? el('option', { value: 'part' }, t.coverPart(about.cover.page)) : null, el('option', { value: 'none' }, t.coverNone))
      cover.value = isPart ? 'part' : (about.cover ?? (settings.get('cover') ? 1 : 0)) ? 'first' : 'none'
      const quality = el('select', {}, ['small', 'standard', 'sharp'].map((q) => el('option', { value: q }, t.qualities[q])))
      quality.value = settings.get('pictures')

      const epubBtn = el('button', { type: 'button', role: 'radio', onclick: () => setFormat('epub') }, t.formatEpub)
      const pdfBtn = el('button', { type: 'button', role: 'radio', onclick: () => setFormat('pdf') }, t.formatPdf)
      const switcher = el('div', { class: 'formats', role: 'radiogroup', 'aria-label': t.format }, epubBtn, pdfBtn)
      const pdfNote = el('p', { class: 'ra-quiet pdf-note' }, t.pdfNote)
      const epubOnly = el('div', { class: 'epub-only' }, el('div', { class: 'two' }, field(t.language, language), field(t.cover, cover)), field(t.quality, quality))
      const foot = el('div', { class: 'finish-foot' })

      const left = session.scansLeft()
      const failed = pages.filter((p) => p.state === 'failed').length
      const make = async (options) => (await take()) && show(startMaking(api, t, session, { ...options, format: chosen }))

      function setFormat(next) {
        chosen = next
        epubBtn.setAttribute('aria-checked', String(chosen === 'epub'))
        pdfBtn.setAttribute('aria-checked', String(chosen === 'pdf'))
        title.value = titles[chosen]
        pdfNote.hidden = chosen !== 'pdf'
        epubOnly.hidden = chosen !== 'epub'
        const notes = [left && (chosen === 'pdf' ? t.waitsPdf(left) : t.waits(left)), failed && t.someFailed(failed)].filter(Boolean).map((l) => el('p', { class: 'warn' }, l))
        const secondary = left
          ? el('button', { class: 'ghost', onclick: () => make({ asPictures: true }) }, chosen === 'pdf' ? t.saveNow : t.makeNow)
          : el('button', { class: 'ghost', onclick: close }, t.cancel)
        const start = el('button', { class: 'ra-main', onclick: () => make() }, chosen === 'pdf' ? t.savePdfIt : t.makeIt)
        foot.replaceChildren(...notes, buttons(secondary, start))
      }

      element.replaceChildren(switcher, pdfNote, field(t.title, title), field(t.author, author), epubOnly, foot)
      setFormat(chosen)

      /** What is written in the form. */
      async function take() {
        if (!title.value.trim()) return title.focus()
        if (chosen === 'pdf') {
          Object.assign(about, { pdfTitle: title.value.trim(), author: author.value.trim() })
        } else {
          // A language nobody chose is found again when the scans are read.
          Object.assign(about, { title: title.value.trim(), author: author.value.trim(), language: language.value === own ? about.language : language.value, cover: cover.value === 'part' ? about.cover : cover.value === 'first' ? 1 : 0 })
          if (quality.value !== settings.get('pictures')) await settings.set('pictures', quality.value)
        }
        session.save()
        return true
      }
    },
    close: () => closed(),
  })
}

/** Ask for the password of a PDF: gives back what was written, or null. */
export const askPassword = (api, t, wrong) =>
  new Promise((done) => {
    const { el } = api
    let given = null
    api.openDialog({
      title: t.locked,
      width: 380,
      open(element, close) {
        const word = el('input', { type: 'password', class: 'secret', 'aria-label': t.password, autofocus: true })
        element.append(
          el(
            'form',
            {
              onsubmit(e) {
                e.preventDefault()
                given = word.value
                close()
              },
            },
            el('p', { class: 'ra-quiet' }, wrong ? t.wrongPassword : t.needsPassword),
            word,
            el('div', { class: 'ra-buttons' }, el('button', { type: 'button', class: 'ghost', onclick: close }, t.cancel), el('button', { class: 'ra-main' }, t.unlock)),
          ),
        )
      },
      close: () => done(given),
    })
  })
