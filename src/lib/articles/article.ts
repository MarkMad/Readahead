import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { Readability } from '@mozilla/readability'
import DOMPurify from 'dompurify'
import { t } from '../i18n'
import { importBytes, readMetadata, SUPPORTED_EXTENSIONS, type Book } from '../library/library'
import { makeEpub, type Article, type Picture } from './epub'
import { decodePage, fileName, kindOf } from './link'

// A page of the web, kept as a book: fetched (src-tauri/src/articles.rs), the article found in it as Firefox's reader
// view does (Readability), cleaned, and made into an EPUB with its pictures. From there it is a book like any other.

interface Fetched {
  url: string
  contentType: string
  bytes: Uint8Array
}

async function get(url: string, page?: string): Promise<Fetched> {
  const { url: end, contentType, body } = await invoke<{ url: string; contentType: string; body: string }>('article_fetch', { url, page: page ?? null })
  return { url: end, contentType, bytes: Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) }
}

const MOST_PICTURES = 150
const MOST_BYTES = 80 * 1024 * 1024
/** Less text than this is a "please turn on JavaScript", not an article. */
const LEAST = 200

export interface Progress {
  done: number
  total: number
}

/** Add what is at an address to the library: the article on the page, or the book, if that is what is there. */
export async function addFromLink(address: string, onPictures: (p: Progress) => void, stopped: () => boolean): Promise<{ book: Book; isNew: boolean } | null> {
  const got = await get(address)
  if (stopped()) return null
  const kind = kindOf(got.bytes, got.contentType, got.url, SUPPORTED_EXTENSIONS)
  if (!kind) throw new Error(t('article.notPage'))
  let [name, bytes] = [fileName(got.url, kind), got.bytes]
  if (kind === 'page') {
    const article = await readArticle(decodePage(got.bytes, got.contentType), got.url, onPictures, stopped)
    if (!article) return null
    bytes = makeEpub(article)
    name = `${article.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').slice(0, 120).trim() || 'Article'}.epub`
  }
  if (stopped()) return null
  const added = await importBytes(name, bytes)
  if (added.isNew) await readMetadata(added.book).catch(console.error)
  await emit('library-changed')
  return added
}

const meta = (doc: Document, ...names: string[]) => {
  for (const n of names) {
    const said = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.getAttribute('content')?.trim()
    if (said) return said
  }
  return ''
}

async function readArticle(html: string, url: string, onPictures: (p: Progress) => void, stopped: () => boolean): Promise<Article | null> {
  // Nothing in it runs or loads: a document made this way is not on show.
  const doc = new DOMParser().parseFromString(html, 'text/html')
  // Its links are relative to where it came from, not to the app.
  const base = doc.querySelector('base') ?? doc.head.appendChild(doc.createElement('base'))
  try {
    base.href = new URL(base.getAttribute('href') ?? '', url).href
  } catch {
    base.href = url
  }
  for (const img of doc.querySelectorAll('img')) fullPicture(img)
  bareHeadings(doc)
  const [lang, rtl] = [doc.documentElement.lang || meta(doc, 'og:locale').replace('_', '-'), (doc.documentElement.dir || doc.body.dir).toLowerCase() === 'rtl']
  const coverAt = absolute(meta(doc, 'og:image:secure_url', 'og:image', 'twitter:image'), url)
  const found = new Readability<Node>(doc, { serializer: (n) => n, charThreshold: 300 }).parse()
  if (!found?.content || (found.textContent ?? '').trim().length < LEAST) throw new Error(t('article.none'))

  const clean = tidy(found.content, url)
  const title = (found.title || new URL(url).hostname).replace(/\s+/g, ' ').trim()
  // The title is written above it already.
  const first = clean.querySelector('h1, h2')
  if (first && first.textContent!.replace(/\s+/g, ' ').trim() === title) first.remove()
  const headings = [...clean.querySelectorAll('h1, h2, h3')].flatMap((h, i) => {
    const text = h.textContent!.replace(/\s+/g, ' ').trim()
    h.id ||= `part-${i + 1}`
    return text ? [{ id: h.id, text, level: Number(h.tagName[1]) }] : []
  })

  const { pictures, cover } = await takePictures(clean, coverAt, url, onPictures, stopped)
  if (stopped()) return null
  const published = found.publishedTime || meta(doc, 'article:published_time', 'date')
  const xml = new XMLSerializer()
  return {
    title,
    author: (found.byline ?? '').replace(/\s+/g, ' ').replace(/^(by|от|par)\s+/i, '').trim().slice(0, 120),
    site: (found.siteName ?? '').trim(),
    published: /^\d{4}-\d\d-\d\d/.exec(published)?.[0] ?? '',
    about: (found.excerpt ?? '').trim().slice(0, 1000),
    url,
    lang: lang || found.lang || '',
    rtl: rtl || found.dir === 'rtl',
    body: [...clean.childNodes].map((n) => xml.serializeToString(n)).join(''),
    headings,
    pictures,
    cover,
  }
}

const absolute = (src: string, url: string) => {
  try {
    const at = new URL(src, url)
    return src && /^https?:$/.test(at.protocol) ? at.href : ''
  } catch {
    return ''
  }
}

/** The largest in `srcset`; the address may have commas in it. */
const largest = (srcset: string) =>
  [...srcset.matchAll(/(\S*[^,\s])(?:\s+([\d.]+)[wx])?\s*(?:,|$)/g)].map((m) => ({ at: m[1]!, size: Number(m[2] ?? 1) })).sort((a, b) => b.size - a.size)[0]?.at

