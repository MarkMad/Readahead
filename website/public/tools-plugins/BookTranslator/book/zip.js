// Pure-JavaScript ZIP reader and writer for EPUB and FBZ files.
// Uses native CompressionStream/DecompressionStream when available, with a built-in RFC-1951 inflate fallback.

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

export function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// ---- RFC 1951 pure-JS deflate-raw decompressor fallback (for WebViews without DecompressionStream)

function buildHuffman(lengths) {
  const counts = new Uint16Array(16)
  for (const l of lengths) counts[l]++
  counts[0] = 0
  const starts = new Uint16Array(17)
  for (let i = 1; i < 16; i++) starts[i + 1] = starts[i] + counts[i]
  const symbols = new Uint16Array(lengths.length)
  for (let s = 0; s < lengths.length; s++) if (lengths[s]) symbols[starts[lengths[s]]++] = s
  return { counts, symbols }
}

const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
const buildSeries = (base, bits) => bits.map((b) => {
  const entry = [base, b]
  base += 1 << b
  return entry
})
const LEN_TABLE = [...buildSeries(3, [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5]), [258, 0]]
const DIST_TABLE = buildSeries(1, [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13])

function inflateRawSync(data, expectedSize) {
  let out = new Uint8Array(Math.max(expectedSize || 0, data.length * 2, 1024))
  let at = 0
  let bit = 0
  let to = 0

  const ensure = (need) => {
    if (to + need <= out.length) return
    let nextLen = out.length * 2
    while (nextLen < to + need) nextLen *= 2
    const grown = new Uint8Array(nextLen)
    grown.set(out.subarray(0, to))
    out = grown
  }
  const bits = (n) => {
    let value = 0
    for (let i = 0; i < n; i++) {
      value |= ((data[at] >> bit) & 1) << i
      if (++bit === 8) {
        bit = 0
        at++
      }
    }
    return value
  }
  const decodeSym = ({ counts, symbols }) => {
    let code = 0
    let first = 0
    let index = 0
    for (let l = 1; l < 16; l++) {
      code |= (data[at] >> bit) & 1
      if (++bit === 8) {
        bit = 0
        at++
      }
      const count = counts[l]
      if (code - count < first) return symbols[index + code - first]
      index += count
      first = (first + count) << 1
      code <<= 1
    }
    throw new Error('Corrupted deflate stream')
  }

  for (let last = false; !last; ) {
    last = Boolean(bits(1))
    const kind = bits(2)
    if (kind === 0) {
      if (bit) {
        bit = 0
        at++
      }
      const length = data[at] | (data[at + 1] << 8)
      ensure(length)
      out.set(data.subarray(at + 4, at + 4 + length), to)
      at += 4 + length
      to += length
      continue
    }
    let litCodes
    let distCodes
    if (kind === 1) {
      litCodes = buildHuffman(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)))
      distCodes = buildHuffman(new Array(30).fill(5))
    } else if (kind === 2) {
      const hlit = bits(5) + 257
      const hdist = bits(5) + 1
      const hclen = bits(4) + 4
      const clLens = new Array(19).fill(0)
      for (let i = 0; i < hclen; i++) clLens[CODE_ORDER[i]] = bits(3)
      const clCodes = buildHuffman(clLens)
      const all = []
      while (all.length < hlit + hdist) {
        const s = decodeSym(clCodes)
        if (s < 16) {
          all.push(s)
        } else {
          const value = s === 16 ? all[all.length - 1] : 0
          const times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7)
          for (let i = 0; i < times; i++) all.push(value)
        }
      }
      litCodes = buildHuffman(all.slice(0, hlit))
      distCodes = buildHuffman(all.slice(hlit))
    } else {
      throw new Error('Invalid deflate block type')
    }
    for (let s = decodeSym(litCodes); s !== 256; s = decodeSym(litCodes)) {
      if (s < 256) {
        ensure(1)
        out[to++] = s
      } else {
        const [baseLen, extraLen] = LEN_TABLE[s - 257]
        const length = baseLen + bits(extraLen)
        const [baseDist, extraDist] = DIST_TABLE[decodeSym(distCodes)]
        const dist = baseDist + bits(extraDist)
        ensure(length)
        for (let i = 0; i < length; i++, to++) out[to] = out[to - dist]
      }
    }
  }
  return out.subarray(0, to)
}

