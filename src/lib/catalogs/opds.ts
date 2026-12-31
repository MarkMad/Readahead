import { t } from '../i18n'
// Reading online catalogs (OPDS 1, which is XML, and OPDS 2, which is JSON) into one shape. foliate-js parses OPDS 1
// into the same layout OPDS 2 has.
import { invoke } from '@tauri-apps/api/core'
import { browsing } from './catalogs.svelte'
import { reaching } from '../platform/homeNetwork'
import { getFeed, getOpenSearch, getPublication, SYMBOL } from '../../../vendor/foliate-js/opds.js'
import { plainText, type Book } from '../library/library'

export interface CatalogLink {
  title: string
  summary: string
  url: string
}

export interface CatalogBook {
  title: string
  author: string
  summary: string
  image: string
  /** The same picture at full size, where the catalog has one: kept as the cover of a book whose file has none. */
  cover: string
  /** The best file this app can read, or null when there is none to be had. */
  file: { url: string; format: string } | null
}

export interface Section {
  title: string
  /** The section's own page, listing all of it. */
  more: string
  links: CatalogLink[]
  books: CatalogBook[]
}

export interface Feed {
  title: string
  sections: Section[]
  /** The next page of a long list; '' on the last. */
  next: string
  search: { href: string; base: string; description: boolean } | null
}

const FORMATS: Record<string, string> = {
  'application/epub+zip': 'epub',
  'application/x-mobi8-ebook': 'azw3',
  'application/vnd.amazon.ebook': 'azw3',
  'application/x-mobipocket-ebook': 'mobi',
  'application/x-fictionbook+xml': 'fb2',
  'application/x-fictionbook': 'fb2',
  'text/fb2+xml': 'fb2',
  'application/fb2+zip': 'fbz',
  'application/x-zip-compressed-fb2': 'fbz',
  'application/x-cbz': 'cbz',
  'application/vnd.comicbook+zip': 'cbz',
  'application/x-cbr': 'cbr',
  'application/vnd.comicbook-rar': 'cbr',
  'application/x-cb7': 'cb7',
  'application/pdf': 'pdf',
  'image/vnd.djvu': 'djvu',
  'image/x-djvu': 'djvu',
  'image/x.djvu': 'djvu',
  'application/rtf': 'rtf',
  'text/rtf': 'rtf',
  'text/plain': 'txt',
}
/** Which to take when a book comes in several. */
const PREFERRED = ['epub', 'azw3', 'mobi', 'fb2', 'fbz', 'cbz', 'cbr', 'cb7', 'pdf', 'djvu', 'rtf', 'txt']
const ACQUIRE = 'http://opds-spec.org/acquisition'

// The parsed documents are loosely shaped: OPDS 2 allows strings, objects or lists in most places.
type Raw = any

const list = (x: Raw): Raw[] => (x == null ? [] : Array.isArray(x) ? x : [x])
const text = (x: Raw): string => (typeof x === 'string' ? x : x ? String(Object.values(x)[0] ?? '') : '')
const rels = (link: Raw): string[] => list(link?.rel)
const oneLine = (x: Raw) => text(x).replace(/\s+/g, ' ').trim()

function resolve(href: string | undefined, base: string): string {
  if (!href) return ''
  try {
    return new URL(href, base).href
  } catch {
    return ''
  }
}

function toBook(p: Raw, base: string): CatalogBook {
  const links = list(p.links)
  const files = links
    .filter((l) => rels(l).some((r) => r.startsWith(ACQUIRE) && !/\/(buy|borrow|subscribe|sample)$/.test(r)))
    .map((l) => ({ url: resolve(l.href, base), format: FORMATS[String(l.type ?? '').split(';')[0]!.trim().toLowerCase()] ?? '' }))
    .filter((f) => f.url && f.format)
    .sort((a, b) => PREFERRED.indexOf(a.format) - PREFERRED.indexOf(b.format) || +/noimages/.test(a.url) - +/noimages/.test(b.url))
  const images = list(p.images)
  const image = images.find((l) => rels(l).some((r) => r.includes('thumbnail'))) ?? images[0]
  const content = p.metadata?.[SYMBOL.CONTENT]
  return {
    title: oneLine(p.metadata?.title) || t('cat.untitled'),
    author: list(p.metadata?.author).map((a) => oneLine(typeof a === 'string' ? a : a?.name)).filter(Boolean).join(', '),
    summary: plainText(content?.value ?? text(p.metadata?.description)),
    image: resolve(image?.href, base),
    cover: resolve((images.find((l) => !rels(l).some((r) => r.includes('thumbnail'))) ?? image)?.href, base),
    file: files[0] ?? null,
  }
}

/** A feed's entries, books and ways further in apart (foliate lists a mixed feed under one of the two). */
function toSection(from: Raw, base: string): Section {
  const items = [...list(from.navigation), ...list(from.publications)]
  const self = list(from.links).find((l) => rels(l).includes('self'))
  return {
    title: oneLine(from.metadata?.title),
    more: from.metadata ? resolve(self?.href, base) : '',
    books: items.filter((x) => x?.metadata).map((x) => toBook(x, base)),
    links: items
      .filter((x) => x && !x.metadata && x.href)
      .map((x) => ({
        title: oneLine(x.title) || x.href,
        summary: plainText(text(x[SYMBOL.SUMMARY] ?? x.description)),
        url: resolve(x.href, base),
      })),
  }
}