/** Pictures often load only when scrolled to: until then `src` is empty, or a tiny stand-in. */
function fullPicture(img: HTMLImageElement) {
  const src = img.getAttribute('src') ?? ''
  const later = img.dataset.src || img.dataset.original || img.dataset.lazySrc
  const sets = [img.getAttribute('srcset'), img.dataset.srcset, ...[...(img.closest('picture')?.querySelectorAll('source') ?? [])].flatMap((s) => [s.getAttribute('srcset'), s.dataset.srcset])]
  if (!src || src.startsWith('data:')) {
    const real = later || largest(sets.find((s) => s && !s.startsWith('data:')) ?? '')
    if (real) img.setAttribute('src', real)
  }
  img.removeAttribute('srcset')
  // The rest of <picture> would be picked in place of it.
  for (const s of img.closest('picture')?.querySelectorAll('source') ?? []) s.remove()
}

/** A heading in a box of its own, with an "edit" link beside it (Wikipedia), would be thrown out with the box. */
function bareHeadings(doc: Document) {
  for (const extra of doc.querySelectorAll('.mw-editsection')) extra.remove()
  for (const h of doc.querySelectorAll('h2, h3, h4')) {
    const own = h.textContent!.trim().length
    for (let box = h.parentElement; own && box?.tagName === 'DIV' && box.textContent!.trim().length - own < 12 && !box.querySelector('img'); box = h.parentElement) box.replaceWith(h)
  }
}

function tidy(content: Node, url: string): HTMLElement {
  const box = document.implementation.createHTMLDocument('').createElement('div')
  box.append(box.ownerDocument.importNode(content, true))
  // A video is left as a link to it.
  for (const f of box.querySelectorAll('iframe, video, audio, embed, object')) {
    const at = absolute(f.getAttribute('src') ?? f.querySelector('source')?.getAttribute('src') ?? f.getAttribute('data') ?? '', url)
    const line = box.ownerDocument.createElement('p')
    if (at) Object.assign(line.appendChild(box.ownerDocument.createElement('a')), { href: at, textContent: at })
    at ? f.replaceWith(line) : f.remove()
  }
  const clean = DOMPurify.sanitize(box, {
    USE_PROFILES: { html: true, mathMl: true },
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea', 'dialog', 'picture', 'source'],
    FORBID_ATTR: ['style', 'class', 'srcset', 'sizes', 'loading', 'width', 'height', 'background', 'bgcolor', 'color', 'face', 'tabindex'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM: true,
  }) as HTMLElement
  // Links to a place on the same page stay inside the book.
  const page = url.split('#')[0]!
  const ids = new Set([...clean.querySelectorAll('[id]')].map((e) => e.id))
  for (const a of clean.querySelectorAll('a[href]')) {
    const [at, place] = a.getAttribute('href')!.split('#') as [string, string | undefined]
    if (place === undefined || (at && at !== page)) continue
    if (ids.has(place)) a.setAttribute('href', `#${place}`)
    else if (!at) a.removeAttribute('href')
  }
  return clean
}

/** What a picture is, by its first bytes; an SVG by what the website calls it. */
function pictureKind(b: Uint8Array, contentType: string): [string, string] | null {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0))
  if (b[0] === 0x89 && at(1, 'PNG')) return ['png', 'image/png']
  if (b[0] === 0xff && b[1] === 0xd8) return ['jpg', 'image/jpeg']
  if (at(0, 'GIF8')) return ['gif', 'image/gif']
  if (at(0, 'RIFF') && at(8, 'WEBP')) return ['webp', 'image/webp']
  if (at(4, 'ftypavif')) return ['avif', 'image/avif']
  return /^image\/svg\+xml/i.test(contentType) ? ['svg', 'image/svg+xml'] : null
}

/** Bring the pictures into the book. One that cannot be had leaves its description. */
async function takePictures(clean: HTMLElement, coverAt: string, url: string, onPictures: (p: Progress) => void, stopped: () => boolean) {
  const images = new Map<string, HTMLImageElement[]>()
  for (const img of clean.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? ''
    if (src.startsWith('data:image/')) continue
    const at = absolute(src, url)
    if (at) images.set(at, [...(images.get(at) ?? []), img])
    else img.remove()
  }
  const wanted = [...new Set([...images.keys(), coverAt].filter(Boolean))]
  const got = new Map<string, Picture>()
  let [next, done, size] = [0, 0, 0]
  const progress = () => onPictures({ done, total: wanted.length })
  progress()
  const worker = async () => {
    while (next < wanted.length && !stopped()) {
      const n = next++
      const at = wanted[n]!
      if ((n < MOST_PICTURES || at === coverAt) && size < MOST_BYTES) {
        const it = await get(at, url).catch(() => null)
        const kind = it && pictureKind(it.bytes, it.contentType)
        if (kind) {
          size += it.bytes.length
          got.set(at, { file: `p${n + 1}.${kind[0]}`, mime: kind[1], bytes: it.bytes })
        }
      }
      done++
      progress()
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))

  for (const [at, all] of images) {
    const p = got.get(at)
    for (const img of all) {
      if (p) img.setAttribute('src', p.file)
      else if (img.alt.trim()) img.replaceWith(Object.assign(img.ownerDocument.createElement('em'), { textContent: `[${img.alt.trim()}]` }))
      else img.remove()
    }
  }
  const cover = got.get(coverAt) ?? null
  // In the order they are in the article, whichever came first. One that is also the cover is in the book once.
  return { pictures: [...images.keys()].flatMap((at) => (got.has(at) && got.get(at) !== cover ? [got.get(at)!] : [])), cover }
}
