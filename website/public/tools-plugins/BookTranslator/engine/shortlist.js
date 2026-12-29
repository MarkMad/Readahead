// Pure-JavaScript reader for Marian's compiled binary lexical shortlist (`lex.*.s2t.bin`).
// Restricts decoder output projection from ~32,000 tokens to ~150-450 likely candidates per sentence.

const MAGIC = 0xf11a48d5013417f5n

/** Parse a binary shortlist (`Uint8Array`) into a fast candidate selector. */
export function loadShortlist(bytes) {
  if (!bytes || bytes.length < 48) throw new Error('Shortlist file is too short')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = view.getBigUint64(0, true)
  if (magic !== MAGIC) throw new Error('Not a Marian binary shortlist file')

  const firstNum = Number(view.getBigUint64(16, true))
  const bestNum = Number(view.getBigUint64(24, true))
  const wordToOffsetSize = Number(view.getBigUint64(32, true))
  const shortListsSize = Number(view.getBigUint64(40, true))

  const expected = 48 + wordToOffsetSize * 8 + shortListsSize * 4
  if (expected !== bytes.length) throw new Error(`Shortlist size mismatch: expected ${expected}, got ${bytes.length}`)

  const offsets = new Uint32Array(wordToOffsetSize)
  let at = 48
  for (let i = 0; i < wordToOffsetSize; i++) {
    offsets[i] = Number(view.getBigUint64(at, true))
    at += 8
  }
  const list = new Uint32Array(shortListsSize)
  for (let i = 0; i < shortListsSize; i++) {
    list[i] = view.getUint32(at, true)
    at += 4
  }

  const maxVocab = wordToOffsetSize - 1
  const seen = new Uint8Array(Math.max(maxVocab + 1, 65536))

  /** Return sorted unique target vocabulary IDs for a source token sequence. */
  function select(srcIds, vocabSize, shared = true) {
    const limit = Math.min(vocabSize, seen.length)
    seen.fill(0, 0, limit)
    let count = 0

    const mark = (id) => {
      if (id >= 0 && id < limit && !seen[id]) {
        seen[id] = 1
        count++
      }
    }

    const top = Math.min(firstNum, limit)
    for (let i = 0; i < top; i++) mark(i)

    for (let s = 0; s < srcIds.length; s++) {
      const id = srcIds[s]
      if (shared) mark(id)
      if (id >= 0 && id < maxVocab) {
        const from = offsets[id]
        const to = offsets[id + 1]
        for (let k = from; k < to; k++) mark(list[k])
      }
    }

    const out = new Uint32Array(count)
    for (let i = 0, p = 0; i < limit; i++) {
      if (seen[i]) out[p++] = i
    }
    return out
  }

  return { firstNum, bestNum, vocabSize: maxVocab, select }
}
