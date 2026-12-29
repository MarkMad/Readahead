import { t, locale } from '../i18n'
// Exporting a book's notes, or every book's: highlights with what was written on them, bookmarks and characters, as
// Markdown (for a notes app) or a PDF (to read, print or send). The export dialog (ExportDialog.svelte) asks which.
import { invoke } from '@tauri-apps/api/core'
import { readChapters, type Book } from './library'
import { colorValue, listHighlights, type Highlight } from '../reader/highlights'
import { listBookmarks, type Bookmark } from '../reader/bookmarks'
import { byAppearance, listCharacters, quotesOf, type Character } from '../characters/characters'
import { isMobile } from '../platform/platform'
import { loadRenderer } from '../notes/load'
import { forMarkdownExport } from '../notes/syntax'

export type ExportFormat = 'md' | 'pdf'
export interface ExportParts { highlights: boolean; bookmarks: boolean; characters: boolean }

/** The books whose notes the dialog is open for; null when it is closed. `all`: from the Notes page, every book. */
export const exporting = $state<{ books: Book[] | null; all: boolean }>({ books: null, all: false })
export const exportNotes = (books: Book[], all = false) => Object.assign(exporting, { books, all })
export const closeExport = () => Object.assign(exporting, { books: null, all: false })

/** What one book has to export. `chapters`: the chapter of each section, read when the export is made. */
export interface BookNotes {
  book: Book
  highlights: Highlight[]
  bookmarks: Bookmark[]
  characters: Character[]
  chapters: string[]
}

/** The notes of these books, in reading order; books with none are left out. */
export async function gather(books: Book[]): Promise<BookNotes[]> {
  const found = await Promise.all(
    books.map(async (book) => {
      const [highlights, bookmarks, characters] = await Promise.all([
        listHighlights(book.id),
        listBookmarks(book.id),
        listCharacters(book.id),
      ])
      return {
        book,
        highlights: highlights.sort((a, b) => (a.progress ?? 2) - (b.progress ?? 2) || a.createdAt - b.createdAt),
        bookmarks: bookmarks.sort((a, b) => a.progress - b.progress),
        characters: characters.sort(byAppearance),
        chapters: [],
      }
    }),
  )
  return found.filter((n) => n.highlights.length || n.bookmarks.length || n.characters.length)
}

/** Each book's chapters, for the headings over its highlights. A book that cannot be read goes without. */
export async function addChapters(list: BookNotes[], onBook?: (done: number, of: number) => void) {
  const wanted = list.filter((n) => n.highlights.length)
  for (const [i, n] of wanted.entries()) {
    onBook?.(i, wanted.length)
    n.chapters = await readChapters(n.book).catch((e) => {
      console.warn(`No chapters for “${n.book.title}”:`, e)
      return []
    })
  }
}

const percent = (p: number | null) => (p == null ? '' : `${Math.round(p * 100)}%`)
const day = (ms: number) => new Date(ms).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
const today = () => new Date().toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' })
/** The aliases of a character, one a line in the app, as a list. */
const aliasesOf = (c: Character) => c.aliases.split('\n').map((a) => a.trim()).filter(Boolean)

