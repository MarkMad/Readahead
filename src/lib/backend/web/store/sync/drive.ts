// Google Drive as the place the sync document and the books are kept: a "Readahead" folder in the person's own Drive
// (src-tauri/src/sync/gdrive.rs). The page never holds the sign-in: ReadaheadServer does, and hands out access tokens
// that last an hour (POST /auth/token). The Drive API itself is called from here, which Google allows from a page.

import { FILE_NAME, type Provider } from './engine'
import { type Area, LEGACY_STATE_FILE, STATE_FILE, VERSION_FILE } from './layout'

const FILES_URL = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
const FOLDER_NAME = 'Readahead'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

/** The server's answer when it has no sign-in for this browser, or Google has taken it back. */
export class NotConnected extends Error {}

/** A content type from the file name, so Drive can preview what it can. */
function mimeOf(name: string): string {
  const types: Record<string, string> = {
    json: 'application/json',
    epub: 'application/epub+zip', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', md: 'text/markdown', markdown: 'text/markdown',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
    cbz: 'application/zip', fbz: 'application/zip',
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

const cacheKey = (area: Area | null, name: string) => `${area ?? ''}\0${name}`

export class Drive implements Provider {
  private token: { value: string; until: number } | null = null
  /** File ids by `(parent_area, name)`, from the last listing of each folder. */
  private ids = new Map<string, string>()
  /** The id of the "Readahead" folder, once found or created. */
  private folder: string | null = null
  /** Ids of the v2 subfolders (`books`, `covers`, `edits`), once found or created. */
  private areas = new Map<Area, string>()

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

  private async api(what: string, url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${await this.accessToken()}`)
    let res: Response
    try {
      res = await fetch(url, { ...init, headers })
    } catch (e) {
      throw `Could not reach Google Drive: ${e instanceof Error ? e.message : e}`
    }
    if (res.status === 401) this.token = null
    return res
  }

  /** The "Readahead" folder: found if the app made it earlier, created if `create`. */
  private async folderId(create: boolean): Promise<string | null> {
    if (this.folder) return this.folder
    const query = new URLSearchParams({ q: `name = '${FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and trashed = false`, fields: 'files(id)', orderBy: 'createdTime', pageSize: '1' })
    const res = await this.api('Looking for the Readahead folder', `${FILES_URL}?${query}`)
    if (!res.ok) throw await failure('Looking for the Readahead folder', res)
    let id: string | null = ((await res.json()) as { files?: { id: string }[] }).files?.[0]?.id ?? null
    if (!id && create) {
      const made = await this.api('Creating the Readahead folder', FILES_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME }),
      })
      if (!made.ok) throw await failure('Creating the Readahead folder', made)
      id = ((await made.json()) as { id?: string }).id ?? null
    }
    this.folder = id
    return id
  }

  /** A v2 subfolder (`books`, `covers`, `edits`) inside the "Readahead" folder. */
  private async areaFolderId(area: Area, create: boolean): Promise<string | null> {
    const cached = this.areas.get(area)
    if (cached) return cached
    const root = await this.folderId(create)
    if (!root) return null
    const query = new URLSearchParams({
      q: `name = '${area}' and '${root}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`,
      fields: 'files(id)',
      orderBy: 'createdTime',
      pageSize: '1',
    })
    const res = await this.api(`Looking for the ${area} folder`, `${FILES_URL}?${query}`)
    if (!res.ok) throw await failure(`Looking for the ${area} folder`, res)
    let id: string | null = ((await res.json()) as { files?: { id: string }[] }).files?.[0]?.id ?? null
    if (!id && create) {
      const made = await this.api(`Creating the ${area} folder`, FILES_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: area, mimeType: FOLDER_MIME, parents: [root] }),
      })
      if (!made.ok) throw await failure(`Creating the ${area} folder`, made)
      id = ((await made.json()) as { id?: string }).id ?? null
    }
    if (id) this.areas.set(area, id)
    return id
  }

  private parentId(area: Area | null, create: boolean): Promise<string | null> {
    return area === null ? this.folderId(create) : this.areaFolderId(area, create)
  }

  private clearAreaCache(area: Area | null) {
    const prefix = `${area ?? ''}\0`
    for (const key of this.ids.keys()) {
      if (key.startsWith(prefix)) this.ids.delete(key)
    }
  }

  /** Every non-folder file in the root or in an area subfolder, as `[name, id]`. */
  private async listIn(area: Area | null): Promise<[string, string][]> {
    const folder = await this.parentId(area, false)
    if (!folder) {
      this.clearAreaCache(area)
      return []
    }
    const out: [string, string][] = []
    let page: string | undefined
    do {
      const query = new URLSearchParams({
        q: `'${folder}' in parents and mimeType != '${FOLDER_MIME}' and trashed = false`,
        fields: 'nextPageToken, files(id, name)',
        pageSize: '1000',
      })
      if (page) query.set('pageToken', page)
      const res = await this.api('Listing the synced files', `${FILES_URL}?${query}`)
      if (!res.ok) throw await failure('Listing the synced files', res)
      const body = (await res.json()) as { files?: { id: string; name: string }[]; nextPageToken?: string }
      for (const f of body.files ?? []) out.push([f.name, f.id])
      page = body.nextPageToken
    } while (page)
    this.clearAreaCache(area)
    for (const [name, id] of out) this.ids.set(cacheKey(area, name), id)
    return out
  }

  /** The id of a file in `area`, listing that folder if it isn't known yet. */
  private async idOf(area: Area | null, name: string): Promise<string | null> {
    return this.ids.get(cacheKey(area, name)) ?? (await this.listIn(area)).find(([n]) => n === name)?.[1] ?? null
  }

  private async downloadIn(area: Area | null, name: string): Promise<Uint8Array | null> {
    const id = await this.idOf(area, name)
    if (!id) return null
    const res = await this.api(`Downloading ${name}`, `${FILES_URL}/${id}?alt=media`)
    if (!res.ok) throw await failure(`Downloading ${name}`, res)
    return new Uint8Array(await res.arrayBuffer())
  }

  /**
   * Create or replace a file. A resumable upload works for any size (a plain multipart upload is limited to 5 MB): one
   * request opens it, one sends the bytes.
   */
  private async uploadIn(area: Area | null, name: string, data: Uint8Array): Promise<void> {
    const mime = mimeOf(name)
    const id = await this.idOf(area, name)
    let start: Response
    if (id) {
      start = await this.api(`Uploading ${name}`, `${UPLOAD_URL}/${id}?uploadType=resumable`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(data.length) }, body: '{}',
      })
    } else {
      const folder = await this.parentId(area, true)
      if (!folder) throw 'Could not create the Readahead folder'
      start = await this.api(`Uploading ${name}`, `${UPLOAD_URL}?uploadType=resumable`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(data.length) },
        body: JSON.stringify({ name, parents: [folder] }),
      })
    }
    if (!start.ok) throw await failure(`Uploading ${name}`, start)
    const session = start.headers.get('location')
    if (!session) throw 'Google Drive did not start the upload'
    const res = await this.api(`Uploading ${name}`, session, { method: 'PUT', headers: { 'Content-Type': mime }, body: data as BodyInit })
    if (!res.ok) throw await failure(`Uploading ${name}`, res)
    const made = (await res.json().catch(() => null)) as { id?: string } | null
    if (made?.id) this.ids.set(cacheKey(area, name), made.id)
  }

  private async deleteIn(area: Area | null, name: string): Promise<void> {
    const id = await this.idOf(area, name)
    if (!id) return
    const res = await this.api(`Deleting ${name}`, `${FILES_URL}/${id}`, { method: 'DELETE' })
    // Already gone is as good as deleted.
    if (!res.ok && res.status !== 404) throw await failure(`Deleting ${name}`, res)
    this.ids.delete(cacheKey(area, name))
  }

  readRoot = (name: string) => this.downloadIn(null, name)
  writeRoot = (name: string, data: Uint8Array) => this.uploadIn(null, name, data)

  listArea = async (area: Area) => (await this.listIn(area)).map(([n]) => n)

  async readArea(area: Area, name: string): Promise<Uint8Array> {
    const bytes = await this.downloadIn(area, name)
    if (!bytes) throw `${name} is not in Google Drive`
    return bytes
  }

  writeArea = (area: Area, name: string, data: Uint8Array) => this.uploadIn(area, name, data)
  deleteArea = (area: Area, name: string) => this.deleteIn(area, name)

  listLegacyBlobs = async () =>
    (await this.listIn(null))
      .map(([n]) => n)
      .filter((n) => n !== LEGACY_STATE_FILE && n !== STATE_FILE && n !== VERSION_FILE)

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
    const root = await this.folderId(false)
    if (!root) throw 'Could not find the Readahead folder'
    const dest = await this.areaFolderId(area, true)
    if (!dest) throw `Could not create the ${area} folder`
    const query = new URLSearchParams({ addParents: dest, removeParents: root })
    const res = await this.api(`Moving ${legacyName}`, `${FILES_URL}/${fileId}?${query}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName }),
    })
    if (!res.ok) throw await failure(`Moving ${legacyName}`, res)
    this.ids.delete(cacheKey(null, legacyName))
    this.ids.set(cacheKey(area, newName), fileId)
  }

  // Legacy v1 Provider aliases (removed once engine.ts switches to v2).
  read = () => this.readRoot(FILE_NAME)
  write = (data: Uint8Array) => this.writeRoot(FILE_NAME, data)
  listBlobs = () => this.listLegacyBlobs()
  readBlob = (name: string) => this.readLegacyBlob(name)
  writeBlob = (name: string, data: Uint8Array) => this.uploadIn(null, name, data)
  deleteBlob = (name: string) => this.deleteLegacyBlob(name)
}
