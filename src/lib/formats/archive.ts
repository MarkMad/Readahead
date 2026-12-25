import { ArchiveReader, libarchiveWasm } from 'libarchive-wasm'
import { readRarHead } from './rar.ts'

/**
 * The files in a RAR or 7z archive, by libarchive. It only reads forward, so a file before the last one read means
 * starting again. Runs in a worker (archive.worker.ts): unpacking takes a while.
 */

/** Why an archive cannot be read, for the page to say in the reader's language (comic.ts). */
export type Refusal = 'rar-solid' | 'archive-locked'

export interface ArchiveFile {
  /** Its place in the archive. */
  at: number
  name: string
  size: number
}

export class Archive {
  files: ArchiveFile[] = []
  #lib: Awaited<ReturnType<typeof libarchiveWasm>>
  #bytes: Uint8Array
  #reader: ArchiveReader | null = null
  /** How many files the reader has been past. */
  #at = 0
  /** Reading a file means unpacking all those before it, so they are kept too: turning back would do it all again. */
  #solid = false
  #kept = new Map<number, Blob>()

  private constructor(lib: Awaited<ReturnType<typeof libarchiveWasm>>, bytes: Uint8Array) {
    this.#lib = lib
    this.#bytes = bytes
  }

  /** `wasm`: where libarchive.wasm is. Throws a `Refusal` as the message of an error if it cannot be read. */
  static async open(bytes: Uint8Array, wasm?: string): Promise<Archive> {
    const rar = readRarHead(bytes)
    if (rar?.locked) throw new Error('archive-locked' satisfies Refusal)
    if (rar?.version === 4 && rar.solid) throw new Error('rar-solid' satisfies Refusal)
    const archive = new Archive(await libarchiveWasm(wasm ? { locateFile: () => wasm } : undefined), bytes)
    // 7z files are mostly in one piece.
    archive.#solid = rar ? rar.solid : true
    let locked = false
    archive.#restart()
    try {
      for (let at = 0; ; at++) {
        const entry = archive.#reader!.nextEntry()
        if (!entry) break
        if (entry.getFiletype() === 'File') {
          archive.files.push({ at, name: archive.#nameOf(entry.getPathname(), at, rar?.names[at]), size: entry.getSize() })
          locked ||= entry.isEncrypted()
        }
        entry.free()
      }
    } catch (e) {
      // Broken off in the middle: the pages before that can still be read.
      if (!archive.files.length) throw e
    }
    archive.#close()
    if (locked) throw new Error('archive-locked' satisfies Refusal)
    return archive
  }

  /** Letters that are not Latin come as stars, but for RAR 5. What is left still has to tell the files apart. */
  #nameOf(name: string, at: number, known?: string): string {
    if (name.includes('*') && known) return known
    return this.files.some((f) => f.name === name) ? name.replace(/(\.\w+)?$/, ` (${at})$1`) : name
  }

  #restart() {
    this.#close()
    this.#reader = new ArchiveReader(this.#lib, new Int8Array(this.#bytes.buffer, this.#bytes.byteOffset, this.#bytes.byteLength))
    this.#at = 0
  }
  #close() {
    this.#reader?.free()
    this.#reader = null
  }

  /** The file at this place in the archive. */
  read(at: number): Blob {
    const had = this.#kept.get(at)
    if (had) return had
    if (!this.#reader || this.#at > at) this.#restart()
    for (;;) {
      const entry = this.#reader!.nextEntry()
      if (!entry) throw new Error('The archive ends too early')
      const here = this.#at++
      const wanted = here === at
      const data = (wanted || (this.#solid && !this.#kept.has(here))) && entry.getFiletype() === 'File' ? entry.readData() : undefined
      entry.free()
      const blob = data && new Blob([data as BlobPart])
      if (blob && this.#solid) this.#kept.set(here, blob)
      if (wanted) return blob ?? new Blob()
    }
  }
}
