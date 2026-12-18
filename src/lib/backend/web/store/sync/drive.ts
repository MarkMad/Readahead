// Google Drive as the place the sync document and the books are kept: a "Readahead" folder in the person's own Drive
// (src-tauri/src/sync/gdrive.rs). The page never holds the sign-in: ReadaheadServer does, and hands out access tokens
// that last an hour (POST /auth/token). The Drive API itself is called from here, which Google allows from a page.

import { FILE_NAME, type Provider } from './engine'

const FILES_URL = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
const FOLDER_NAME = 'Readahead'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

/** The server's answer when it has no sign-in for this browser, or Google has taken it back. */
export class NotConnected extends Error {}

/** A content type from the file name, so Drive can preview what it can. */
function mimeOf(name: string): string {
  const types: Record<string, string> = {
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

export class Drive implements Provider {
  private token: { value: string; until: number } | null = null
  /** File ids by name, from the last listing. */
  private ids = new Map<string, string>()
  /** The id of the "Readahead" folder, once found or created. */
  private folder: string | null = null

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

  /** Every file in the Readahead folder, as [name, id]. */
  private async list(): Promise<[string, string][]> {
    const folder = await this.folderId(false)
    if (!folder) {
      this.ids.clear()
      return []
    }
    const out: [string, string][] = []
    let page: string | undefined
    do {
      const query = new URLSearchParams({ q: `'${folder}' in parents and trashed = false`, fields: 'nextPageToken, files(id, name)', pageSize: '1000' })
      if (page) query.set('pageToken', page)
      const res = await this.api('Listing the synced files', `${FILES_URL}?${query}`)
      if (!res.ok) throw await failure('Listing the synced files', res)
      const body = (await res.json()) as { files?: { id: string; name: string }[]; nextPageToken?: string }
      for (const f of body.files ?? []) out.push([f.name, f.id])
      page = body.nextPageToken
    } while (page)
    this.ids = new Map(out)
    return out
  }

  /** The id of a file, listing the folder if it isn't known yet. */
  private async idOf(name: string): Promise<string | null> {
    return this.ids.get(name) ?? (await this.list()).find(([n]) => n === name)?.[1] ?? null
  }

  private async download(name: string): Promise<Uint8Array | null> {
    const id = await this.idOf(name)
    if (!id) return null
    const res = await this.api(`Downloading ${name}`, `${FILES_URL}/${id}?alt=media`)
    if (!res.ok) throw await failure(`Downloading ${name}`, res)
    return new Uint8Array(await res.arrayBuffer())
  }

  /**
   * Create or replace a file. A resumable upload works for any size (a plain multipart upload is limited to 5 MB): one
   * request opens it, one sends the bytes.
   */
  private async upload(name: string, mime: string, data: Uint8Array): Promise<void> {
    const id = await this.idOf(name)
    let start: Response
    if (id) {
      start = await this.api(`Uploading ${name}`, `${UPLOAD_URL}/${id}?uploadType=resumable`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(data.length) }, body: '{}',
      })
    } else {
      const folder = await this.folderId(true)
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
    if (made?.id) this.ids.set(name, made.id)
  }

  read = () => this.download(FILE_NAME)
  write = (data: Uint8Array) => this.upload(FILE_NAME, 'application/json', data)
  listBlobs = async () => (await this.list()).map(([n]) => n).filter((n) => n !== FILE_NAME)

  async readBlob(name: string): Promise<Uint8Array> {
    const bytes = await this.download(name)
    if (!bytes) throw `${name} is not in Google Drive`
    return bytes
  }

  writeBlob = (name: string, data: Uint8Array) => this.upload(name, mimeOf(name), data)

  async deleteBlob(name: string): Promise<void> {
    const id = await this.idOf(name)
    if (!id) return
    const res = await this.api(`Deleting ${name}`, `${FILES_URL}/${id}`, { method: 'DELETE' })
    // Already gone is as good as deleted.
    if (!res.ok && res.status !== 404) throw await failure(`Deleting ${name}`, res)
    this.ids.delete(name)
  }
}
