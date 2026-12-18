// Online catalogs (src-tauri/src/opds.rs). A page cannot read a catalog itself (they send no CORS headers), so what is
// fetched goes through ReadaheadServer's proxy, which only goes to the public internet.

import { call } from './store/client'
import { pictureType } from './store/format'

const GUARD = { 'X-Requested-With': 'readahead' }

/** A feed is read whole, up to this size; a book is a download. As the server's limits. */
async function fetchVia(url: string, kind: 'feed' | 'book'): Promise<{ url: string; bytes: Uint8Array }> {
  let res: Response
  try {
    res = await fetch(`/api/proxy?${new URLSearchParams({ url, kind })}`, { headers: GUARD, credentials: 'same-origin' })
  } catch (e) {
    throw `Could not reach the Readahead server: ${e instanceof Error ? e.message : e}`
  }
  if (!res.ok) {
    let message = ''
    try {
      message = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      /* not JSON */
    }
    throw message || `The catalog could not be fetched (${res.status})`
  }
  return { url: res.headers.get('x-final-url') || url, bytes: new Uint8Array(await res.arrayBuffer()) }
}

export const commands: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {
  /** A catalog page, and the address it finally came from (it may have been redirected). */
  async opds_fetch({ url }) {
    const { url: final, bytes } = await fetchVia(String(url), 'feed')
    return { url: final, body: new TextDecoder().decode(bytes) }
  },

  /** Download a book a catalog offers and add it to the library. `format` is what the catalog says it is. */
  async opds_download({ url, format, title }) {
    const { bytes } = await fetchVia(String(url), 'book')
    return call('import_download', { format: String(format ?? ''), title: String(title ?? '') }, bytes)
  },

  /** Keep the picture the catalog showed for a book as its cover: many files carry none. */
  async opds_cover({ id, url }) {
    const { bytes } = await fetchVia(String(url), 'feed')
    const kind = pictureType(bytes)
    if (!kind) throw 'That is not a picture'
    await call('save_cover', {}, bytes, { 'x-book-id': String(id), 'content-type': kind.mime })
    return null
  },
}
