// Reading a zip that may be larger than the memory: only its list of files is read, and then the files asked for. And
// writing one, a file at a time, which the browser keeps where it likes (a Blob).

import { Zip, ZipDeflate, ZipPassThrough } from 'fflate'

interface Entry {
  method: number
  size: number
  at: number
}

const TAIL = 22 + 0xffff
const BIG = 0xffffffff

export class ZipReader {
  private file: Blob
  private entries: Map<string, Entry>

  private constructor(file: Blob, entries: Map<string, Entry>) {
    this.file = file
    this.entries = entries
  }

  /** Null if it is not a zip, or not a whole one. */
  static async open(file: Blob): Promise<ZipReader | null> {
    const view = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer())
    try {
      const start = Math.max(0, file.size - TAIL)
      const tail = await view(start, file.size)
      let end = tail.byteLength - 22
      while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--
      if (end < 0) return null
      let [count, length, from] = [tail.getUint16(end + 10, true), tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)]
      if (count === 0xffff || length === BIG || from === BIG) {
        // Larger than a zip was once meant to be ("Zip64"): the same again, in wider numbers, somewhere before.
        const pointer = await view(start + end - 20, start + end)
        if (pointer.getUint32(0, true) !== 0x07064b50) return null
        const place = Number(pointer.getBigUint64(8, true))
        const wide = await view(place, place + 56)
        ;[count, length, from] = [32, 40, 48].map((at) => Number(wide.getBigUint64(at, true))) as [number, number, number]
      }
      const list = await view(from, from + length)
      const text = new TextDecoder()
      const entries = new Map<string, Entry>()
      for (let at = 0; count > 0; count--) {
        const [nameLength, extraLength, commentLength] = [28, 30, 32].map((o) => list.getUint16(at + o, true)) as [number, number, number]
        const name = text.decode(new Uint8Array(list.buffer, at + 46, nameLength))
        let size = list.getUint32(at + 20, true)
        let place = list.getUint32(at + 42, true)
        const extraEnd = at + 46 + nameLength + extraLength
        for (let x = at + 46 + nameLength; x + 4 <= extraEnd; x += 4 + list.getUint16(x + 2, true)) {
          if (list.getUint16(x, true) !== 1) continue
          // The wide numbers, only of those that did not fit, in this order.
          let next = x + 4
          const wide = () => ((next += 8), Number(list.getBigUint64(next - 8, true)))
          if (list.getUint32(at + 24, true) === BIG) wide()
          if (size === BIG) size = wide()
          if (place === BIG) place = wide()
        }
        entries.set(name, { method: list.getUint16(at + 10, true), size, at: place })
        at = extraEnd + commentLength
      }
      return new ZipReader(file, entries)
    } catch {
      return null
    }
  }

  names = (): string[] => [...this.entries.keys()]

  async read(name: string): Promise<Uint8Array | null> {
    const entry = this.entries.get(name)
    if (!entry) return null
    const head = new DataView(await this.file.slice(entry.at, entry.at + 30).arrayBuffer())
    const from = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true)
    const packed = this.file.slice(from, from + entry.size)
    if (packed.size !== entry.size || (entry.method !== 0 && entry.method !== 8)) throw `Could not read ${name}`
    const stream = entry.method ? packed.stream().pipeThrough(new DecompressionStream('deflate-raw')) : packed
    return new Uint8Array(await new Response(stream).arrayBuffer())
  }
}

export class ZipWriter {
  private parts: Blob[] = []
  private chunks: Uint8Array[] = []
  private size = 0
  private zip = new Zip((error, chunk) => {
    if (error) throw error
    this.chunks.push(chunk)
  })

  add(name: string, bytes: Uint8Array, compress = false) {
    // The places of the files in it are 32-bit numbers.
    if ((this.size += bytes.length + 1000) > BIG) throw 'Your books are more than 4 GB, too much for a backup made in the browser. The app can make one.'
    const file = compress ? new ZipDeflate(name) : new ZipPassThrough(name)
    this.zip.add(file)
    file.push(bytes, true)
    this.flush()
  }

  /** From here on the browser may keep them on the disk. */
  private flush() {
    this.parts.push(new Blob(this.chunks as BlobPart[]))
    this.chunks = []
  }

  finish(): Blob {
    this.zip.end()
    this.flush()
    return new Blob(this.parts, { type: 'application/zip' })
  }
}
