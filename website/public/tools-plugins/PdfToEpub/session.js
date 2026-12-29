// One PDF that is being made into a book: its pages, how each is read, and what the reader has changed. The screens show
// it, and ask it to do things; `onChange` tells them when something is different.

import { buildBook } from './book/build.js'
import { runsForAdded, runsForEdited } from './book/pdf.js'
import { codeOf, LANGUAGES } from './ocr/languages.js'
import { blocksOf } from './read/blocks.js'
import { documentOf, levelled, prepare } from './read/book.js'
import { breathe } from './read/breathe.js'
import { counted, languageOf } from './read/language.js'
import { openPdf } from './work/open.js'

/** So often, in milliseconds, what was done is put away. */
const SAVE_EVERY = 45_000

/** Titles that programs write into a PDF by themselves. */
const NO_TITLE = /^(untitled|microsoft (word|powerpoint)|document\d*|.*\.(docx?|indd|tex|dvi|qxd|pdf|pptx?|rtf|odt)$)/i

/** `block` in the place it has on its page: after what is above it in the same column. */
export function withBlock(list, block) {
  const isBeside = (b) => !b.from && b.x0 !== undefined && Math.min(b.x1, block.x1) > Math.max(b.x0, block.x0)
  const middle = (b) => (b.y0 + b.y1) / 2
  let at = list.findLastIndex((b) => isBeside(b) && middle(b) <= middle(block)) + 1
  if (!at) at = Math.max(0, list.findIndex(isBeside))
  if (!at && !list.some(isBeside)) at = list.length
  // Not between a picture and its caption.
  if (list[at]?.type === 'caption' && ['picture', 'table'].includes(list[at - 1]?.type)) at++
  return [...list.slice(0, at), block, ...list.slice(at)]
}

