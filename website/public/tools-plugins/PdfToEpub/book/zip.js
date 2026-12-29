// Writes a zip file, which is what an EPUB is.

const TABLE = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
export function sumOf(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

async function packed(bytes) {
  // Older systems have no way to: then the file is larger, and works all the same.
  if (typeof CompressionStream === 'undefined') return null
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return null
  }
}

/** `files` are [{ name, content (text or bytes), stored }]: what is `stored` is not packed, as pictures are already. */
export async function zipOf(files) {
  const encoder = new TextEncoder()
  const now = new Date()
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const parts = []
  const list = []
  let at = 0
  const add = (bytes) => {
    parts.push(bytes)
    at += bytes.length
  }
  for (const file of files) {
    const bytes = typeof file.content === 'string' ? encoder.encode(file.content) : file.content
    const small = file.stored ? null : await packed(bytes)
    const data = small && small.length < bytes.length ? small : bytes
    const name = encoder.encode(file.name)
    // What the head before a file and the line in the list at the end have in common.
    const about = new DataView(new ArrayBuffer(26))
    about.setUint16(0, 20, true)
    about.setUint16(2, 0x0800, true) // names are UTF-8
    about.setUint16(4, data === bytes ? 0 : 8, true)
    about.setUint16(6, time, true)
    about.setUint16(8, date, true)
    about.setUint32(10, sumOf(bytes), true)
    about.setUint32(14, data.length, true)
    about.setUint32(18, bytes.length, true)
    about.setUint16(22, name.length, true)
    const shared = new Uint8Array(about.buffer)
    list.push({ shared, name, at })
    add(new Uint8Array([0x50, 0x4b, 3, 4]))
    add(shared)
    add(name)
    add(data)
  }
  const start = at
  for (const { shared, name, at: from } of list) {
    const rest = new DataView(new ArrayBuffer(14))
    rest.setUint32(10, from, true)
    add(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]))
    add(shared)
    add(new Uint8Array(rest.buffer))
    add(name)
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, list.length, true)
  end.setUint16(10, list.length, true)
  end.setUint32(12, at - start, true)
  end.setUint32(16, start, true)
  add(new Uint8Array(end.buffer))
  const out = new Uint8Array(at)
  let to = 0
  for (const p of parts) {
    out.set(p, to)
    to += p.length
  }
  return out
}
