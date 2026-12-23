// The dictionary that comes with the app: a button over selected words, and a page with the words that were saved.
import { clean, lookUp, pageOf, textOf } from './wiktionary.js'
import { wordsIn } from './words.js'

const RECENT = 12
const SHOWN = 4

const LOOK = `
  .wait { min-height: 5rem; display: grid; place-items: center; text-align: center; gap: 0.6rem; align-content: center; }
  .entry { display: flex; flex-direction: column; gap: 0.75rem; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .language { font-size: 0.78rem; font-weight: 600; color: var(--muted); margin-top: 0.3rem; }
  .part { font-size: 0.82rem; font-style: italic; color: var(--accent); }
  .entry ol { margin: 0.25rem 0 0; padding-left: 1.5rem; display: flex; flex-direction: column; gap: 0.45rem; }
  .entry li::marker { color: var(--muted); font-size: 0.85em; }
  .meaning { white-space: pre-line; }
  .meaning button { display: inline; min-height: 0; padding: 0; border: none; border-radius: 3px; text-align: left; user-select: text; -webkit-user-select: text; }
  .meaning button:hover { text-decoration: underline; }
  .example { margin-top: 0.15rem; padding-left: 0.6rem; border-left: 2px solid color-mix(in srgb, var(--muted) 35%, transparent); }
  .link { border: none; padding: 0; min-height: 0; color: var(--accent); font-size: 0.85rem; align-self: flex-start; }
  .link:hover { text-decoration: underline; }
  .foot { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.5rem; margin: 0 0 -1.25rem; padding: 0.7rem 0 1rem; background: var(--bg); }
  @media (max-width: 480px) { .foot > :first-child { flex-basis: 100%; } }
  .foot > * { align-self: center; }
  .foot > :first-child { margin-right: auto; }
  .foot button { white-space: nowrap; }
  form { display: flex; gap: 0.5rem; }
  form input { flex: 1; }
  .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .chips button { padding: 0.3rem 0.8rem; border: none; border-radius: 999px; font-size: 0.85rem; background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .chips button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
  .word { display: flex; align-items: center; border-radius: 10px; }
  .word:hover { background: color-mix(in srgb, var(--fg) 6%, transparent); }
  .word .ra-row { flex-direction: column; align-items: flex-start; gap: 0.1rem; background: none; }
  .word .ra-row > span { width: 100%; }
  .gloss { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  .result { display: flex; flex-direction: column; gap: 0.8rem; padding: 1rem 1.1rem; border-radius: 14px; background: color-mix(in srgb, var(--fg) 4.5%, transparent); }
  .result:empty { display: none; }
  .result .foot { position: static; margin: 0; padding: 0; background: none; }
`

