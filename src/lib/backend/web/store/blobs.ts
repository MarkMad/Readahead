// Where the files go: books and covers. In the browser's private file system (OPFS), which keeps them between visits,
// or, when that is not there, in memory for as long as the page is open.

export type Folder = 'books' | 'covers' | 'plugins'

export interface Blobs {
  /** Whether what is kept here is still there after the page is closed. */
  readonly persistent: boolean
  read(folder: Folder, name: string): Promise<Uint8Array | null>
  write(folder: Folder, name: string, bytes: Uint8Array): Promise<void>
  remove(folder: Folder, name: string): Promise<void>
  exists(folder: Folder, name: string): Promise<boolean>
  list(folder: Folder): Promise<{ name: string; size: number }[]>
}

export class MemoryBlobs implements Blobs {
  readonly persistent = false
  private files = new Map<string, Uint8Array>()
  private key = (folder: Folder, name: string) => `${folder}/${name}`

  async read(folder: Folder, name: string) {
    return this.files.get(this.key(folder, name))?.slice() ?? null
  }
  async write(folder: Folder, name: string, bytes: Uint8Array) {
    this.files.set(this.key(folder, name), bytes.slice())
  }
  async remove(folder: Folder, name: string) {
    this.files.delete(this.key(folder, name))
  }
  async exists(folder: Folder, name: string) {
    return this.files.has(this.key(folder, name))
  }
  async list(folder: Folder) {
    const prefix = `${folder}/`
    const out: { name: string; size: number }[] = []
    for (const [k, v] of this.files) if (k.startsWith(prefix)) out.push({ name: k.slice(prefix.length), size: v.length })
    return out
  }
}

// The sync access handle lets a worker read and write a file without copying it through a stream. Its types are not
// in the DOM typings yet.
interface SyncHandle {
  getSize(): number
  read(buffer: Uint8Array, options: { at: number }): number
  write(buffer: Uint8Array, options: { at: number }): number
  truncate(size: number): void
  flush(): void
  close(): void
}
type FileHandle = FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncHandle> }

const missing = (e: unknown) => e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')

export class OpfsBlobs implements Blobs {
  readonly persistent = true
  private dirs = new Map<Folder, FileSystemDirectoryHandle>()
  // One file operation at a time: a file can be opened for reading or writing by one caller only.
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(private base: FileSystemDirectoryHandle) {}

  static async open(): Promise<OpfsBlobs> {
    const root = await navigator.storage.getDirectory()
    return new OpfsBlobs(await root.getDirectoryHandle('readahead', { create: true }))
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job)
    this.queue = next.catch(() => {})
    return next
  }

  private async dir(folder: Folder) {
    let dir = this.dirs.get(folder)
    if (!dir) this.dirs.set(folder, (dir = await this.base.getDirectoryHandle(folder, { create: true })))
    return dir
  }

  read(folder: Folder, name: string) {
    return this.serial(async () => {
      let file: SyncHandle
      try {
        file = await ((await (await this.dir(folder)).getFileHandle(name)) as FileHandle).createSyncAccessHandle()
      } catch (e) {
        if (missing(e)) return null
        throw e
      }
      try {
        const bytes = new Uint8Array(file.getSize())
        file.read(bytes, { at: 0 })
        return bytes
      } finally {
        file.close()
      }
    })
  }

  write(folder: Folder, name: string, bytes: Uint8Array) {
    return this.serial(async () => {
      const file = await ((await (await this.dir(folder)).getFileHandle(name, { create: true })) as FileHandle).createSyncAccessHandle()
      try {
        file.truncate(0)
        file.write(bytes, { at: 0 })
        file.flush()
      } finally {
        file.close()
      }
    })
  }

  remove(folder: Folder, name: string) {
    return this.serial(async () => {
      try {
        await (await this.dir(folder)).removeEntry(name)
      } catch (e) {
        if (!missing(e)) throw e
      }
    })
  }

  exists(folder: Folder, name: string) {
    return this.serial(async () => {
      try {
        await (await this.dir(folder)).getFileHandle(name)
        return true
      } catch (e) {
        if (missing(e)) return false
        throw e
      }
    })
  }

  list(folder: Folder) {
    return this.serial(async () => {
      const d = (await this.dir(folder)) as FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> }
      const out: { name: string; size: number }[] = []
      for await (const [name, handle] of d.entries()) {
        if (handle.kind !== 'file') continue
        try {
          const file = await (handle as FileSystemFileHandle).getFile()
          out.push({ name, size: file.size })
        } catch {
          // A file removed while listing.
        }
      }
      return out
    })
  }
}
