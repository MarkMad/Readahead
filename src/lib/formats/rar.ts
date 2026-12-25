/**
 * What a RAR file says about itself before it is unpacked: whether it can be, and the names of what is in it.
 *
 * The unpacker (libarchive) reads names in RAR 4 files only as far as they are Latin, and puts a star for every other
 * letter, so those names are read here.
 */

export interface RarHead {
  version: 4 | 5
  /** Packed as one piece: a file can only be read by reading all those before it. */
  solid: boolean
  /** Its list of files is behind a password. */
  locked: boolean
  /** RAR 4 only: the names, in the file's order, folders too. */
  names: string[]
}

const MARK = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]
export const isRar = (bytes: Uint8Array) => MARK.every((b, i) => bytes[i] === b)

export function readRarHead(bytes: Uint8Array): RarHead | null {
  if (!isRar(bytes)) return null
  return bytes[6] === 0 ? readRar4(bytes) : readRar5(bytes)
}

function readRar5(bytes: Uint8Array): RarHead {
  const head: RarHead = { version: 5, solid: false, locked: false, names: [] }
  // After the mark and a checksum: the header's size, its type, its flags, the size of what is extra, the archive's flags.
  let at = 12
  const number = () => {
    let value = 0
    for (let scale = 1; at < bytes.length; scale *= 128) {
      const b = bytes[at++]!
      value += (b & 127) * scale
      if (b < 128) break
    }
    return value
  }
  number()
  const type = number()
  if (type === 4) return { ...head, locked: true }
  if (number() & 1) number()
  if (type === 1) head.solid = !!(number() & 4)
  return head
}

function readRar4(bytes: Uint8Array): RarHead {
  const head: RarHead = { version: 4, solid: false, locked: false, names: [] }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 7; at + 7 <= bytes.length; ) {
    const type = bytes[at + 2]
    const flags = view.getUint16(at + 3, true)
    const size = view.getUint16(at + 5, true)
    if (size < 7) break
    let packed = 0
    if (type === 0x73) {
      head.solid = !!(flags & 8)
      head.locked = !!(flags & 0x80)
      if (head.locked) break
    } else if (type === 0x74 || flags & 0x8000) {
      if (at + 11 > bytes.length) break
      packed = view.getUint32(at + 7, true)
    }
    if (type === 0x74 && size >= 32 && at + size <= bytes.length) {
      // A file over 4 GB has the rest of its size after the usual fields.
      if (flags & 0x100) packed += view.getUint32(at + 32, true) * 2 ** 32
      const from = at + (flags & 0x100 ? 40 : 32)
      head.names.push(nameOf(bytes.subarray(from, Math.min(at + size, from + view.getUint16(at + 26, true))), !!(flags & 0x200)))
    }
    at += size + packed
  }
  return head
}

/** A name is kept as one byte to a letter and, after a zero, as what turns that into Unicode. */
function nameOf(bytes: Uint8Array, unicode: boolean): string {
  const zero = unicode ? bytes.indexOf(0) : -1
  if (zero < 0) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replaceAll('\\', '/')
    } catch {
      return new TextDecoder('ibm866').decode(bytes).replaceAll('\\', '/')
    }
  }
  const plain = bytes.subarray(0, zero)
  const code = bytes.subarray(zero + 1)
  const out: number[] = []
  const high = (code[0] ?? 0) << 8
  let at = 1
  let flags = 0
  for (let bits = 0; at < code.length; bits -= 2, flags <<= 2) {
    if (!bits) {
      flags = code[at++]!
      bits = 8
    }
    if (at >= code.length) break
    const kind = (flags >> 6) & 3
    if (kind === 0) out.push(code[at++]!)
    else if (kind === 1) out.push(code[at++]! | high)
    else if (kind === 2) {
      out.push(code[at]! | ((code[at + 1] ?? 0) << 8))
      at += 2
    } else {
      const length = code[at++]!
      const add = length & 0x80 ? code[at++] ?? 0 : null
      for (let n = (length & 0x7f) + 2; n > 0 && out.length < plain.length; n--) {
        const letter = plain[out.length]!
        out.push(add === null ? letter : ((letter + add) & 0xff) | high)
      }
    }
  }
  return String.fromCharCode(...out).replaceAll('\\', '/')
}