export default {
  async onload(api) {
    const { el, app } = api
    const t = wordsIn(app.language)
    document.head.append(el('style', {}, LOOK))

    // ---- What is kept: { saved: [{ word, language, gloss, at, book }], recent: [word] }
    let kept
    let redraw = () => {}
    const take = (value) => (kept = { saved: value?.saved ?? [], recent: value?.recent ?? [] })
    take(await api.data.load())
    let last = Promise.resolve()
    /** Change it, starting from what is there now: another window may have saved something since. */
    const change = (how) =>
      (last = last.then(async () => {
        how(take(await api.data.load()))
        await api.data.save(kept)
        redraw()
      }))
    api.data.onChange((value) => (take(value), redraw()))

    const isSaved = (word) => kept.saved.find((s) => s.word === word)

    // ---- An entry
    const link = (label, onclick) => el('button', { class: 'link', onclick }, label)

    /** `list` with only its first few shown, and a button for the rest. */
    const firstOf = (list, draw, box) => {
      box.append(...list.slice(0, SHOWN).map(draw))
      const rest = list.slice(SHOWN)
      if (!rest.length) return [box]
      const all = link(t.more(rest.length), () => (box.append(...rest.map(draw)), all.remove()))
      return [box, all]
    }

    /** The words that are links on Wiktionary can be looked up in turn, where there is an `onWord`: not in an example. */
    const written = (parts, onWord) =>
      parts.map((p) => {
        const style = { fontWeight: p.bold ? '600' : '', fontStyle: p.italic ? 'italic' : '' }
        return p.link && onWord ? el('button', { style, onclick: () => onWord(p.link) }, p.text) : p.bold || p.italic ? el('span', { style }, p.text) : p.text
      })

    const language = (group, onWord, named) => [
      named && el('div', { class: 'language' }, group.language),
      group.senses.map((s) =>
        el(
          'div',
          {},
          el('div', { class: 'part' }, s.part),
          firstOf(
            s.definitions,
            (d) =>
              el(
                'li',
                {},
                el('span', { class: 'meaning' }, written(d.text, onWord)),
                d.examples.slice(0, 1).map((x) =>
                  el('div', { class: 'example ra-quiet' }, written(x.text), textOf(x.translation) && [' – ', written(x.translation)]),
                ),
              ),
            el('ol'),
          ),
        ),
      ),
    ]

    function entry(found, onWord) {
      const [first, ...others] = found.groups
      const box = el('div', { class: 'entry' }, language(first, onWord, others.length || first.code !== 'en'))
      if (others.length) {
        const all = link(t.others(others.length), () => (all.remove(), box.append(...others.map((g) => el('div', { class: 'entry' }, language(g, onWord, true))))))
        box.append(all)
      }
      if (found.also) box.append(el('div', { class: 'ra-quiet' }, `${t.also} `, link(found.also, () => onWord(found.also))))
      return box
    }

    const saveButton = (found, book) => {
      const { word } = found
      const button = el('button', {
        class: 'ra-main',
        async onclick() {
          const was = isSaved(word)
          const first = found.groups[0]
          await change((k) => {
            k.saved = k.saved.filter((s) => s.word !== word)
            if (!was) k.saved.unshift({ word, language: first.language, gloss: textOf(first.senses[0].definitions[0].text).slice(0, 300), at: Date.now(), book })
          })
          label()
        },
      })
      const label = () => (button.textContent = isSaved(word) ? `✓ ${t.saved}` : t.save)
      label()
      return button
    }

    /** Fill `box` with what a word means. `at`: where it was found, to keep with it. */
    async function look(box, words, { onWord, at, more = [] }) {
      const wait = el('div', { class: 'wait ra-quiet' }, t.looking)
      box.replaceChildren(wait)
      const still = () => wait.isConnected
      try {
        const { book, language: spoken } = at ?? {}
        // The language of the book, then the app's, then English.
        const languages = [...new Set([(spoken ?? '').slice(0, 2).toLowerCase(), app.language, 'en'])].filter(Boolean)
        const found = await lookUp(api, words, languages)
        if (!still()) return
        if (!found) return void wait.replaceChildren(t.nothing(clean(words)))
        const footer = el('div', { class: 'foot' }, el('a', { href: pageOf(found.word), class: 'ra-quiet' }, t.source), more, saveButton(found, book ?? isSaved(found.word)?.book))
        box.replaceChildren(...[found.word !== clean(words) && el('h2', {}, found.word), entry(found, onWord), footer].filter(Boolean))
        change((k) => (k.recent = [found.word, ...k.recent.filter((w) => w !== found.word)].slice(0, RECENT)))
      } catch (e) {
        console.warn(e)
        if (still()) wait.replaceChildren(t.failed, el('button', { onclick: () => look(box, words, { onWord, at, more }) }, t.again))
      }
    }

    // ---- The button over selected words
    function dialog(words, at) {
      api.openDialog({
        title: clean(words),
        width: 480,
        open: (element) =>
          look(element, words, {
            at,
            onWord: (word) => dialog(word, at && { language: at.language }),
            more: el('button', { onclick: () => page.show(clean(words)) }, t.open),
          }),
      })
    }
    api.addSelectionAction({
      id: 'look',
      name: t.name,
      icon: 'dictionary',
      async run(selection) {
        const words = clean(selection.text)
        if (!words || words.length > 80 || words.split(' ').length > 6) return api.notice(t.tooLong)
        const book = await api.library.book(selection.bookId).catch(() => null)
        dialog(words, { language: book?.language, book: book && { id: book.id, title: book.title, cfi: selection.cfi } })
      },
    })

    // ---- The page
    const page = api.addPage({
      id: 'dictionary',
      name: t.name,
      icon: 'dictionary',
      where: 'library',
      open(element, given) {
        const input = el('input', { type: 'search', placeholder: t.search, 'aria-label': t.search, enterkeyhint: 'search', autofocus: !app.mobile })
        const result = el('div', { class: 'result' })
        const lists = el('div', { class: 'entry' })
        const show = (word) => {
          input.value = word
          element.scrollTop = 0
          const { book } = isSaved(word) ?? {}
          look(result, word, { onWord: show, more: book && link(t.inBook(book.title), () => api.library.open(book.id, book.cfi)) })
        }
        const search = () => {
          const word = clean(input.value)
          if (word) show(word)
          else result.replaceChildren()
        }
        input.addEventListener('search', () => input.value || result.replaceChildren())
        element.append(el('form', { onsubmit: search }, input, el('button', {}, t.find)), result, lists)

        redraw = () => {
          const { saved, recent } = kept
          lists.replaceChildren(
            ...[
              recent.length && [el('h2', {}, t.recent), el('div', { class: 'chips' }, recent.map((word) => el('button', { onclick: () => show(word) }, word)))],
              el('div', { class: 'head' }, el('h2', {}, t.mine), saved.length > 0 && link(t.file, saveAll)),
              saved.length
                ? el(
                    'div',
                    {},
                    saved.map((s) =>
                      el(
                        'div',
                        { class: 'word' },
                        el(
                          'button',
                          { class: 'ra-row', onclick: () => show(s.word) },
                          el('span', {}, el('strong', {}, s.word), el('span', { class: 'ra-quiet' }, `  ${s.language}${s.book ? ` · ${s.book.title}` : ''}`)),
                          el('span', { class: 'gloss' }, s.gloss),
                        ),
                        el('button', { class: 'ghost nav', title: t.remove, 'aria-label': `${t.remove}: ${s.word}`, onclick: () => change((k) => (k.saved = k.saved.filter((x) => x.word !== s.word))) }, '✕'),
                      ),
                    ),
                  )
                : el('p', { class: 'ra-empty' }, t.none),
            ]
              .flat()
              .filter(Boolean),
          )
        }
        redraw()
        if (given) show(given)
      },
      close: () => (redraw = () => {}),
    })

    async function saveAll() {
      const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
      const rows = [t.columns, ...kept.saved.map((s) => [s.word, s.language, s.gloss, s.book?.title])]
      // The mark at the start tells Excel that the letters are not all Latin.
      await api.saveFile(`${t.fileName}.csv`, `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`)
    }
  },
}
