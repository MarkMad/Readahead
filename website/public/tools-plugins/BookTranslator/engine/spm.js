// Pure-JavaScript SentencePiece (.spm) Unigram tokenizer and detokenizer.
// Parses the ModelProto wire format directly with no external dependencies or WebAssembly.

const SPACE = '\u2581' // SentencePiece word-boundary marker (▁)
const decoder = new TextDecoder()

/** Minimal protobuf wire reader for SentencePiece ModelProto. */
function readFields(bytes) {
  const fields = []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0
  const varint = () => {
    let value = 0n
    let shift = 0n
    while (at < bytes.length) {
      const b = bytes[at++]
      value |= BigInt(b & 0x7f) << shift
      if (!(b & 0x80)) return value
      shift += 7n
    }
    throw new Error('Truncated protobuf varint in SentencePiece model')
  }
  while (at < bytes.length) {
    const tag = Number(varint())
    const num = tag >>> 3
    const wire = tag & 7
    if (wire === 0) {
      fields.push([num, wire, varint()])
    } else if (wire === 2) {
      const len = Number(varint())
      fields.push([num, wire, bytes.subarray(at, at + len)])
      at += len
    } else if (wire === 5) {
      fields.push([num, wire, view.getFloat32(at, true)])
      at += 4
    } else if (wire === 1) {
      fields.push([num, wire, view.getBigUint64(at, true)])
      at += 8
    } else {
      throw new Error(`Unsupported protobuf wire type ${wire} in SentencePiece model`)
    }
  }
  return fields
}

const PIECE_NORMAL = 1
const PIECE_UNKNOWN = 2
const PIECE_CONTROL = 3
const PIECE_USER = 4
const PIECE_BYTE = 6