function toFeed(raw: Raw, base: string): Feed {
  const links = list(raw.links)
  const next = links.find((l) => rels(l).includes('next'))
  const search = links.find((l) => rels(l).includes('search') && l.href)
  const description = String(search?.type ?? '').includes('opensearchdescription')
  const top = toSection({ navigation: raw.navigation, publications: raw.publications }, base)
  return {
    title: oneLine(raw.metadata?.title),
    sections: [top, ...list(raw.groups).map((g) => toSection(g, base))].filter((s) => s.books.length || s.links.length),
    next: resolve(next?.href, base),
    search: search && (description || search.href.includes('{')) ? { href: search.href, base, description } : null,
  }
}

function parseXml(body: string): Document {
  const doc = new DOMParser().parseFromString(body, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error(t('cat.notOpds'))
  return doc
}

export function parseFeed(body: string, url: string): Feed {
  const source = body.replace(/^﻿/, '').trimStart()
  if (source.startsWith('{')) return toFeed(JSON.parse(source), url)
  const root = parseXml(source).documentElement
  // Some catalogs answer for one book with a lone entry.
  if (root.localName === 'entry') return toFeed({ publications: [getPublication(root)] }, url)
  if (root.localName !== 'feed') throw new Error(t('cat.notOpds'))
  return toFeed(getFeed(root.ownerDocument), url)
}

const fetchPage = (url: string) =>
  reaching(url, () => invoke<{ url: string; body: string }>('opds_fetch', { url, catalog: browsing() }))

export async function loadFeed(url: string): Promise<Feed> {
  const page = await fetchPage(url)
  return parseFeed(page.body, page.url)
}

export type Field = 'title' | 'author' | 'translator' | 'subject' | 'language'

export interface Searcher {
  /** What can be searched by besides plain words; differs from catalog to catalog. */
  fields: Field[]
  /** The address of the results. */
  url(words: string, by: Partial<Record<Field, string>>): string
}

/** The names catalogs give those fields in their search addresses. */
const FIELDS: Record<string, Field> = { title: 'title', author: 'author', contributor: 'translator' }

export async function prepareSearch(search: NonNullable<Feed['search']>): Promise<Searcher> {
  // Project Gutenberg takes fields as prefixes among the words ("a.twain"), and the description it links to is gone.
  if (/(^|\.)gutenberg\.org$/.test(new URL(search.base).hostname)) {
    const prefix: Partial<Record<Field, string>> = { title: 't', author: 'a', subject: 's', language: 'l' }
    return {
      fields: Object.keys(prefix) as Field[],
      url(words, by) {
        const marked = Object.entries(by).flatMap(([field, value]) =>
          value.split(/\s+/).filter(Boolean).map((w) => `${prefix[field as Field]}.${w}`),
        )
        const query = [words, ...marked].filter(Boolean).join(' ')
        return `https://www.gutenberg.org/ebooks/search.opds/?query=${encodeURIComponent(query)}`
      },
    }
  }

  if (search.description) {
    const page = await fetchPage(resolve(search.href, search.base))
    const doc = parseXml(page.body)
    // Often a web page is listed first: take the address that answers with a feed.
    const addresses = [...doc.getElementsByTagNameNS('*', 'Url')]
    const feeds = addresses.filter((u) => u.getAttribute('type')?.startsWith('application/atom+xml'))
    if (feeds.length) addresses.filter((u) => !feeds.includes(u)).forEach((u) => u.remove())
    const opensearch = getOpenSearch(doc)
    const params: { ns: string | null; name: string }[] = opensearch.params
    return {
      fields: params.flatMap((p) => FIELDS[p.name] ?? []),
      url(words, by) {
        const values = new Map<string | null, Map<string, string>>()
        for (const { ns, name } of params) {
          const value = name === 'searchTerms' ? words : by[FIELDS[name]!]
          if (value) (values.get(ns) ?? values.set(ns, new Map()).get(ns)!).set(name, value)
        }
        return resolve(opensearch.search(values), page.url)
      },
    }
  }

  // A template: `{searchTerms}` and `{atom:author}` (OPDS 1), or `{?query,title,author}` (OPDS 2).
  const listed = /\{\?([^}]*)\}/.exec(search.href)
  const names = listed ? listed[1]!.split(',') : [...search.href.matchAll(/\{(?:[^}:]*:)?([^}?]+)\??\}/g)].map((m) => m[1]!)
  return {
    fields: names.flatMap((n) => FIELDS[n] ?? []),
    url(words, by) {
      const value = (name: string) => (name === 'query' || name === 'searchTerms' ? words : (by[FIELDS[name]!] ?? ''))
      const filled = listed
        ? search.href.replace(listed[0], `?${new URLSearchParams(names.filter(value).map((n) => [n, value(n)]))}`)
        : search.href.replace(/\{(?:[^}:]*:)?([^}?]+)\??\}/g, (_, name) => encodeURIComponent(value(name)))
      return resolve(filled, search.base)
    },
  }
}

/** Save the picture of a book from `catalog` as its cover. */
export async function saveCatalogCover(id: string, url: string, catalog: string | null = null): Promise<void> {
  if (!url) return
  if (!url.startsWith('data:')) return invoke('opds_cover', { id, url, catalog })
  // Some catalogs put the picture in the feed itself.
  const picture = await (await fetch(url)).blob()
  await invoke('save_cover', await picture.arrayBuffer(), { headers: { 'x-book-id': id, 'content-type': picture.type } })
}

export const downloadBook = (file: NonNullable<CatalogBook['file']>, title: string, catalog: string | null = null) =>
  invoke<{ book: Book; isNew: boolean }>('opds_download', { url: file.url, format: file.format, title, catalog })
