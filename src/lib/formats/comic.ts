import { t } from '../i18n'
// @ts-ignore: vendored, without types.
import { makeComicBook } from '../../../vendor/foliate-js/comic-book.js'
import type { ArchiveFile, Refusal } from './archive'
import type { TextBook } from './textbook'

/** Whether a comic is a ZIP, whatever its name says: many files called .cbr are. */
export const isZip = (bytes: ArrayBuffer) => {
  const [p, k] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength))
  return p === 0x50 && k === 0x4b
}

const REFUSALS: Record<Refusal, () => string> = {
  'rar-solid': () => t('fmt.rarSolid'),
  'archive-locked': () => t('fmt.archiveLocked'),
}

/** A comic in a RAR or 7z archive. Its pages are unpacked as they are needed, in a worker of its own. */
export async function makeArchiveComic(bytes: ArrayBuffer): Promise<TextBook> {
  const worker = new Worker(new URL('./archive.worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, { resolve: (value: any) => void; reject: (e: Error) => void }>()
  let asked = 0
  const ask = <T>(what: { open: ArrayBuffer } | { read: number }, transfer: Transferable[] = []) =>
    new Promise<T>((resolve, reject) => {
      waiting.set(++asked, { resolve, reject })
      worker.postMessage({ id: asked, ...what }, transfer)
    })
  worker.onmessage = ({ data }: MessageEvent<{ id: number; value?: unknown; error?: string }>) => {
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error === undefined) asker?.resolve(data.value)
    else asker?.reject(new Error(REFUSALS[data.error as Refusal]?.() ?? data.error))
  }
  worker.onerror = (e) => {
    for (const { reject } of waiting.values()) reject(new Error(e.message || 'The archive could not be read'))
    waiting.clear()
  }

  try {
    const files = await ask<ArchiveFile[]>({ open: bytes }, [bytes])
    const byName = new Map(files.map((f) => [f.name, f]))
    const book = makeComicBook({
      entries: files.map((f) => ({ filename: f.name })),
      loadBlob: (name: string) => ask<Blob>({ read: byName.get(name)!.at }),
      getSize: (name: string) => byName.get(name)?.size ?? 0,
    })
    const destroy = book.destroy
    book.destroy = () => {
      destroy()
      worker.terminate()
    }
    return book as unknown as TextBook
  } catch (e) {
    worker.terminate()
    throw e
  }
}
