// Unpacks a comic's archive away from the page (comic.ts asks it).
import wasm from 'libarchive-wasm/dist/libarchive.wasm?url'
import { Archive } from './archive'

export type Ask = { id: number; open: ArrayBuffer } | { id: number; read: number }

let archive: Archive | undefined
/** One at a time: the archive is read forward, by one reader. */
let last: Promise<unknown> = Promise.resolve()

addEventListener('message', ({ data }: MessageEvent<Ask>) => {
  last = last.then(async () => {
    try {
      if ('open' in data) {
        archive = await Archive.open(new Uint8Array(data.open), wasm)
        postMessage({ id: data.id, value: archive.files })
      } else postMessage({ id: data.id, value: archive!.read(data.read) })
    } catch (e) {
      postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) })
    }
  })
})
