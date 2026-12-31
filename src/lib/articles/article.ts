import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { Readability } from '@mozilla/readability'
import DOMPurify from 'dompurify'
import { t } from '../i18n'
import { MAX_TAG_NAME, setBookTags } from '../library/folders'
import { importBytes, listBooks, readMetadata, SUPPORTED_EXTENSIONS, type Book } from '../library/library'
import { settings } from '../settings/settings.svelte'
import { reaching } from '../platform/homeNetwork'
import { keeper } from '../plugins/kept'
import { briefDay } from '../stats/format'
import { drawable, drawCover, isBlank, logosOf } from './cover'
import { makeEpub, type Article, type Picture } from './epub'
import { decodePage, fileName, kindOf, siteAtEnd, siteInTitle, titleWithSite, withoutSite } from './link'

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

/** What every article is tagged with, beside its website's address, in any language: tags go along to the other devices. */
const TAG = 'article'
const MOST_PICTURES = 150
const MOST_BYTES = 80 * 1024 * 1024
/** Less text than this is a "please turn on JavaScript", not an article. */
const LEAST = 200

/** The book each address became, on this device: a page is a little different every time it is fetched (its adverts, "2 hours
 *  ago"), so its file alone does not tell that it is here already. */
const known = keeper<string>('rh.articles')
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, '')
const keyOf = (url: string) => url.split('#')[0]!
async function bookFrom(url: string): Promise<Book | undefined> {
  const id = known.read()[keyOf(url)]
  return id ? (await listBooks()).find((b) => b.id === id) : undefined
}

export interface Progress {
  done: number
  total: number
}

/** Add what is at an address to the library: the article on the page, or the book, if that is what is there. */
export async function addFromLink(address: string, onPictures: (p: Progress) => void, stopped: () => boolean): Promise<{ book: Book; isNew: boolean } | null> {
  const here = await bookFrom(address)
  if (here) return { book: here, isNew: false }
  const got = await reaching(address, () => get(address))
  if (stopped()) return null
  // Another address of the same page, such as a short link.
  const there = await bookFrom(got.url)
  if (there) return { book: there, isNew: false }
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
  known.change((all) => (all[keyOf(address)] = all[keyOf(got.url)] = added.book.id))
  if (added.isNew) {
    if (kind === 'page' && settings.tagArticles) await setBookTags(added.book.id, [TAG, hostOf(got.url).slice(0, MAX_TAG_NAME)])
    await readMetadata(added.book).catch(console.error)
  }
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
  // Readability takes the page apart, so what is said in its head is read first.
  const publishedAt = meta(doc, 'article:published_time', 'date')
  const coverAt = absolute(meta(doc, 'og:image:secure_url', 'og:image', 'twitter:image'), url)
  const logos = logosOf(doc, url)
  const [named, whole] = [meta(doc, 'og:site_name', 'application-name', 'apple-mobile-web-app-title'), doc.title]
  const found = new Readability<Node>(doc, { serializer: (n) => n, charThreshold: 300 }).parse()
  if (!found?.content || (found.textContent ?? '').trim().length < LEAST) throw new Error(t('article.none'))

  const clean = tidy(found.content, url)
  const host = hostOf(url)
  const titled = (found.title || host).replace(/\s+/g, ' ').trim()
  const site = (named || siteInTitle(whole, titled) || siteAtEnd(titled, host) || found.siteName || host).replace(/\s+/g, ' ').trim().slice(0, 60)
  const heading = withoutSite(titled, site)
  // The title is written above it already.
  const first = clean.querySelector('h1, h2')
  if (first && first.textContent!.replace(/\s+/g, ' ').trim() === heading) first.remove()
  const headings = [...clean.querySelectorAll('h1, h2, h3')].flatMap((h, i) => {
    const text = h.textContent!.replace(/\s+/g, ' ').trim()
    h.id ||= `part-${i + 1}`
    return text ? [{ id: h.id, text, level: Number(h.tagName[1]) }] : []
  })

  const { pictures, shown } = await takePictures(clean, coverAt, url, onPictures, stopped)
  const cover = await makeCover(shown, logos, url, heading, site)
  if (stopped()) return null
  const published = /^\d{4}-\d\d-\d\d/.exec(found.publishedTime || publishedAt)?.[0] ?? ''
  const author = (found.byline ?? '').replace(/\s+/g, ' ').replace(/^(by|от|par)\s+/i, '').trim().slice(0, 120)
  const facts = [
    `${t('article.site')}: ${site}`,
    author && `${t('details.author')}: ${author}`,
    published && `${t('details.published')}: ${briefDay(published)}`,
    `${t('article.original')}: ${url}`,
  ]
  const xml = new XMLSerializer()
  return {
    title: titleWithSite(heading, site),
    heading,
    author,
    site,
    published,
    about: [facts.filter(Boolean).join('\n'), (found.excerpt ?? '').trim().slice(0, 1000)].filter(Boolean).join('\n\n'),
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
  // In the order they are in the article, whichever came first. `shown` is the one the page shows for itself.
  return { pictures: [...images.keys()].flatMap((at) => got.get(at) ?? []), shown: got.get(coverAt) ?? null }
}

async function makeCover(shown: Picture | null, logos: string[], url: string, heading: string, site: string): Promise<Picture | null> {
  let logo: HTMLImageElement | null = null
  for (const at of logos) {
    const it = await get(at, url).catch(() => null)
    logo = it && (await drawable(it.bytes, pictureKind(it.bytes, it.contentType)?.[1] ?? 'image/x-icon'))
    if (logo && !isBlank(logo)) break
    logo = null
  }
  const bytes = await drawCover(shown && (await drawable(shown.bytes, shown.mime)), logo, heading, site).catch(() => null)
  return bytes ? { file: 'cover.jpg', mime: 'image/jpeg', bytes } : shown && { ...shown, file: `cover-${shown.file}` }
}