/** How much is in an export, for its subtitle: "12 highlights · 3 bookmarks". */
export function summary(list: BookNotes[], parts: ExportParts): string {
  const sum = (f: (n: BookNotes) => unknown[]) => list.reduce((s, n) => s + f(n).length, 0)
  return [
    parts.highlights && sum((n) => n.highlights) && t('notes.highlights', { n: sum((n) => n.highlights) }),
    parts.bookmarks && sum((n) => n.bookmarks) && t('notes.bookmarks', { n: sum((n) => n.bookmarks) }),
    parts.characters && sum((n) => n.characters) && t('notes.characters', { n: sum((n) => n.characters) }),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Whether a book has anything of what is asked for. */
export const hasAny = (n: BookNotes, parts: ExportParts) =>
  (parts.highlights && n.highlights.length > 0) || (parts.bookmarks && n.bookmarks.length > 0) || (parts.characters && n.characters.length > 0)

/** Highlights under the chapter they are in: one group per run of highlights in the same chapter. */
function byChapter(n: BookNotes): { chapter: string; highlights: Highlight[] }[] {
  const groups: { chapter: string; highlights: Highlight[] }[] = []
  for (const h of n.highlights) {
    const chapter = n.chapters[h.section] ?? ''
    const last = groups.at(-1)
    last && last.chapter === chapter ? last.highlights.push(h) : groups.push({ chapter, highlights: [h] })
  }
  return groups
}

// ---- Markdown ----

/** A book's words, with what Markdown would read as formatting taken literally. */
function literal(text: string): string {
  return text
    .replace(/[\\`*[\]<>$]/g, '\\$&')
    // An underscore inside a word (snake_case, file names) is never formatting.
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/^(\s*)([#>+-]|\d+\.)(?=\s)/gm, '$1\\$2')
}
/** Lines as a quote. */
const quoted = (text: string) => text.trim().split(/\r?\n/).map((l) => (l.trim() ? `> ${l}` : '>')).join('\n')

/**
 * The export as Markdown. One book: its title is the top heading. Several: "Notes from Readahead" is, and each book is
 * a heading under it.
 */
export function toMarkdown(list: BookNotes[], parts: ExportParts): string {
  const one = list.length === 1
  const depth = (level: number) => level + (one ? 0 : 1)
  const h = (level: number) => '#'.repeat(Math.min(6, depth(level))) + ' '
  const out: string[] = []
  if (one) {
    const { book } = list[0]!
    out.push(`# ${literal(book.title)}`)
    if (book.author) out.push(`*${literal(book.author)}*`)
  } else out.push(`# ${t('notes.fromReadahead')}`)
  out.push(`${t('notes.exportedOn', { date: today() })} · ${summary(list, parts)}`)

  for (const n of list.filter((n) => hasAny(n, parts))) {
    if (!one) {
      out.push(`${h(1)}${literal(n.book.title)}`)
      if (n.book.author) out.push(`*${literal(n.book.author)}*`)
    }
    if (parts.highlights && n.highlights.length) {
      out.push(`${h(2)}${t('export.highlights')}`)
      for (const g of byChapter(n)) {
        if (g.chapter) out.push(`${h(3)}${literal(g.chapter)}`)
        for (const x of g.highlights) {
          out.push(quoted(literal(x.text)))
          if (x.note?.trim()) out.push(forMarkdownExport(x.note.trim(), depth(g.chapter ? 3 : 2)))
          out.push(`*${[percent(x.progress), day(x.createdAt)].filter(Boolean).join(' · ')}*`)
        }
      }
    }
    if (parts.bookmarks && n.bookmarks.length) {
      out.push(`${h(2)}${t('export.bookmarks')}`)
      out.push(
        n.bookmarks
          .map((b) => {
            const where = [b.label && b.label !== b.name ? literal(b.label) : '', percent(b.progress)].filter(Boolean).join(' · ')
            const head = `- **${literal(b.name || b.label || t('notes.bookmark'))}**${where ? ` · ${where}` : ''}`
            return b.excerpt?.trim() ? `${head}\n  ${literal(b.excerpt.trim().replace(/\s+/g, ' '))}` : head
          })
          .join('\n'),
      )
    }
    if (parts.characters && n.characters.length) {
      out.push(`${h(2)}${t('export.characters')}`)
      for (const c of n.characters) {
        out.push(`${h(3)}${literal(c.name)}`)
        const aliases = aliasesOf(c)
        if (aliases.length) out.push(`*${t('notes.alsoCalled')}* ${aliases.map(literal).join(', ')}`)
        if (c.about.trim()) out.push(forMarkdownExport(c.about.trim(), depth(3)))
        for (const q of quotesOf(c)) {
          out.push(quoted(literal(q.text)))
          if (q.progress != null) out.push(`*${percent(q.progress)}*`)
        }
      }
    }
  }
  return out.join('\n\n') + '\n'
}

// ---- PDF ----

const esc = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
/** Text with its line breaks kept. */
const lines = (text: string) => esc(text.trim()).replace(/\r?\n/g, '<br>')
const dayLong = (ms: number) => new Date(ms).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' })

/** A highlight's shade, for its card. */
const shade = (h: Highlight) => esc(colorValue(h.color) ?? '#f2c230')

function bookHtml(n: BookNotes, parts: ExportParts, one: boolean): string {
  const out: string[] = ['<article class="book">']
  out.push('<header class="title">')
  out.push(`<p class="kicker">${one ? t('notes.readingNotes') : t('notes.notes')}</p>`)
  out.push(`<h1>${esc(n.book.title)}</h1>`)
  if (n.book.author) out.push(`<p class="by">${esc(n.book.author)}</p>`)
  out.push(`<p class="meta">${esc(summary([n], parts))}${one ? ` · ${esc(today())}` : ''}</p>`)
  out.push('</header>')

  if (parts.highlights && n.highlights.length) {
    out.push(`<section><h2><span>${esc(t('export.highlights'))}</span></h2>`)
    for (const g of byChapter(n)) {
      if (g.chapter) out.push(`<h3>${esc(g.chapter)}</h3>`)
      for (const x of g.highlights) {
        const where = [percent(x.progress), dayLong(x.createdAt)].filter(Boolean).join('  ·  ')
        out.push(
          `<figure class="hl${x.style === 'underline' ? ' underline' : x.style === 'squiggly' ? ' underline wavy' : ''}" style="--c:${shade(x)}">` +
            `<blockquote>${lines(x.text)}</blockquote>` +
            // Its Markdown and math are rendered once in the page (layOut).
            (x.note?.trim() ? `<div class="note"><span>${esc(t('notes.note'))}</span><div class="md" data-note>${esc(x.note.trim())}</div></div>` : '') +
            `<figcaption>${esc(where)}</figcaption></figure>`,
        )
      }
    }
    out.push('</section>')
  }

  if (parts.bookmarks && n.bookmarks.length) {
    out.push(`<section><h2><span>${esc(t('export.bookmarks'))}</span></h2><ol class="marks">`)
    for (const b of n.bookmarks) {
      const chapter = b.label && b.label !== b.name ? b.label : ''
      out.push(
        '<li><div class="line">' +
          `<strong>${esc(b.name || b.label || t('notes.bookmark'))}</strong>` +
          `<span class="at">${esc([chapter, percent(b.progress)].filter(Boolean).join('  ·  '))}</span></div>` +
          (b.excerpt?.trim() ? `<p>${esc(b.excerpt.trim().replace(/\s+/g, ' '))}…</p>` : '') +
          '</li>',
      )
    }
    out.push('</ol></section>')
  }

  if (parts.characters && n.characters.length) {
    out.push(`<section><h2><span>${esc(t('export.characters'))}</span></h2>`)
    for (const c of n.characters) {
      const aliases = aliasesOf(c)
      const quotes = quotesOf(c)
      out.push('<div class="char">')
      out.push(`<div class="name"><strong>${esc(c.name)}</strong>${c.progress != null ? `<span class="at">${esc(t('notes.firstSeen', { at: percent(c.progress) }))}</span>` : ''}</div>`)
      if (aliases.length) out.push(`<p class="aka">${aliases.map((a) => `<span>${esc(a)}</span>`).join('')}</p>`)
      if (c.about.trim()) out.push(`<p class="about">${lines(c.about)}</p>`)
      for (const q of quotes) {
        out.push(`<blockquote class="quote">${lines(q.text)}${q.progress != null ? ` <span class="at">${percent(q.progress)}</span>` : ''}</blockquote>`)
      }
      out.push('</div>')
    }
    out.push('</section>')
  }
  out.push('</article>')
  return out.join('\n')
}

/**
 * The export as a page laid out for print: each book from a new page, a passage never split across two. Several books
 * open with a page listing them.
 */
export function toHtml(list: BookNotes[], parts: ExportParts): string {
  const books = list.filter((n) => hasAny(n, parts))
  const one = books.length === 1
  const out: string[] = []
  if (!one) {
    out.push('<header class="cover">')
    out.push(`<p class="kicker">Readahead</p><h1>${esc(t('notes.readingNotes'))}</h1>`)
    out.push(`<p class="meta">${esc(summary(books, parts))} · ${esc(today())}</p>`)
    out.push('<ol class="contents">')
    for (const n of books) {
      out.push(`<li><span class="t">${esc(n.book.title)}${n.book.author ? ` <em>${esc(n.book.author)}</em>` : ''}</span><span class="at">${esc(summary([n], parts))}</span></li>`)
    }
    out.push('</ol></header>')
  }
  for (const n of books) out.push(bookHtml(n, parts, one))
  return out.join('\n')
}

// The page prints only the export, black on white whatever the theme (a dark theme's colour scheme would paint the
// paper's margins dark). On screen it is never seen.
const PRINT_CSS = `
#export-print { display: none; }
@media print {
  html.printing { color-scheme: light !important; background: #fff !important; }
  html.printing body > :not(#export-print) { display: none !important; }
  html.printing, html.printing body { height: auto !important; min-height: 0 !important; overflow: visible !important; background: #fff !important; }
  html.printing #export-print { display: block; }
}
#export-print {
  --ink: #1f1d1a; --soft: #5c5850; --faint: #9a958b; --rule: #e4e0d8;
  --serif: 'Literata', Georgia, 'Iowan Old Style', 'Noto Serif', 'Times New Roman', serif;
  --sans: system-ui, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
  color: var(--ink); background: #fff; font: 10.5pt/1.6 var(--serif);
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
#export-print * { box-sizing: border-box; }
#export-print p, #export-print h1, #export-print h2, #export-print h3, #export-print figure, #export-print blockquote, #export-print ol { margin: 0; padding: 0; }

#export-print .kicker { font: 600 7pt/1 var(--sans); letter-spacing: 0.22em; text-transform: uppercase; color: var(--faint); margin-bottom: 12pt; }
#export-print .meta { font: 8pt/1.4 var(--sans); color: var(--faint); margin-top: 12pt; }
#export-print .at { font: 7.5pt/1.4 var(--sans); color: var(--faint); white-space: nowrap; }

/* Several books: a first page with all of them. */
#export-print .cover { padding-top: 120pt; text-align: center; }
#export-print .cover h1 { font: 400 30pt/1.15 var(--serif); }
#export-print .contents { list-style: none; margin: 48pt auto 0; max-width: 400pt; text-align: left; }
#export-print .contents li { display: flex; justify-content: space-between; align-items: baseline; gap: 12pt; padding: 7pt 0; border-bottom: 0.6pt solid var(--rule); }
#export-print .contents em { color: var(--soft); font-size: 9.5pt; }
#export-print .cover + .book, #export-print .book + .book { break-before: page; }

/* A book's title block. */
#export-print .title { text-align: center; padding: 18pt 0 20pt; margin-bottom: 6pt; border-bottom: 0.6pt solid var(--rule); }
#export-print .title h1 { font: 400 24pt/1.2 var(--serif); }
#export-print .title .by { margin-top: 6pt; font-style: italic; font-size: 12pt; color: var(--soft); }

/* Parts: a quiet label across a hairline. */
#export-print h2 { display: flex; align-items: center; gap: 10pt; margin: 24pt 0 14pt; font: 600 7.5pt/1 var(--sans); letter-spacing: 0.2em; text-transform: uppercase; color: var(--faint); break-after: avoid; }
#export-print h2::after { content: ''; flex: 1; border-top: 0.6pt solid var(--rule); }
#export-print h3 { margin: 18pt 0 9pt; font: italic 400 11pt/1.35 var(--serif); color: var(--soft); break-after: avoid; }

/* A highlight: the passage on its own colour, what was written on it under a fine line, where it is. */
#export-print .hl { break-inside: avoid; margin: 0 0 11pt; padding: 9pt 13pt 8pt; border-radius: 6pt;
  background: color-mix(in srgb, var(--c) 16%, #fff); border-left: 2.5pt solid var(--c); }
#export-print .hl.underline { background: #faf9f6; }
#export-print .hl.underline blockquote { text-decoration: underline 1.3pt var(--c); text-underline-offset: 3pt; text-decoration-skip-ink: none; }
#export-print .hl.wavy blockquote { text-decoration-style: wavy; text-decoration-thickness: 1pt; }
#export-print .hl blockquote { font-size: 11pt; line-height: 1.6; }
#export-print .note { margin-top: 7pt; padding-top: 6pt; border-top: 0.6pt solid color-mix(in srgb, var(--c) 45%, #fff);
  font: 9.5pt/1.5 var(--sans); color: #33302b; }
#export-print .note > span { display: block; margin-bottom: 2pt; font-weight: 600; font-size: 7pt; letter-spacing: 0.14em; text-transform: uppercase; color: var(--soft); }
/* A note's own headings, not the document's: those are the quiet labels and italic chapters above. */
#export-print .note :is(h1, h2, h3, h4, h5, h6) { display: block; margin: 6pt 0 3pt; font: 700 10.5pt/1.35 var(--sans); letter-spacing: 0; text-transform: none; color: var(--ink); }
#export-print .note h1 { font-size: 13pt; }
#export-print .note h2 { font-size: 11.5pt; }
#export-print .note h2::after { content: none; }
#export-print .note :is(ul, ol) { padding-left: 16pt; }
#export-print .note :is(p, ul, ol, blockquote, pre, table) { margin: 3pt 0; }
#export-print .note blockquote { padding-left: 8pt; font: inherit; }
#export-print .note .md table { display: table; }
#export-print figcaption { margin-top: 5pt; font: 7.5pt/1.3 var(--sans); color: var(--faint); text-align: right; }

/* Bookmarks: a list with where each is. */
#export-print .marks { list-style: none; }
#export-print .marks li { break-inside: avoid; padding: 7pt 0; border-bottom: 0.6pt solid var(--rule); }
#export-print .marks li:last-child { border-bottom: none; }
#export-print .marks .line { display: flex; justify-content: space-between; align-items: baseline; gap: 12pt; }
#export-print .marks strong { font-weight: 600; }
#export-print .marks p { margin-top: 2pt; font-size: 9.5pt; font-style: italic; color: var(--soft); }

/* Characters: a card each. */
#export-print .char { break-inside: avoid; margin: 0 0 10pt; padding: 10pt 13pt; border: 0.6pt solid var(--rule); border-radius: 6pt; }
#export-print .char .name { display: flex; justify-content: space-between; align-items: baseline; gap: 12pt; }
#export-print .char strong { font-size: 12pt; font-weight: 600; }
#export-print .aka { display: flex; flex-wrap: wrap; gap: 4pt; margin-top: 5pt; }
#export-print .aka span { padding: 1.5pt 6pt; border-radius: 99pt; background: #f1eee8; font: 8pt/1.4 var(--sans); color: var(--soft); }
#export-print .about { margin-top: 6pt; }
#export-print .quote { margin-top: 7pt; padding-left: 9pt; border-left: 1.5pt solid var(--rule); font-size: 10pt; font-style: italic; color: var(--soft); }
`

/** Android's print dialog (MainActivity.kt), which can save a PDF. */
const printer = (window as unknown as { ReadaheadPrint?: { print(title: string): void } }).ReadaheadPrint

/** Paper for a PDF: US Letter where it is the custom, A4 elsewhere. */
function letterPaper(): boolean {
  try {
    // A language set to US English is common far from America: the time zone has to agree.
    const region = new Intl.Locale(navigator.language).maximize().region ?? ''
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
    return ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'PR'].includes(region) && /^(America|Pacific\/Honolulu|Asia\/Manila)/.test(zone)
  } catch {
    return false
  }
}

/** A file name from a title: without the characters file systems refuse. */
export function fileName(title: string, ext: ExportFormat): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '')
  return `${clean || t('notes.notes')}.${ext}`
}

