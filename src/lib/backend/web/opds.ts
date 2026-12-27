// Online catalogs (src-tauri/src/opds.rs). A page cannot read a catalog itself (they send no CORS headers), so what is
// fetched goes through ReadaheadServer's proxy, which only goes to the public internet. A catalog's password is kept in
// this browser and goes along in a header, which the server passes on to that catalog and does not keep.

import { call } from './store/client'
import { pictureType } from './store/format'
import { basic, covers, type SignedIn } from './catalogSignIn'

const GUARD = { 'X-Requested-With': 'readahead' }

/** A feed is read whole, up to this size; a book is a download. As the server's limits. */
async function fetchVia(address: string, kind: 'feed' | 'book', catalog?: unknown, what = 'The catalog'): Promise<{ url: string; bytes: Uint8Array; type: string }> {
  const own = typeof catalog === 'string' && covers(catalog, address)
  const signIn = own ? await call<SignedIn | null>('catalog_sign_in', { url: catalog }) : null
  // Never in the address: that is what servers write in their logs.
  const plain = new URL(address)
  plain.username = plain.password = ''
  const url = plain.href
  let res: Response
  try {
    res = await fetch(`/api/proxy?${new URLSearchParams({ url, kind })}`, {
      headers: { ...GUARD, ...(signIn && { 'X-Catalog-Authorization': basic(signIn) }) },
      credentials: 'same-origin',
    })
  } catch (e) {
    throw `Could not reach the Readahead server: ${e instanceof Error ? e.message : e}`
  }
  if (res.status === 401 && own) throw signIn ? 'catalog-wrong-sign-in' : 'catalog-needs-sign-in'
  if (!res.ok) {
    let message = ''
    try {
      message = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      /* not JSON */
    }
    throw message || `${what} could not be fetched (${res.status})`
  }
  return { url: res.headers.get('x-final-url') || url, bytes: new Uint8Array(await res.arrayBuffer()), type: res.headers.get('content-type') ?? '' }
}

export const commands: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {
  /** A page to keep as a book, or a picture on it (src-tauri/src/articles.rs). */
  async article_fetch({ url, page }) {
    const { url: final, bytes, type } = await fetchVia(String(url), page ? 'feed' : 'book', undefined, 'The page')
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return { url: final, contentType: type, body: btoa(text) }
  },

  /** A catalog page, and the address it finally came from (it may have been redirected). */
  async opds_fetch({ url, catalog }) {
    const { url: final, bytes } = await fetchVia(String(url), 'feed', catalog)
    return { url: final, body: new TextDecoder().decode(bytes) }
  },

  /** Download a book a catalog offers and add it to the library. `format` is what the catalog says it is. */
  async opds_download({ url, format, title, catalog }) {
    const { bytes } = await fetchVia(String(url), 'book', catalog)
    return call('import_download', { format: String(format ?? ''), title: String(title ?? '') }, bytes)
  },

  /** Keep the picture the catalog showed for a book as its cover: many files carry none. */
  async opds_cover({ id, url, catalog }) {
    const { bytes } = await fetchVia(String(url), 'feed', catalog)
    const kind = pictureType(bytes)
    if (!kind) throw 'That is not a picture'
    await call('save_cover', {}, bytes, { 'x-book-id': String(id), 'content-type': kind.mime })
    return null
  },

  /** A picture of a catalog that has to be signed in to: the page cannot load those by their address. */
  async opds_picture({ url, catalog }) {
    const { bytes } = await fetchVia(String(url), 'feed', catalog)
    if (!pictureType(bytes)) throw 'That is not a picture'
    return bytes.buffer
  },
}
