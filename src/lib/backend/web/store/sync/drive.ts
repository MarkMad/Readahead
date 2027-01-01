// Google Drive as the place the sync document and the books are kept: a "Readahead" folder in the person's own Drive
// (src-tauri/src/sync/gdrive.rs). The page never holds the sign-in: ReadaheadServer does, and hands out access tokens
// that last an hour (POST /auth/token). The Drive API itself is called from here, which Google allows from a page.

import type { Provider } from './engine'
import { type Area, LEGACY_STATE_FILE, STATE_FILE, VERSION_FILE } from './layout'

const FILES_URL = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
const FOLDER_NAME = 'Readahead'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
/** Up to this size a file goes up in one request. Drive takes no larger ones that way. */
const SMALL = 5 * 1024 * 1024
/** How often a request is tried again when Google says there are too many, or cannot answer just now. */
const TRIES = 5

/** The server's answer when it has no sign-in for this browser, or Google has taken it back. */
export class NotConnected extends Error {}

/** A content type from the file name, so Drive can preview what it can. */
function mimeOf(name: string): string {
  const types: Record<string, string> = {
    json: 'application/json',
    epub: 'application/epub+zip', pdf: 'application/pdf', txt: 'text/plain', rtf: 'application/rtf', csv: 'text/csv', md: 'text/markdown', markdown: 'text/markdown',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
    djvu: 'image/vnd.djvu', djv: 'image/vnd.djvu', cbz: 'application/zip', cbr: 'application/vnd.rar', cb7: 'application/x-7z-compressed', fbz: 'application/zip',
  }
  return types[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream'
}

/** What Google said went wrong, in a line. */
async function failure(what: string, res: Response): Promise<string> {
  let detail = ''
  try {
    detail = (await res.json())?.error?.message ?? ''
  } catch {
    /* not JSON */
  }
  return `${what} failed (${res.status}${detail ? `: ${detail}` : ''})`
}

const keyOf = (area: Area | null, name: string) => `${area ?? ''}\0${name}`

/**
 * What the app has in this Drive. Asked for once in a sync, as every question takes Google a few tenths of a second, and
 * kept right as the sync adds and deletes files.
 */
interface Listing {
  /** The "Readahead" folder. */
  folder: string | null
  /** The folders in it. */
  areas: Map<Area, string>
  /** The id of each file, by the folder it is in (null: "Readahead" itself) and its name. */
  files: Map<string, string>
}

interface Entry {
  id: string
  name: string
  mimeType: string
  parents?: string[]
}

/** `entries` are oldest first: of two with the same name all devices take the older one. */
function listingOf(entries: Entry[]): Listing {
  const folders = entries.filter((e) => e.mimeType === FOLDER_MIME)
  const folder = folders.find((e) => e.name === FOLDER_NAME)?.id ?? null
  const listing: Listing = { folder, areas: new Map(), files: new Map() }
  if (!folder) return listing
  const places = new Map<string, Area | null>([[folder, null]])
  for (const area of ['books', 'covers', 'edits'] as const) {
    const id = folders.find((e) => e.name === area && e.parents?.includes(folder))?.id
    if (!id) continue
    listing.areas.set(area, id)
    places.set(id, area)
  }
  for (const e of entries) {
    const parent = e.mimeType === FOLDER_MIME ? undefined : e.parents?.find((p) => places.has(p))
    if (parent === undefined) continue
    const key = keyOf(places.get(parent)!, e.name)
    if (!listing.files.has(key)) listing.files.set(key, e.id)
  }
  return listing
}

/** One sync with Google Drive. */
export class Drive implements Provider {
  private token: { value: string; until: number } | null = null
  private listed: Promise<Listing> | null = null
  /** Folders being made, so that two uploads do not make one each. */
  private making = new Map<Area | null, Promise<string>>()

  /** An access token from the server, kept until a minute before it runs out. */
  private async accessToken(): Promise<string> {
    if (this.token && this.token.until > Date.now()) return this.token.value
    let res: Response
    try {
      res = await fetch('/auth/token', { method: 'POST', headers: { 'X-Requested-With': 'readahead' }, credentials: 'same-origin' })
    } catch (e) {
      throw `Could not reach the Readahead server: ${e instanceof Error ? e.message : e}`
    }
    if (res.status === 401) throw new NotConnected('Google Drive is not connected')
    if (!res.ok) throw await failure('Signing in to Google', res)
    const { access_token, expires_in } = (await res.json()) as { access_token: string; expires_in: number }
    this.token = { value: access_token, until: Date.now() + Math.max(0, expires_in - 60) * 1000 }
    return access_token
  }

  /** What Google answers, if it is not a refusal (or that the file is gone, with `orGone`). */
  private async api(what: string, url: string, init: RequestInit = {}, orGone = false): Promise<Response> {
    let isRenewed = false
    for (let tries = 1; ; tries++) {
      const headers = new Headers(init.headers)
      headers.set('Authorization', `Bearer ${await this.accessToken()}`)
      let res: Response
      try {
        res = await fetch(url, { ...init, headers })
      } catch (e) {
        throw `Could not reach Google Drive: ${e instanceof Error ? e.message : e}`
      }
      if (res.ok || (orGone && res.status === 404)) return res
      if (res.status === 401 && !isRenewed) {
        isRenewed = true
        this.token = null
        continue
      }
      // A file that was being made when the server failed may be there: making it again would leave two.
      const isBusy =
        res.status === 429 || (res.status >= 500 && init.method !== 'POST') || (res.status === 403 && /rateLimitExceeded/i.test(await res.clone().text()))
      if (!isBusy || tries === TRIES) throw await failure(what, res)
      // Twice as long each time, and not the same for all that were turned away together.
      await new Promise((done) => setTimeout(done, 500 * 2 ** tries + Math.random() * 500))
    }
  }

  /** What is in the Drive. The app sees only the files it made itself. */
  private listing(): Promise<Listing> {
    return (this.listed ??= this.list())
  }

  private async list(): Promise<Listing> {
    const entries: Entry[] = []
    let page: string | undefined
    do {
      const query = new URLSearchParams({
        q: 'trashed = false',
        fields: 'nextPageToken, files(id, name, mimeType, parents)',
        orderBy: 'createdTime',
        pageSize: '1000',
      })
      if (page) query.set('pageToken', page)
      const res = await this.api('Listing the synced files', `${FILES_URL}?${query}`)
      const body = (await res.json()) as { files?: Entry[]; nextPageToken?: string }
      entries.push(...(body.files ?? []))
      page = body.nextPageToken
    } while (page)
    return listingOf(entries)
  }

  private async makeFolder(area: Area | null): Promise<string> {
    const listing = await this.listing()
    const name = area ?? FOLDER_NAME
    const parents = area ? [await this.folderId(null)] : undefined
    const res = await this.api(`Creating the ${name} folder`, FILES_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents }),
    })
    const { id } = (await res.json()) as { id?: string }
    if (!id) throw `Could not create the ${name} folder`
    if (area) listing.areas.set(area, id)
    else listing.folder = id
    return id
  }

  /** The "Readahead" folder, or one in it. Made if it is not there. */
  private async folderId(area: Area | null): Promise<string> {
    const { folder, areas } = await this.listing()
    const id = area ? areas.get(area) : folder
    if (id) return id
    let made = this.making.get(area)
    if (!made) {
      made = this.makeFolder(area).finally(() => this.making.delete(area))
      this.making.set(area, made)
    }
    return made
  }

  private async idOf(area: Area | null, name: string): Promise<string | null> {
    return (await this.listing()).files.get(keyOf(area, name)) ?? null
  }

  private async names(area: Area | null): Promise<string[]> {
    const prefix = keyOf(area, '')
    return [...(await this.listing()).files.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
  }

  private async downloadIn(area: Area | null, name: string): Promise<Uint8Array | null> {
    const id = await this.idOf(area, name)
    if (!id) return null
    const res = await this.api(`Downloading ${name}`, `${FILES_URL}/${id}?alt=media`)
    return new Uint8Array(await res.arrayBuffer())
  }

  /**
   * Create or replace a file: in one request if it is small, or else with one that opens the upload and one that sends the
   * bytes, which works for any size.
   */
  private async uploadIn(area: Area | null, name: string, data: Uint8Array): Promise<void> {
    const what = `Uploading ${name}`
    const mime = mimeOf(name)
    const id = await this.idOf(area, name)
    const url = id ? `${UPLOAD_URL}/${id}` : UPLOAD_URL
    const method = id ? 'PATCH' : 'POST'
    const about = JSON.stringify(id ? {} : { name, parents: [await this.folderId(area)] })
    let res: Response
    if (data.length <= SMALL) {
      const mark = `readahead-${crypto.randomUUID()}`
      const head = `--${mark}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${about}\r\n--${mark}\r\nContent-Type: ${mime}\r\n\r\n`
      const body = new Blob([head, data as BlobPart, `\r\n--${mark}--`])
      res = await this.api(what, `${url}?uploadType=multipart`, { method, headers: { 'Content-Type': `multipart/related; boundary=${mark}` }, body })
    } else {
      const start = await this.api(what, `${url}?uploadType=resumable`, {
        method, headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(data.length) }, body: about,
      })
      const session = start.headers.get('location')
      if (!session) throw 'Google Drive did not start the upload'
      res = await this.api(what, session, { method: 'PUT', headers: { 'Content-Type': mime }, body: data as BodyInit })
    }
    const made = (await res.json().catch(() => null)) as { id?: string } | null
    if (made?.id) (await this.listing()).files.set(keyOf(area, name), made.id)
  }

  private async deleteIn(area: Area | null, name: string): Promise<void> {
    const id = await this.idOf(area, name)
    if (!id) return
    // Already gone is as good as deleted.
    await this.api(`Deleting ${name}`, `${FILES_URL}/${id}`, { method: 'DELETE' }, true)
    ;(await this.listing()).files.delete(keyOf(area, name))
  }

  readRoot = (name: string) => this.downloadIn(null, name)
  writeRoot = (name: string, data: Uint8Array) => this.uploadIn(null, name, data)

  listArea = (area: Area) => this.names(area)

  async readArea(area: Area, name: string): Promise<Uint8Array> {
    const bytes = await this.downloadIn(area, name)
    if (!bytes) throw `${name} is not in Google Drive`
    return bytes
  }

  writeArea = (area: Area, name: string, data: Uint8Array) => this.uploadIn(area, name, data)
  deleteArea = (area: Area, name: string) => this.deleteIn(area, name)

  listLegacyBlobs = async () =>
    (await this.names(null)).filter((n) => n !== LEGACY_STATE_FILE && n !== STATE_FILE && n !== VERSION_FILE)

  async readLegacyBlob(name: string): Promise<Uint8Array> {
    const bytes = await this.downloadIn(null, name)
    if (!bytes) throw `${name} is not in Google Drive`
    return bytes
  }

  deleteLegacyBlob = (name: string) => this.deleteIn(null, name)

  /** Move & rename a legacy v1 file from the root `Readahead/` folder into a v2 subfolder with zero bandwidth. */
  async moveLegacyBlob(legacyName: string, area: Area, newName: string): Promise<void> {
    const fileId = await this.idOf(null, legacyName)
    if (!fileId) throw `${legacyName} is not in Google Drive`
    const query = new URLSearchParams({ addParents: await this.folderId(area), removeParents: await this.folderId(null) })
    await this.api(`Moving ${legacyName}`, `${FILES_URL}/${fileId}?${query}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName }),
    })
    const { files } = await this.listing()
    files.delete(keyOf(null, legacyName))
    files.set(keyOf(area, newName), fileId)
  }
}
