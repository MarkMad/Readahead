import { t } from '../i18n'
// The online catalogs on offer, the reader's own ones, and how far into one they have browsed.
import { invoke } from '@tauri-apps/api/core'

export interface Catalog {
  name: string
  url: string
  about: string
  /** Who signs in there, on this device: one with a password. */
  user?: string | null
}

/** What the reader typed to sign in: no `password` leaves it as it was. */
export interface SignIn {
  user: string
  password: string | null
}

/** Free catalogs that answered when checked (December 2026), from justread.app's list of OPDS catalogs. */
export const BUILTIN: Catalog[] = [
  { name: 'Project Gutenberg', url: 'https://www.gutenberg.org/ebooks/search.opds/', about: t('cat.aboutGutenberg') },
  { name: 'Ebooks libres et gratuits', url: 'https://www.ebooksgratuits.com/opds/', about: t('cat.aboutFrClassics') },
  { name: 'OpenEdition Books', url: 'https://opds.openedition.org/', about: t('cat.aboutFrAcademic') },
  { name: 'textos.info', url: 'https://textos.info/opds', about: t('cat.aboutSpanish') },
  { name: 'Wolne Lektury', url: 'https://wolnelektury.pl/opds/', about: t('cat.aboutPolish') },
  { name: 'ImWerden', url: 'https://imwerden.de/opds/', about: t('cat.aboutRussian') },
  { name: 'Knihi.com', url: 'https://knihi.com/opds.xml', about: t('cat.aboutBelarusian') },
  { name: 'bokselskap.no', url: 'https://www.bokselskap.no/wp-content/themes/bokselskap/tekster/opds/root.xml', about: t('cat.aboutNorwegian') },
  { name: '青空文庫 (Aozora Bunko)', url: 'http://aozora.textlive.net/catalog.opds', about: t('cat.aboutJaPublic') },
  { name: '達人出版会 (Tatsu-zine)', url: 'https://tatsu-zine.com/catalogs.opds', about: t('cat.aboutJaTech') },
  { name: 'Gihyo Digital Publishing', url: 'https://gihyo.jp/dp/catalogs.opds', about: t('cat.aboutJaTech') },
  { name: "O'Reilly Japan", url: 'https://www.oreilly.co.jp/ebook/catalogs.opds', about: t('cat.aboutJaTech') },
  { name: 'CBETA 漢文大藏經', url: 'https://www.cbeta.org/opds', about: t('cat.aboutChinese') },
]

export const catalogs = $state({
  /** The reader's own, kept in the library so that they sync with it. */
  custom: [] as Catalog[],
  /** The catalog pages gone into, the one on screen last; empty: the list of catalogs. */
  trail: [] as { url: string; title: string }[],
})

/** The address of the catalog being browsed: requests name it, so that its password goes with them (opds.rs). */
export const browsing = () => catalogs.trail[0]?.url ?? null

/** What a catalog answers when it wants a name and password, or did not take the ones it got (as in opds.rs). */
const SIGN_IN: Record<string, () => string> = {
  'catalog-needs-sign-in': () => t('cat.needsSignIn'),
  'catalog-wrong-sign-in': () => t('cat.wrongSignIn'),
}
export const wantsSignIn = (e: unknown) => String(e) in SIGN_IN
/** What went wrong, in words for the reader. */
export const reason = (e: unknown) => SIGN_IN[String(e)]?.() ?? (e instanceof Error ? e.message : String(e))

const host = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

export async function loadCatalogs() {
  const saved = (await invoke<{ url: string; name: string; user?: string | null }[] | null>('list_catalogs')) ?? []
  catalogs.custom = saved.map((c) => ({ ...c, about: host(c.url) }))
}

/**
 * An address without the name and password some are written with (`https://name:password@…`): the address syncs, and a
 * password does not.
 */
export function splitAddress(address: string): { url: string; user: string; password: string } {
  const url = new URL(address)
  const read = (s: string) => {
    try {
      return decodeURIComponent(s)
    } catch {
      return s
    }
  }
  const [user, password] = [read(url.username), read(url.password)]
  url.username = url.password = ''
  return { url: url.href, user, password }
}

/**
 * Add the reader's own catalog, or save the changes to `editing`, and answer its address; throws when that will not do.
 */
export async function saveCatalog(name: string, address: string, signIn: SignIn, editing?: Catalog): Promise<string> {
  const typed = address.trim()
  if (!typed) throw new Error(t('cat.enterAddress'))
  const split = splitAddress(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`)
  const url = new URL(split.url)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(t('cat.httpOnly'))
  if ([...BUILTIN, ...catalogs.custom].some((c) => c.url === url.href && c.url !== editing?.url)) {
    throw new Error(t('cat.listed'))
  }
  // One typed in the address counts when the fields are empty.
  const { user, password } = !signIn.user && split.user ? split : signIn
  // Before the catalog itself: if a computer has nowhere to keep a password, nothing is half added.
  await invoke('set_catalog_sign_in', { url: url.href, user, password, from: editing?.url ?? null })
  await invoke('add_catalog', { url: url.href, name: name.trim() || url.host })
  // The address is what tells catalogs apart: under a new one, the old entry goes.
  if (editing && editing.url !== url.href) await invoke('remove_catalog', { url: editing.url })
  await loadCatalogs()
  return url.href
}

export async function removeCatalog(url: string) {
  await invoke('remove_catalog', { url })
  await loadCatalogs()
}

/** One page back in the catalog being browsed; false when already at the list of catalogs. */
export const catalogBack = () => !!catalogs.trail.pop()