async function inflateRaw(bytes, expectedSize) {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
      return new Uint8Array(await new Response(stream).arrayBuffer())
    } catch {
      // Fall through to pure-JS inflate.
    }
  }
  return inflateRawSync(bytes, expectedSize)
}

async function deflateRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return null
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return null
  }
}

/**
 * Unzip a `.epub` / `.fbz` / `.zip` archive into a Map of `path -> Uint8Array`.
 * Reads the Central Directory so entries using streaming data descriptors decode reliably.
 */
export async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // Locate End of Central Directory record (0x06054b50) scanning backwards from the end.
  let eocd = -1
  const minPos = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not a valid ZIP/EPUB archive')

  const totalEntries = view.getUint16(eocd + 10, true)
  const cdOffset = view.getUint32(eocd + 16, true)
  const files = new Map()
  let at = cdOffset

  for (let i = 0; i < totalEntries; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) break
    const method = view.getUint16(at + 10, true)
    const compSize = view.getUint32(at + 20, true)
    const uncompSize = view.getUint32(at + 24, true)
    const nameLen = view.getUint16(at + 28, true)
    const extraLen = view.getUint16(at + 30, true)
    const commentLen = view.getUint16(at + 32, true)
    const localOffset = view.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLen)).replaceAll('\\', '/')
    at += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/')) continue
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid local header for ${name}`)
    }
    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const raw = bytes.subarray(dataStart, dataStart + compSize)

    if (method === 0) {
      files.set(name, raw.slice())
    } else if (method === 8) {
      files.set(name, await inflateRaw(raw, uncompSize))
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`)
    }
  }
  return files
}

/**
 * Create a ZIP archive from `[{ name, content (string | Uint8Array), stored? }]`.
 * Entries with `stored: true` are written uncompressed (required for EPUB `mimetype`).
 */
export async function zip(entries) {
  const now = new Date()
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const parts = []
  const directory = []
  let at = 0
  const push = (chunk) => {
    parts.push(chunk)
    at += chunk.length
  }

  for (const entry of entries) {
    const bytes = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content
    const packed = entry.stored ? null : await deflateRaw(bytes)
    const data = packed && packed.length < bytes.length ? packed : bytes
    const name = encoder.encode(entry.name)

    const common = new DataView(new ArrayBuffer(26))
    common.setUint16(0, 20, true)
    common.setUint16(2, 0x0800, true) // UTF-8 filename
    common.setUint16(4, data === bytes ? 0 : 8, true)
    common.setUint16(6, time, true)
    common.setUint16(8, date, true)
    common.setUint32(10, crc32(bytes), true)
    common.setUint32(14, data.length, true)
    common.setUint32(18, bytes.length, true)
    common.setUint16(22, name.length, true)
    const shared = new Uint8Array(common.buffer)

    directory.push({ shared, name, offset: at })
    push(new Uint8Array([0x50, 0x4b, 3, 4]))
    push(shared)
    push(name)
    push(data)
  }

  const cdStart = at
  for (const { shared, name, offset } of directory) {
    const tail = new DataView(new ArrayBuffer(14))
    tail.setUint32(10, offset, true)
    push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]))
    push(shared)
    push(new Uint8Array(tail.buffer))
    push(name)
  }

  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, directory.length, true)
  end.setUint16(10, directory.length, true)
  end.setUint32(12, at - cdStart, true)
  end.setUint32(16, cdStart, true)
  push(new Uint8Array(end.buffer))

  const out = new Uint8Array(at)
  let pos = 0
  for (const part of parts) {
    out.set(part, pos)
    pos += part.length
  }
  return out
}