/** Save Markdown where the reader picks. Returns where it went ('' on a phone), or null if they cancelled. */
export const saveMarkdown = (name: string, text: string) => invoke<string | null>('export_text', { name, text })

/** Put the page `toHtml` laid out into the app's own, where it is only seen on paper, with its notes' math drawn. */
export async function layOut(html: string): Promise<HTMLElement> {
  if (!document.getElementById('export-print-css')) {
    const style = document.head.appendChild(document.createElement('style'))
    style.id = 'export-print-css'
    style.textContent = PRINT_CSS
  }
  document.getElementById('export-print')?.remove()
  const root = document.body.appendChild(document.createElement('div'))
  root.id = 'export-print'
  root.innerHTML = html
  const notes = root.querySelectorAll<HTMLElement>('[data-note]')
  if (notes.length) {
    const { renderNote } = await loadRenderer()
    for (const el of notes) el.replaceChildren(renderNote(el.textContent ?? ''))
    // The math fonts are fetched when first drawn, which on a page only printed would be too late.
    if (root.querySelector('.katex')) {
      await Promise.all([...document.fonts].filter((f) => f.family.includes('KaTeX')).map((f) => f.load().catch(() => {})))
    }
  }
  return root
}

/**
 * Make a PDF of the page laid out by `toHtml`. A computer saves it where the reader picks (Windows prints the page to the
 * file itself; elsewhere the system's print dialog does it). A phone opens its print dialog, where Save as PDF is.
 * Returns where it went, '' when the system's dialog took over, or null if the reader cancelled.
 */