/** Parse a SentencePiece `.spm` file (`Uint8Array`) into an encoder/decoder. */
export function loadSentencePiece(bytes) {
  const pieces = []
  const scores = []
  const types = []
  let modelType = 1 // 1 = UNIGRAM, 2 = BPE
  let unkId = 0
  let bosId = 1
  let eosId = 2
  let byteFallback = false
  let addDummyPrefix = true
  let removeExtraWhitespaces = true

  for (const [num, wire, val] of readFields(bytes)) {
    if (num === 1 && wire === 2) {
      let piece = ''
      let score = 0
      let type = PIECE_NORMAL
      for (const [f, w, v] of readFields(val)) {
        if (f === 1 && w === 2) piece = decoder.decode(v)
        else if (f === 2 && w === 5) score = v
        else if (f === 3 && w === 0) type = Number(v)
      }
      pieces.push(piece)
      scores.push(score)
      types.push(type)
    } else if (num === 2 && wire === 2) {
      for (const [f, w, v] of readFields(val)) {
        if (f === 3 && w === 0) modelType = Number(v)
        else if (f === 35 && w === 0) byteFallback = Number(v) !== 0
        else if (f === 40 && w === 0) unkId = Number(v)
        else if (f === 41 && w === 0) bosId = Number(v)
        else if (f === 42 && w === 0) eosId = Number(v)
      }
    } else if (num === 3 && wire === 2) {
      for (const [f, w, v] of readFields(val)) {
        if (f === 3 && w === 0) addDummyPrefix = Number(v) !== 0
        else if (f === 4 && w === 0) removeExtraWhitespaces = Number(v) !== 0
      }
    }
  }

  // Build lookup structures for fast Unigram Viterbi segmentation.
  // A compact prefix trie keeps encoding linear in text length without allocating substrings per probe.
  const trie = new Map()
  const bytePieces = new Int32Array(256).fill(-1)
  let minScore = 0
  let maxLen = 1

  for (let id = 0; id < pieces.length; id++) {
    const type = types[id]
    const piece = pieces[id]
    if (type === PIECE_BYTE && piece.length === 6 && piece.startsWith('<0x') && piece.endsWith('>')) {
      const code = Number.parseInt(piece.slice(3, 5), 16)
      if (!Number.isNaN(code)) bytePieces[code] = id
      continue
    }
    if (type !== PIECE_NORMAL) continue
    const score = scores[id]
    if (score < minScore) minScore = score
    if (piece.length > maxLen) maxLen = piece.length
    let node = trie
    for (let i = 0; i < piece.length; i++) {
      const ch = piece.charCodeAt(i)
      let next = node.get(ch)
      if (!next) {
        next = new Map()
        node.set(ch, next)
      }
      node = next
    }
    // Keep the higher-scoring entry if a duplicate piece ever appears.
    if (node.id === undefined || score > node.score) {
      node.id = id
      node.score = score
    }
  }

  const unkScore = minScore - 10
  const utf8Encoder = new TextEncoder()

  /** Normalize text in the manner of SentencePiece's nmt_nfkc normalizer. */
  function normalize(text) {
    let s = String(text ?? '')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufeff\u200b-\u200f\u2028\u2029]/g, ' ')
      .normalize('NFKC')
    if (removeExtraWhitespaces) {
      s = s.replace(/\s+/g, ' ').trim()
    } else {
      s = s.replace(/[\r\n\t]/g, ' ')
    }
    if (!s) return ''
    const marked = s.replace(/ /g, SPACE)
    return addDummyPrefix ? SPACE + marked : marked
  }

  /** Encode a UTF-16 string using Unigram Viterbi dynamic programming. */
  function encodeUnigram(text, addEos = true) {
    const norm = normalize(text)
    if (!norm) return addEos ? [eosId] : []

    const n = norm.length
    const bestScore = new Float64Array(n + 1).fill(-Infinity)
    const bestPrev = new Int32Array(n + 1).fill(-1)
    const bestId = new Int32Array(n + 1).fill(unkId)
    bestScore[0] = 0

    for (let i = 0; i < n; i++) {
      const base = bestScore[i]
      if (base === -Infinity) continue

      let node = trie
      let matchedSingle = false
      const limit = Math.min(n, i + maxLen)
      for (let j = i; j < limit; j++) {
        node = node.get(norm.charCodeAt(j))
        if (!node) break
        if (node.id !== undefined) {
          const nextPos = j + 1
          const cand = base + node.score
          if (cand > bestScore[nextPos]) {
            bestScore[nextPos] = cand
            bestPrev[nextPos] = i
            bestId[nextPos] = node.id
          }
          if (nextPos === i + 1) matchedSingle = true
        }
      }

      // Advance by one full Unicode code point if no single-character piece covered position i.
      if (!matchedSingle) {
        const cp = norm.codePointAt(i)
        const step = cp > 0xffff ? 2 : 1
        const nextPos = i + step
        const cand = base + unkScore
        if (cand > bestScore[nextPos]) {
          bestScore[nextPos] = cand
          bestPrev[nextPos] = i
          bestId[nextPos] = -1 // unresolved character -> unk or byte fallback
        }
      }
    }

    // Backtrack optimal path.
    const raw = []
    for (let pos = n; pos > 0; ) {
      const prev = bestPrev[pos]
      const id = bestId[pos]
      if (prev < 0) break
      raw.push({ id, from: prev, to: pos })
      pos = prev
    }
    raw.reverse()

    const ids = []
    let lastWasUnk = false
    for (const seg of raw) {
      if (seg.id >= 0) {
        ids.push(seg.id)
        lastWasUnk = false
      } else if (byteFallback) {
        const encoded = utf8Encoder.encode(norm.slice(seg.from, seg.to))
        for (const b of encoded) {
          const bid = bytePieces[b]
          if (bid >= 0) {
            ids.push(bid)
            lastWasUnk = false
          } else if (!lastWasUnk) {
            ids.push(unkId)
            lastWasUnk = true
          }
        }
      } else if (!lastWasUnk) {
        ids.push(unkId)
        lastWasUnk = true
      }
    }
    if (addEos) ids.push(eosId)
    return ids
  }

  /** Decode token IDs back into readable UTF-8 text. */
  function decode(ids) {
    let out = ''
    const pendingBytes = []
    const flushBytes = () => {
      if (!pendingBytes.length) return
      out += decoder.decode(Uint8Array.from(pendingBytes))
      pendingBytes.length = 0
    }
    for (const id of ids) {
      if (id < 0 || id >= pieces.length) continue
      const type = types[id]
      if (type === PIECE_CONTROL || type === PIECE_UNKNOWN) continue
      if (type === PIECE_BYTE) {
        const code = Number.parseInt(pieces[id].slice(3, 5), 16)
        if (!Number.isNaN(code)) pendingBytes.push(code)
        continue
      }
      flushBytes()
      out += pieces[id]
    }
    flushBytes()
    out = out.replaceAll(SPACE, ' ')
    if (addDummyPrefix && out.startsWith(' ')) out = out.slice(1)
    return out
  }

  return {
    size: pieces.length,
    modelType,
    unkId,
    bosId,
    eosId,
    pieces,
    encode: encodeUnigram,
    decode,
  }
}