/** `password` is asked when the PDF has one (work/open.js). */
export async function openSession(api, store, book, { t, password, onChange }) {
  const pdf = await openPdf(api, book.id, password)
  const kept = await store.book(book.id)
  const pages = Array.from({ length: pdf.pages }, (_, i) => ({
    number: i + 1,
    /** 'auto', 'text', 'scan', 'picture' or 'skip': how the reader wants it read. */
    mode: 'auto',
    turn: 0,
    tilt: 0,
    /** 'waiting' to be looked at, 'queued' or 'reading' as a scan, 'ready', or 'failed'. */
    state: 'waiting',
    part: 0,
    history: [],
    ...kept?.pages[i],
  }))
  let doc = documentOf([])
  let version = 0
  let outline = []
  let closed = false
  let dirty = false
  let savedAt = Date.now()
  /** The language scans are read in, once it is known. */
  let language = null

  const session = {
    book,
    pdf,
    pages,
    about: kept?.about ?? {
      title: book.title?.trim() || (NO_TITLE.test(pdf.title) ? '' : pdf.title),
      author: book.author?.trim() || pdf.author,
      language: book.language || pdf.language.slice(0, 5),
    },
    /** How far all pages have been looked at, up to 1. */
    looked: 0,
    paused: false,
    error: null,
    get doc() {
      return doc
    },
    get language() {
      return language
    },
    get outline() {
      return outline
    },
  }
  const listeners = new Set(onChange ? [onChange] : [])
  /** `listener` is told 'look', 'ready', 'scan', 'part', 'small', 'page', 'blocks' or 'job' (making.js). Gives back what ends it. */
  session.listen = (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  const changed = (what) => {
    if (!closed) for (const listener of [...listeners]) listener(what)
  }

  session.tell = changed

  // ---- How a page is read

  /** 'text', 'scan', 'picture' or 'skip'. */
  const howOf = (p) => (p.mode !== 'auto' ? p.mode : p.raw?.kind === 'scan' ? 'scan' : 'text')
  const contentOf = (p) => {
    const how = howOf(p)
    if (how === 'scan') return p.scan
    if (how !== 'text') return null
    // The words of a scan that was read before are there, and where its pictures are is found here.
    return p.seen && p.raw ? (p.whole ??= { ...p.raw, pictures: p.seen.pictures, rules: p.seen.rules }) : p.raw
  }
  /** Whether a page has to wait for its turn: to be read, or to be looked at for pictures. */
  const needs = (p) => (howOf(p) === 'scan' ? !p.scan : howOf(p) === 'text' && p.raw?.kind === 'searchable' && !p.seen)
  /** What is known of the whole book has to be worked out again. */
  function refresh() {
    doc = documentOf(
      pages.map(contentOf).filter((c) => c?.runs),
      { headers: api.settings.get('headers') },
    )
    version++
  }

  function wholePage(p) {
    const { width, height } = p.raw
    return { id: `${p.number}-0`, page: p.number, type: 'picture', x0: 0, y0: 0, x1: width, y1: height, alt: '' }
  }
  /** A scan nobody has read yet. What the reader adds to it waits in `added` until it is. */
  const isUnread = (p) => !p.touched && howOf(p) === 'scan' && !p.scan
  session.isUnread = (p) => !!p.raw && isUnread(p)
  /** What was read there may well be wrong. A page with nothing on it is not. */
  session.isUnsure = (p) => howOf(p) === 'scan' && !!p.scan?.runs.length && p.sure < 0.8

  /** The blocks of a page: as found, or as the reader has left them. */
  function blocks(p) {
    if (p.touched || !p.raw) return p.blocks ?? []
    if (isUnread(p)) return (p.added ??= [])
    if (p.added?.length) {
      const added = p.added
      p.added = []
      p.blocks = added.reduce(withBlock, blocks(p))
      p.touched = true
      p.fresh = true
      return p.blocks
    }
    if (p.version !== version) {
      const how = howOf(p)
      const content = contentOf(p)
      p.blocks = how === 'picture' ? [wholePage(p)] : how === 'skip' || !content ? [] : blocksOf(content, doc)
      p.version = version
      p.fresh = true
    }
    return p.blocks
  }
  /** The sizes of headings only mean something beside each other. */
  function level() {
    levelled(
      pages.flatMap((p) => (p.touched || p.version === version ? (p.blocks ?? []) : [])),
      outline,
    )
  }
  session.blocks = (p) => {
    const list = blocks(p)
    if (p.fresh) {
      p.fresh = false
      level()
    }
    return list
  }
  session.howOf = howOf
  /** How a page is held when it is drawn: turned, and straightened if it is a scan. */
  session.held = (p) => ({ turn: p.turn, tilt: howOf(p) === 'scan' ? p.tilt : 0 })
  session.sizeOf = async (p) => (p.raw ? { width: p.raw.width, height: p.raw.height } : sizeOf(p))

  // ---- Looking at all pages, once

  async function look() {
    for (const p of pages) {
      if (closed) return
      try {
        // A scan that was read before is known: only its small picture is missing (drawSmall).
        p.raw = prepare(p.raw ?? (await pdf.page(p.number, p.turn)))
        p.turn = p.raw.turn
        p.state = needs(p) ? 'queued' : 'ready'
      } catch (e) {
        if (closed) return
        console.warn(`Page ${p.number} could not be read:`, e)
        p.state = 'failed'
        p.raw = { number: p.number, turn: 0, ...(await sizeOf(p)), runs: [], pictures: [], rules: [], drawings: [], links: [], kind: 'blank' }
      }
      if (p.scan) prepare(p.scan)
      session.looked = p.number / pages.length
      if (p.number === 1 || p.number === Math.min(12, pages.length)) refresh()
      changed('look')
      await breathe()
    }
    outline = await pdf.outline()
    refresh()
    for (const p of pages) {
      if (closed) return
      blocks(p)
      await breathe()
    }
    level()
    if (!session.about.language) session.about.language = languageOf(doc.words) ?? ''
    isReady = true
    changed('ready')
    work()
  }
  async function sizeOf(p) {
    try {
      const { width, height } = await pdf.view(p.number, p.turn)
      return { width, height }
    } catch {
      return { width: 595, height: 842 }
    }
  }

  // ---- Reading scans, one after the other

  /** The one on show goes first. */
  let first = null
  let working = false
  /** Those who wait for all scans (`allRead`). */
  const ends = new Set()
  /** All pages have been looked at, and what is a scan is known. */
  let isReady = false
  let tries = 0
  /** How long the last pages took, in milliseconds. */
  const paces = []
  session.scansLeft = () => pages.filter((p) => p.state === 'queued' || p.state === 'reading').length
  session.scansRead = () => pages.filter((p) => p.scan && howOf(p) === 'scan').length
  session.scans = () => ({ all: session.scansLeft() + session.scansRead(), read: session.scansRead() })
  /** In milliseconds, or null while nobody can tell. */
  session.timeLeft = () => {
    const last = paces.slice(-8)
    if (last.length < 2) return null
    const each = last.reduce((a, b) => a + b, 0) / last.length
    return each * pages.reduce((sum, p) => sum + (p.state === 'queued' ? 1 : p.state === 'reading' ? 1 - p.part : 0), 0)
  }
  session.first = (p) => (first = p)
  /**
   * Waits until all pages are looked at and all scans are read, those too unless `asPictures`. Gives back 'read', 'stopped' (by `signal`), 'closed' (another PDF was opened), or
   * 'error' if they cannot be read.
   */
  session.allRead = (signal, asPictures) =>
    new Promise((done) => {
      if (session.paused && !asPictures) session.pause(false)
      const end = (how) => {
        stop()
        ends.delete(end)
        signal.removeEventListener('abort', aborted)
        done(how)
      }
      const aborted = () => end('stopped')
      const look = () => {
        if (!isReady) return
        if (asPictures || (!session.error && !session.scansLeft())) end('read')
        else if (session.error) end('error')
      }
      const stop = session.listen(look)
      ends.add(end)
      signal.addEventListener('abort', aborted)
      look()
    })

  const chosen = () => [session.about.scanLanguage, api.settings.get('language')].find((name) => LANGUAGES[name])
  /** The likeliest languages, the first of them first. */
  const likely = () => [...new Set([session.about.language, languageOf(doc.words), api.app.language, 'en'].map(codeOf).filter(Boolean))]

  /**
   * Which language a page is in: a few lines of it are read in the likeliest one. If that goes badly it is another
   * alphabet, and if what was read looks like another language, it is that one.
   */
  async function languageOfPage(p) {
    if (chosen()) return chosen()
    const tilt = await pdf.tilt(p.number, p.turn)
    const tried = new Map()
    const attempt = async (name) => {
      if (tried.has(name)) return tried.get(name)
      const seen = await pdf.scan(p.number, { language: name, turn: p.turn, tilt, sample: 8 })
      const text = seen.runs.map((r) => r.text).join(' ')
      tried.set(name, { name, sure: seen.sure, text })
      return tried.get(name)
    }
    const names = likely()
    let best = await attempt(names[0])
    // A page with next to nothing on it tells nothing.
    if (best.text.length < 60) return null
    for (const name of [...names.slice(1), 'eng', 'rus']) {
      if (best.sure > 0.93) break
      const next = await attempt(name)
      if (next.sure > best.sure) best = next
    }
    const spoken = codeOf(languageOf(counted(best.text), 20))
    if (spoken && spoken !== best.name) {
      const next = await attempt(spoken)
      if (next.sure > best.sure - 0.03) best = next
    }
    return best.name
  }

  async function work() {
    if (working || closed || session.paused) return
    working = true
    try {
      while (!closed && !session.paused) {
        const p = first?.state === 'queued' ? first : pages.find((q) => q.state === 'queued')
        if (!p) break
        p.state = 'reading'
        p.part = 0
        session.error = null
        changed('scan')
        if (howOf(p) === 'text') {
          try {
            const { pictures, rules } = await pdf.scan(p.number, { turn: p.turn })
            p.seen = { pictures, rules }
          } catch (e) {
            if (closed) return
            console.warn(`No pictures were looked for on page ${p.number}:`, e)
            p.seen = { pictures: [], rules: [] }
          }
          p.whole = null
          if (p.state === 'reading') p.state = 'ready'
          dirty = true
          if (p === first) refresh()
          changed('scan')
          await breathe()
          continue
        }
        let spoken
        try {
          language ??= await languageOfPage(p)
          spoken = language ?? likely()[0]
          await pdf.learn(spoken)
        } catch (e) {
          if (closed) return
          console.warn('What reads scans could not be started:', e)
          p.state = 'queued'
          session.paused = true
          session.error = 'reader'
          break
        }
        const began = performance.now()
        try {
          const read = await scan(p, spoken)
          if (closed) return
          if (read && p.state === 'reading') {
            p.scan = prepare(read)
            p.sure = read.sure
            p.state = 'ready'
            tries = 0
            paces.push(performance.now() - began)
          }
        } catch (e) {
          if (closed) return
          console.warn(`Page ${p.number} could not be read as a scan:`, e)
          p.state = 'failed'
          // Something is wrong with more than this page.
          if (++tries > 4) session.paused = true
        }
        dirty = true
        refresh()
        changed('scan')
        if (Date.now() - savedAt > SAVE_EVERY) await save()
        await breathe()
      }
    } finally {
      working = false
    }
    if (closed) return
    refresh()
    for (const p of pages) {
      blocks(p)
      await breathe()
    }
    level()
    changed('scan')
    await save()
    await drawSmall()
  }
  async function drawSmall() {
    for (const p of pages) {
      if (closed || working) return
      if (!p.raw || p.raw.small !== undefined) continue
      p.raw.small = await pdf.small(p.number, p.turn).catch(() => null)
      changed('small')
      await breathe()
    }
  }

  async function scan(p, spoken) {
    const stopped = () => closed || p.state !== 'reading'
    let turn = p.turn
    p.tilt = await pdf.tilt(p.number, turn)
    const sample = (t, tilt, name = spoken) => pdf.scan(p.number, { language: name, turn: t, tilt, sample: 4 }, { stopped })
    // Pages are put on their side for a wide table, or go through the scanner upside down.
    let straight = await sample(turn, p.tilt)
    if (!straight) return null
    // A page in another language than the rest, such as a quotation or a preface.
    if (straight.sure < 0.9 && straight.runs.length > 12 && !chosen()) {
      const other = await languageOfPage(p)
      if (other && other !== spoken) {
        const seen = await sample(turn, p.tilt, other)
        if (!seen) return null
        if (seen.sure > straight.sure + 0.03) [spoken, straight] = [other, seen]
      }
    }
    if (straight.sure < 0.7 && !p.turned) {
      let best = { turn, tilt: p.tilt, sure: straight.sure + 0.12 }
      for (const by of [90, 270, 180]) {
        const t = (turn + by) % 360
        const tilt = await pdf.tilt(p.number, t)
        const seen = await sample(t, tilt)
        if (!seen) return null
        if (seen.sure > best.sure && seen.runs.length) best = { turn: t, tilt, sure: seen.sure }
      }
      ;[turn, p.tilt] = [best.turn, best.tilt]
    }
    const progress = (part) => {
      p.part = part
      changed('part')
    }
    const read = await pdf.scan(p.number, { language: spoken, turn, tilt: p.tilt }, { stopped, progress })
    if (!read) return null
    p.turn = turn
    const { width, height } = await pdf.view(p.number, turn)
    return { number: p.number, turn, tilt: p.tilt, width, height, ...read, drawings: [], links: [], kind: 'scan' }
  }

  session.pause = (paused) => {
    session.paused = paused
    if (!paused) {
      session.error = null
      tries = 0
      work()
    }
    changed('scan')
  }
  /** Read all scans again in another language. */
  session.setLanguage = (name) => {
    session.about.scanLanguage = name
    language = null
    for (const p of pages)
      if (howOf(p) === 'scan' && !p.touched) {
        p.scan = null
        p.state = 'queued'
      }
    refresh()
    session.pause(false)
  }

  // ---- What the reader changes

  function forget(p) {
    p.touched = false
    p.added = []
    p.history = []
    p.blocks = []
    p.version = -1
  }
  session.setMode = (p, mode) => {
    p.mode = mode
    forget(p)
    p.state = needs(p) ? 'queued' : 'ready'
    first = p
    dirty = true
    refresh()
    changed('page')
    work()
  }
  /** Turn a page by a quarter. It is read again. */
  session.turn = async (p) => {
    p.turn = (p.turn + 90) % 360
    p.tilt = 0
    p.turned = true
    p.scan = null
    forget(p)
    const kind = p.raw.kind
    p.raw = prepare({ ...(await pdf.page(p.number, p.turn || 360)), turn: p.turn })
    // What is on the page is the same however it is held.
    if (kind === 'scan') p.raw.kind = kind
    p.seen = null
    p.whole = null
    p.state = needs(p) ? 'queued' : 'ready'
    first = p
    dirty = true
    refresh()
    changed('page')
    work()
  }

  const copyOf = (list) => list.map((b) => structuredClone(b))
  /** Change the blocks of a page: `change` gets a list it can change, or gives back another. */
  session.edit = (p, change) => {
    const before = copyOf(session.blocks(p))
    const now = copyOf(before)
    const after = change(now) ?? now
    dirty = true
    if (isUnread(p)) {
      p.added = after
      return changed('blocks')
    }
    p.history = [...p.history.slice(-29), before]
    p.blocks = after
    p.touched = true
    changed('blocks')
  }
  session.undo = (p) => {
    const before = p.history.pop()
    if (!before) return
    p.blocks = before
    dirty = true
    changed('blocks')
  }
  session.reset = (p) => {
    forget(p)
    dirty = true
    refresh()
    changed('page')
  }
  /** Something the book as a whole is made with was changed in the settings. */
  session.settle = () => {
    refresh()
    changed('page')
  }

  let made = 0
  /** The language of the book, as far as it is known. */
  session.spoken = () => session.about.language || languageOf(doc.words) || LANGUAGES[language]?.[1] || api.app.language

  session.newId = (p) => `${p.number}-x${Date.now().toString(36)}${made++}`

  /**
   * Read the words in a part of a page, such as a picture with a sign or a table in it: gives back blocks. `place` is a
   * block, or { page } alone.
   */
  session.readPart = async (place, box) => {
    const p = pages[(place.from ?? place.page) - 1]
    const { turn, tilt } = place.held ?? session.held(p)
    const read = await pdf.scan(p.number, { language: language ?? chosen() ?? likely()[0], turn, tilt, box }, { stopped: () => closed })
    if (!read?.runs.length) return []
    const page = { number: p.number, turn, width: p.raw.width, height: p.raw.height, ...read, pictures: [], drawings: [], links: [], kind: 'scan' }
    return blocksOf(page, { ...doc, margins: new Map() }).map((b) => ({ ...b, id: session.newId(p), page: p.number }))
  }

  // ---- The end

  session.build = async (progress, stopped) => {
    for (const p of pages) {
      session.blocks(p)
      await breathe()
    }
    const { title, author, cover } = session.about
    const used = pages.filter((p) => p.raw && howOf(p) !== 'skip')
    // A scan that is not read yet is in the book as it looks, and not left out.
    const listOf = (p) => copyOf(isUnread(p) ? [wholePage(p), ...blocks(p)] : (p.blocks ?? []))
    return buildBook(pdf, {
      pages: used.map((p) => ({ number: p.number, blocks: listOf(p) })),
      holds: new Map(pages.map((p) => [p.number, session.held(p)])),
      doc,
      outline,
      about: {
        title: title.trim() || book.title,
        author,
        language: session.spoken(),
        cover: cover ?? (api.settings.get('cover') ? 1 : 0),
        quality: api.settings.get('pictures'),
        source: book.title,
      },
      progress,
      stopped: () => closed || !!stopped?.(),
    }).catch((e) => {
      if (closed) return null
      throw e
    })
  }

  session.buildPdf = async (progress, stopped) => {
    const planPages = []
    for (const p of pages) {
      const how = p.raw ? howOf(p) : 'skip'
      if (!p.raw || how === 'skip') planPages.push({ number: p.number, skip: true })
      else if (how === 'picture') planPages.push({ number: p.number, skip: false, turn: p.turn, tilt: 0, replace: false, runs: [], fallbackRuns: [] })
      else if (how === 'scan') {
        if (!p.scan && !p.touched) planPages.push({ number: p.number, skip: false, turn: p.turn, tilt: 0, replace: false, runs: [], fallbackRuns: [] })
        else {
          const scanRuns = p.scan?.runs ?? []
          const marginSet = doc.margins.get(p.number)
          const marginRuns = marginSet ? scanRuns.filter((r) => marginSet.has(r)) : []
          const runs = p.touched ? runsForEdited(session.blocks(p), scanRuns, marginRuns, doc.body) : scanRuns
          const replace = p.raw.kind === 'searchable' || p.raw.kind === 'text'
          planPages.push({ number: p.number, skip: false, turn: p.turn, tilt: p.tilt, replace, runs, fallbackRuns: runs })
        }
      } else {
        const nativeRuns = p.raw.runs ?? []
        const added = p.touched ? runsForAdded(session.blocks(p), nativeRuns, doc.body) : []
        planPages.push({ number: p.number, skip: false, turn: p.turn, tilt: 0, replace: false, runs: added, fallbackRuns: [...nativeRuns, ...added], links: p.raw.links })
      }
      await breathe()
    }
    const { title, pdfTitle, author } = session.about
    return pdf
      .pdf(
        { pages: planPages, outline, body: doc.body },
        {
          title: (pdfTitle || title).trim() || book.title,
          author,
          language: session.spoken(),
          quality: api.settings.get('pictures'),
        },
        { progress, stopped: () => closed || !!stopped?.() },
      )
      .catch((e) => {
        if (closed) return null
        throw e
      })
  }

  async function save() {
    if (!dirty) return
    dirty = false
    savedAt = Date.now()
    const near = (v) => Math.round(v * 10) / 10
    const small = (b) => ({ ...b, x0: near(b.x0), x1: near(b.x1), ...(b.y !== undefined && { y: near(b.y) }), ...(b.y0 !== undefined && { y0: near(b.y0), y1: near(b.y1) }) })
    try {
      const isKept = await store.keepBook(book.id, {
        about: session.about,
        pages: pages.map(({ mode, turn, tilt, turned, sure, scan, seen, added, raw, touched, blocks: list }) => ({
          mode,
          turn,
          tilt,
          turned,
          sure,
          ...(seen && { seen }),
          ...(scan && raw?.kind === 'scan' && { raw: { ...raw, small: undefined, rules: [], drawings: [], sides: [] } }),
          ...(added?.length && { added }),
          ...(scan && { scan: { ...scan, runs: scan.runs.map((r) => ({ ...small(r), size: near(r.size), sure: near(r.sure) })), pictures: scan.pictures.map(small), rules: scan.rules.map(small) } }),
          ...(touched && { touched, blocks: list }),
        })),
      }, { scans: session.scans(), toMake: session.toMake })
      if (isKept || session.tooLarge) return
    } catch (e) {
      console.warn('What was done so far could not be kept:', e)
      if (session.tooLarge) return
    }
    session.tooLarge = true
    api.notice(t.notKept(book.title))
  }
  session.save = () => {
    dirty = true
    return save()
  }
  /** The book is to be made as soon as it can be, also if the app is closed before. */
  session.toMake = false
  session.keepMaking = (toMake) => {
    session.toMake = toMake
    return session.save()
  }
  session.hadWork = !!kept
  session.close = async () => {
    await save()
    closed = true
    for (const end of [...ends]) end('closed')
    await pdf.close()
  }

  look()
  return session
}