export async function savePdf(name: string, html: string): Promise<string | null> {
  const root = await layOut(html)
  document.documentElement.classList.add('printing')
  await document.fonts.ready
  if (isMobile) {
    if (!printer) throw new Error(t('notes.noPrinter'))
    // The print dialog lays the page out after this returns, and again for each change made in it: the export stays
    // in the page (printing only, never seen) until the next one replaces it.
    printer.print(name.replace(/\.pdf$/, ''))
    return ''
  }
  try {
    return await invoke<string | null>('export_pdf', { name, letter: letterPaper() })
  } catch (e) {
    if (String(e) !== 'unsupported') throw e
    window.print()
    return ''
  } finally {
    root.remove()
    document.documentElement.classList.remove('printing')
  }
}

/** What to include and in which format, as picked last. */
const KEY = 'readahead.export'
export function lastChoice(): { format: ExportFormat; parts: ExportParts } {
  const fallback = { format: 'md' as ExportFormat, parts: { highlights: true, bookmarks: true, characters: true } }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!saved || (saved.format !== 'md' && saved.format !== 'pdf')) return fallback
    const parts = { ...fallback.parts }
    for (const k of Object.keys(parts) as (keyof ExportParts)[]) if (typeof saved.parts?.[k] === 'boolean') parts[k] = saved.parts[k]
    return { format: saved.format, parts }
  } catch {
    return fallback
  }
}
export const rememberChoice = (format: ExportFormat, parts: ExportParts) =>
  localStorage.setItem(KEY, JSON.stringify({ format, parts }))
