// A picture to show over the whole screen (ui/ImageViewer), and saving it.
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { isMobile } from '../platform/platform'

export interface Picture {
  /** Where to load it from: a blob: address (a picture in a book), or a file of the library (a cover). */
  src: string
  /** What the book says it shows, if anything. */
  alt: string
  /** Its address was made here (a drawing), to be let go of when it is closed. */
  own?: boolean
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
}

/** Text as base64 of its UTF-8 bytes: request headers carry ASCII only. */
const ascii = (text: string) => btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''))

const sharer = (window as unknown as { ReadaheadShare?: { file(path: string, text: string): boolean } }).ReadaheadShare
export const canSharePicture = !!sharer

function fileName(name: string, type: string): { file: string; ext: string } {
  const ext = EXTENSIONS[type.split(';')[0]!] ?? 'png'
  const file = `${name.replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Picture'}.${ext}`
  return { file, ext }
}

/**
 * Save a picture blob as `name` (its extension is added). A computer asks where, with a save dialog; a phone puts it in
 * Downloads/Readahead. Returns where it went, or null when the dialog was cancelled.
 */
export async function savePictureBlob(blob: Blob, name: string): Promise<string | null> {
  const { file, ext } = fileName(name, blob.type)
  let headers: Record<string, string> = { 'x-name': ascii(file) }
  if (!isMobile) {
    const path = await save({ defaultPath: file, filters: [{ name: blob.type.startsWith('video/') ? 'Video' : 'Picture', extensions: [ext] }] })
    if (!path) return null
    headers = { 'x-path': ascii(path) }
  }
  return invoke<string>('save_picture', await blob.arrayBuffer(), { headers })
}

/**
 * Save a picture from a URL as `name` (its extension is added).
 */
export async function savePicture(src: string, name: string): Promise<string | null> {
  const blob = await (await fetch(src)).blob()
  return savePictureBlob(blob, name)
}

/** Share a picture from a URL. */
export async function sharePicture(src: string, name: string): Promise<void> {
  return sharePictureBlob(await (await fetch(src)).blob(), name)
}

/** Share a picture blob through Android's native share sheet. */
export async function sharePictureBlob(blob: Blob, name: string, text = ''): Promise<void> {
  const { file } = fileName(name, blob.type)
  const path = await invoke<string>('share_picture', await blob.arrayBuffer(), { headers: { 'x-name': ascii(file) } })
  if (!sharer?.file(path, text)) throw new Error('Could not open share sheet')
}
