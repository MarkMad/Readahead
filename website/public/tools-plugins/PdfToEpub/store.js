// What stays on this device: the books that are being worked on, so that an hour of reading a scanned book is not lost when
// the app closes. It is one value of up to 5 MB, as JSON.

import { toBytes, toText } from './read/bytes.js'

const MOST = 4_700_000

async function through(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(out).arrayBuffer())
}
const canPack = typeof CompressionStream !== 'undefined'
async function pack(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  return canPack ? { z: toText(await through(bytes, new CompressionStream('deflate-raw'))) } : { b: toText(bytes) }
}
async function unpack(kept) {
  const bytes = kept.z ? await through(toBytes(kept.z), new DecompressionStream('deflate-raw')) : toBytes(kept.b)
  return JSON.parse(new TextDecoder().decode(bytes))
}

export async function storeOf(api) {
  let all = { books: {} }
  const take = (value) => {
    all = { books: value?.books ?? {} }
  }
  take(await api.data.load())
  api.data.onChange(take)

  const sizeOf = (value) => JSON.stringify(value).length
  /** The oldest books go first when there is no more room, and the newest only when it is too large by itself. */
  async function save(newest) {
    while (sizeOf(all) > MOST) {
      const [old] = Object.entries(all.books).sort((a, b) => (a[0] === newest) - (b[0] === newest) || a[1].at - b[1].at)
      delete all.books[old[0]]
    }
    await api.data.save(all)
  }

  return {
    /** What was done with a book before, or null. */
    async book(id) {
      const kept = all.books[id]
      if (!kept) return null
      try {
        return await unpack(kept.work)
      } catch {
        return null
      }
    },
    /**
     * `scans`: how many of its pages are scans, and how many are read. `toMake`: its book is being made. Gives back
     * whether there was room for it.
     */
    async keepBook(id, work, { scans, toMake }) {
      const packed = await pack(work)
      all.books[id] = { at: Date.now(), scans, toMake, work: packed }
      await save(id)
      return !!all.books[id]
    },
    async dropBook(id) {
      if (!all.books[id]) return
      delete all.books[id]
      await api.data.save(all)
    },
    /** The ids of the books that are still to be made, the one that waits longest first. */
    toMake: () => Object.entries(all.books).filter(([, b]) => b.toMake).sort((a, b) => a[1].at - b[1].at).map(([id]) => id),
    /** Which format was asked for when making a book: 'epub' or 'pdf'. */
    toMakeFormat: (id) => (all.books[id]?.toMake === 'pdf' ? 'pdf' : 'epub'),
    async forgetMaking(id) {
      if (!all.books[id]?.toMake) return
      all.books[id].toMake = false
      await api.data.save(all)
    },
    /** Of a book that is begun: { at, scans: { all, read } }, or null. */
    begun: (id) => (all.books[id] ? { at: all.books[id].at, scans: all.books[id].scans } : null),
  }
}
