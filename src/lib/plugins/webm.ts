/** A number as WebM writes it, its first byte saying how many follow. `whole`: an id, which keeps those marks. */
function read(bytes: Uint8Array, at: number, whole: boolean) {
  const length = Math.clz32(bytes[at]!) - 23
  if (at + length > bytes.length || length > 8) throw new RangeError('Not a WebM')
  let value = whole ? bytes[at]! : bytes[at]! & (0xff >> length)
  for (let i = 1; i < length; i++) value = value * 256 + bytes[at + i]!
  return { value, next: at + length }
}

const HEAD = 0x1a45dfa3
const SEGMENT = 0x18538067
const INFO = 0x1549a966
const DURATION = 0x4489
const SCALE = 0x2ad7b1

/**
 * A browser writes a WebM while it records, so nothing in it says how long it is: other players show 0:00 and cannot
 * move about in it. This puts the length in. Anything else, or a file that has it, comes back as it is.
 */
export function withLength(bytes: Uint8Array<ArrayBuffer>, seconds: number): Uint8Array<ArrayBuffer> {
  try {
    let at = 0
    for (;;) {
      const id = read(bytes, at, true)
      const size = read(bytes, id.next, false)
      if (id.value === SEGMENT) {
        // One that says its own size would have to be told of the bytes added.
        const marks = 0xff >> (size.next - id.next)
        if (!bytes.subarray(id.next, size.next).every((b, i) => (i ? b : b | (0xff ^ marks)) === 0xff)) return bytes
        at = size.next
      } else if (id.value !== INFO) {
        if (at === 0 && id.value !== HEAD) return bytes
        at = size.next + size.value
      } else {
        const end = size.next + size.value
        /** Nanoseconds in one of its ticks. */
        let scale = 1_000_000
        for (let i = size.next; i < end; ) {
          const its = read(bytes, i, true)
          const long = read(bytes, its.next, false)
          i = long.next + long.value
          if (its.value === DURATION) return bytes
          if (its.value === SCALE) scale = bytes.subarray(long.next, i).reduce((sum, b) => sum * 256 + b, 0)
        }
        const length = new DataView(new ArrayBuffer(11))
        length.setUint16(0, DURATION)
        length.setUint8(2, 0x88) // eight bytes follow
        length.setFloat64(3, (seconds * 1e9) / scale)
        const grown = new DataView(new ArrayBuffer(8))
        grown.setUint32(0, 0x01000000) // seven bytes follow
        grown.setUint32(4, size.value + 11)
        const parts = [bytes.subarray(0, id.next), new Uint8Array(grown.buffer), bytes.subarray(size.next, end), new Uint8Array(length.buffer), bytes.subarray(end)]
        const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
        let to = 0
        for (const part of parts) {
          out.set(part, to)
          to += part.length
        }
        return out
      }
    }
  } catch {
    return bytes
  }
}
