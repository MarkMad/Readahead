// Pure-JavaScript Marian NMT / Firefox Translations INT8 inference engine.
// Reads `model.*.intgemm.alphas.bin` directly and runs Transformer encoder + SSRU/self-attention decoder
// without WebAssembly, using packed 2-per-Float64 integer matrix multiplication (exact up to 2^53).

const TYPE_INT8 = 0x101
const TYPE_FLOAT32 = 0x404
const TYPE_INTGEMM8 = 0x4101
const LN_EPS = 1e-9

// Two int8 rows packed into one IEEE-754 Float64: `w0 + w1 * APART`.
// Worst-case inner sum for inDim=2048 is 127 * 127 * 2048 = 33,032,192 < APART / 2 (33,554,432),
// and total product magnitude < 33M * 2^26 < 2^51 < 2^53 (zero precision loss).
const APART = 2 ** 26
const INV_APART = 1 / APART

const textDecoder = new TextDecoder()

/** Parse the simple flat YAML stored inside `special:model.yml`. */
function parseYaml(text) {
  const cfg = {}
  let currentKey = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '')
    if (!line.trim()) continue
    const listMatch = /^\s*-\s+(.*)$/.exec(line)
    if (listMatch && currentKey) {
      if (!Array.isArray(cfg[currentKey])) cfg[currentKey] = []
      cfg[currentKey].push(parseScalar(listMatch[1].trim()))
      continue
    }
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line.trim())
    if (!kv) continue
    const [, key, val] = kv
    currentKey = key
    if (val === '' || val === '[]') cfg[key] = val === '[]' ? [] : null
    else cfg[key] = parseScalar(val)
  }
  return cfg
}

function parseScalar(v) {
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) return v.slice(1, -1)
  if (v === 'true') return true
  if (v === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v)
  return v
}

/** Parse a Marian binary `.bin` model into a map of named tensors + YAML config. */
function readMarianBinary(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0
  const u64 = () => {
    const v = Number(view.getBigUint64(at, true))
    at += 8
    return v
  }
  const version = u64()
  if (version !== 1) throw new Error(`Unsupported Marian binary version: ${version}`)
  const count = u64()
  const headers = new Array(count)
  for (let i = 0; i < count; i++) {
    headers[i] = { nameLen: u64(), type: u64(), shapeLen: u64(), dataLen: u64() }
  }
  for (let i = 0; i < count; i++) {
    const h = headers[i]
    h.name = textDecoder.decode(bytes.subarray(at, at + h.nameLen)).replace(/\0+$/, '')
    at += h.nameLen
  }
  for (let i = 0; i < count; i++) {
    const h = headers[i]
    h.shape = new Array(h.shapeLen)
    for (let j = 0; j < h.shapeLen; j++) {
      h.shape[j] = view.getInt32(at, true)
      at += 4
    }
  }
  const pad = u64()
  at += pad

  const tensors = new Map()
  let config = {}
  for (let i = 0; i < count; i++) {
    const h = headers[i]
    const off = at
    at += h.dataLen
    if (h.name === 'special:model.yml') {
      config = parseYaml(textDecoder.decode(bytes.subarray(off, off + h.dataLen)).replace(/\0+$/, ''))
      continue
    }
    const elems = h.shape.reduce((a, b) => a * b, 1)
    if (h.type === TYPE_INTGEMM8) {
      const data = new Int8Array(bytes.buffer, bytes.byteOffset + off, elems)
      const quantMult = view.getFloat32(off + elems, true)
      tensors.set(h.name, { type: h.type, shape: h.shape, data, quantMult })
    } else if (h.type === TYPE_FLOAT32) {
      // Copy into an aligned Float32Array (byteOffset may not always be 4-aligned on subarrays, though Marian aligns to 256).
      const data = new Float32Array(elems)
      for (let k = 0; k < elems; k++) data[k] = view.getFloat32(off + k * 4, true)
      tensors.set(h.name, { type: h.type, shape: h.shape, data })
    } else if (h.type === TYPE_INT8) {
      const data = new Int8Array(bytes.buffer, bytes.byteOffset + off, elems)
      tensors.set(h.name, { type: h.type, shape: h.shape, data })
    }
  }
  return { config, tensors }
}

/**
 * Pack a Marian intgemm8 weight matrix (stored transposed as [outDim, inDim]) into 8-row groups of
 * 4 paired Float64 numbers so each inner loop multiply-add performs 8 int8 products in 4 FMAs.
 */
function packLinear(weight, bias) {
  const [inDim, outDim] = weight.shape
  const groups = Math.ceil(outDim / 8)
  const packed = new Float64Array(groups * inDim * 4)
  const w = weight.data
  for (let o = 0; o < outDim; o++) {
    const group = o >> 3
    const pair = (o & 7) >> 1
    const mult = o & 1 ? APART : 1
    const srcRow = o * inDim
    const dstBase = group * inDim * 4 + pair
    for (let k = 0; k < inDim; k++) {
      packed[dstBase + k * 4] += w[srcRow + k] * mult
    }
  }
  const b = bias ? bias.data : null
  return { inDim, outDim, groups, packed, bias: b, invQuantB: 1 / weight.quantMult }
}

/**
 * Dynamically quantize an input vector `x[xOff .. xOff+inDim]` to int8 `qBuf`, then compute
 * `out[outOff .. outOff+outDim] = x @ W + bias` using packed 2-per-Float64 integer dot products.
 */
function linearVec(layer, x, xOff, out, outOff, qBuf) {
  const { inDim, outDim, groups, packed, bias, invQuantB } = layer
  let maxAbs = 0
  for (let k = 0; k < inDim; k++) {
    const v = x[xOff + k]
    const a = v < 0 ? -v : v
    if (a > maxAbs) maxAbs = a
  }
  if (maxAbs < 1e-12) {
    if (bias) {
      for (let o = 0; o < outDim; o++) out[outOff + o] = bias[o]
    } else {
      out.fill(0, outOff, outOff + outDim)
    }
    return
  }
  const qA = 127 / maxAbs
  for (let k = 0; k < inDim; k++) {
    const v = x[xOff + k] * qA
    qBuf[k] = v >= 0 ? (v + 0.5) | 0 : (v - 0.5) | 0
  }
  const scale = invQuantB / qA

  let p = 0
  for (let g = 0; g < groups; g++) {
    let a = 0
    let b = 0
    let c = 0
    let d = 0
    for (let k = 0; k < inDim; k++) {
      const q = qBuf[k]
      a += packed[p] * q
      b += packed[p + 1] * q
      c += packed[p + 2] * q
      d += packed[p + 3] * q
      p += 4
    }
    const o = g * 8
    const a1 = Math.floor(a * INV_APART + 0.5)
    const b1 = Math.floor(b * INV_APART + 0.5)
    const c1 = Math.floor(c * INV_APART + 0.5)
    const d1 = Math.floor(d * INV_APART + 0.5)
    const r0 = (a - a1 * APART) * scale
    const r1 = a1 * scale
    const r2 = (b - b1 * APART) * scale
    const r3 = b1 * scale
    const r4 = (c - c1 * APART) * scale
    const r5 = c1 * scale
    const r6 = (d - d1 * APART) * scale
    const r7 = d1 * scale
    if (bias) {
      out[outOff + o] = r0 + bias[o]
      if (o + 1 < outDim) out[outOff + o + 1] = r1 + bias[o + 1]
      if (o + 2 < outDim) out[outOff + o + 2] = r2 + bias[o + 2]
      if (o + 3 < outDim) out[outOff + o + 3] = r3 + bias[o + 3]
      if (o + 4 < outDim) out[outOff + o + 4] = r4 + bias[o + 4]
      if (o + 5 < outDim) out[outOff + o + 5] = r5 + bias[o + 5]
      if (o + 6 < outDim) out[outOff + o + 6] = r6 + bias[o + 6]
      if (o + 7 < outDim) out[outOff + o + 7] = r7 + bias[o + 7]
    } else {
      out[outOff + o] = r0
      if (o + 1 < outDim) out[outOff + o + 1] = r1
      if (o + 2 < outDim) out[outOff + o + 2] = r2
      if (o + 3 < outDim) out[outOff + o + 3] = r3
      if (o + 4 < outDim) out[outOff + o + 4] = r4
      if (o + 5 < outDim) out[outOff + o + 5] = r5
      if (o + 6 < outDim) out[outOff + o + 6] = r6
      if (o + 7 < outDim) out[outOff + o + 7] = r7
    }
  }
}

/** Run `linearVec` over `rows` contiguous vectors of size `inDim`. */
function linearSeq(layer, x, rows, out, qBuf) {
  const { inDim, outDim } = layer
  for (let r = 0; r < rows; r++) {
    linearVec(layer, x, r * inDim, out, r * outDim, qBuf)
  }
}

/** In-place or out-of-place Marian LayerNorm (`eps = 1e-9`). */
function layerNormVec(x, xOff, scale, bias, dim, out, outOff) {
  let sum = 0
  for (let i = 0; i < dim; i++) sum += x[xOff + i]
  const mean = sum / dim
  let sq = 0
  for (let i = 0; i < dim; i++) {
    const d = x[xOff + i] - mean
    sq += d * d
  }
  const invStd = 1 / Math.sqrt(sq / dim + LN_EPS)
  if (bias) {
    for (let i = 0; i < dim; i++) out[outOff + i] = scale[i] * ((x[xOff + i] - mean) * invStd) + bias[i]
  } else {
    for (let i = 0; i < dim; i++) out[outOff + i] = scale[i] * ((x[xOff + i] - mean) * invStd)
  }
}

function applyActivation(buf, len, kind) {
  if (kind === 'relu') {
    for (let i = 0; i < len; i++) if (buf[i] < 0) buf[i] = 0
  } else if (kind === 'swish') {
    for (let i = 0; i < len; i++) {
      const x = buf[i]
      buf[i] = x / (1 + Math.exp(-x))
    }
  } else if (kind === 'gelu') {
    const C = Math.sqrt(2 / Math.PI)
    for (let i = 0; i < len; i++) {
      const x = buf[i]
      buf[i] = 0.5 * x * (1 + Math.tanh(C * (x + 0.044715 * x * x * x)))
    }
  }
}

/** Exact Marian sinusoidal positional embedding (first half sin, second half cos). */
function buildPositionalTable(maxPos, dim) {
  const half = dim / 2
  const freqs = new Float64Array(half)
  for (let i = 0; i < half; i++) freqs[i] = Math.pow(1e-4, i / (half - 1))
  const table = new Float32Array(maxPos * dim)
  for (let pos = 0; pos < maxPos; pos++) {
    const base = pos * dim
    for (let i = 0; i < half; i++) {
      const angle = pos * freqs[i]
      table[base + i] = Math.sin(angle)
      table[base + half + i] = Math.cos(angle)
    }
  }
  return table
}

/**
 * Load a Marian INT8 model (`model.*.intgemm.alphas.bin`) together with its SentencePiece vocab
 * and optional binary shortlist, returning `{ translate, config }`.
 */
export function loadMarianModel(modelBytes, spm, shortlist = null) {
  const { config, tensors } = readMarianBinary(modelBytes)
  const dim = config['dim-emb'] || 256
  const ffnDim = config['transformer-dim-ffn'] || 1536
  const heads = config['transformer-heads'] || 8
  const headDim = dim / heads
  const attnScale = 1 / Math.sqrt(headDim)
  const encDepth = config['enc-depth'] || 6
  const decDepth = config['dec-depth'] || 2
  const ffnAct = config['transformer-ffn-activation'] || 'relu'
  const decAutoreg = config['transformer-decoder-autoreg'] || 'rnn'
  const preOps = String(config['transformer-preprocess'] ?? '')
  const postOps = String(config['transformer-postprocess'] ?? 'dan')
  const embOps = String(config['transformer-postprocess-emb'] ?? 'd')
  const topOps = String(config['transformer-postprocess-top'] ?? '')
  const tiedAll = config['tied-embeddings-all'] !== false
  const hasPreLn = preOps.includes('n')
  const hasPostLn = postOps.includes('n')
  const hasSkip = postOps.includes('a')
  const hasEmbLn = embOps.includes('n')
  const hasTopLn = topOps.includes('n')
  const embScale = Math.sqrt(dim)

  const req = (name) => {
    const t = tensors.get(name)
    if (!t) throw new Error(`Missing tensor in Marian model: ${name}`)
    return t
  }
  const opt = (name) => tensors.get(name) ?? null
  const lnOf = (prefix) => {
    const scale = opt(`${prefix}_ln_scale`)?.data ?? null
    const bias = opt(`${prefix}_ln_bias`)?.data ?? null
    return scale ? { scale, bias } : null
  }
  const linearOf = (wName, bName) => packLinear(req(wName), bName ? opt(bName) : null)

  // Shared or separate embeddings (kept as Int8Array to save memory).
  const wembTensor = req(tiedAll ? 'Wemb' : 'encoder_Wemb')
  const decWembTensor = opt(tiedAll ? 'Wemb' : 'decoder_Wemb') ?? wembTensor
  const outWembTensor = opt(tiedAll ? 'Wemb' : 'decoder_ff_logit_out_W') ?? decWembTensor
  const outBias = opt('decoder_ff_logit_out_b')?.data ?? null
  const vocabSize = outWembTensor.shape[0]
  const wembInvQ = 1 / wembTensor.quantMult
  const decWembInvQ = 1 / decWembTensor.quantMult
  const outWembInvQ = 1 / outWembTensor.quantMult
  const outWembIsTransposed = outWembTensor !== wembTensor && outWembTensor.shape[0] === dim

  // Encoder layers
  const encEmbLn = hasEmbLn ? lnOf('encoder_emb_pre') : null
  const encTopLn = hasTopLn ? lnOf('encoder_top') : null
  const encLayers = []
  for (let i = 1; i <= encDepth; i++) {
    const s = `encoder_l${i}_self`
    const f = `encoder_l${i}_ffn`
    encLayers.push({
      wq: linearOf(`${s}_Wq`, `${s}_bq`),
      wk: linearOf(`${s}_Wk`, `${s}_bk`),
      wv: linearOf(`${s}_Wv`, `${s}_bv`),
      wo: linearOf(`${s}_Wo`, `${s}_bo`),
      attnPreLn: hasPreLn ? lnOf(`${s}_Wo_pre`) : null,
      attnPostLn: hasPostLn ? lnOf(`${s}_Wo`) : null,
      w1: linearOf(`${f}_W1`, `${f}_b1`),
      w2: linearOf(`${f}_W2`, `${f}_b2`),
      ffnPreLn: hasPreLn ? lnOf(`${f}_ffn_pre`) : null,
      ffnPostLn: hasPostLn ? lnOf(`${f}_ffn`) : null,
    })
  }

  // Decoder layers
  const decEmbLn = hasEmbLn ? lnOf('decoder_emb_pre') : null
  const decTopLn = hasTopLn ? lnOf('decoder_top') : null
  const decLayers = []
  for (let i = 1; i <= decDepth; i++) {
    const c = `decoder_l${i}_context`
    const f = `decoder_l${i}_ffn`
    let auto
    if (decAutoreg === 'rnn') {
      const r = `decoder_l${i}_rnn`
      auto = {
        kind: 'ssru',
        w: linearOf(`${r}_W`, null),
        wf: linearOf(`${r}_Wf`, `${r}_bf`),
        preLn: hasPreLn ? lnOf(`${r}_pre`) : null,
        postLn: hasPostLn ? lnOf(`${r}_ffn`) : null,
      }
    } else {
      const s = `decoder_l${i}_self`
      auto = {
        kind: 'self',
        wq: linearOf(`${s}_Wq`, `${s}_bq`),
        wk: linearOf(`${s}_Wk`, `${s}_bk`),
        wv: linearOf(`${s}_Wv`, `${s}_bv`),
        wo: linearOf(`${s}_Wo`, `${s}_bo`),
        preLn: hasPreLn ? lnOf(`${s}_Wo_pre`) : null,
        postLn: hasPostLn ? lnOf(`${s}_Wo`) : null,
      }
    }
    decLayers.push({
      auto,
      wq: linearOf(`${c}_Wq`, `${c}_bq`),
      wk: linearOf(`${c}_Wk`, `${c}_bk`),
      wv: linearOf(`${c}_Wv`, `${c}_bv`),
      wo: linearOf(`${c}_Wo`, `${c}_bo`),
      ctxPreLn: hasPreLn ? lnOf(`${c}_Wo_pre`) : null,
      ctxPostLn: hasPostLn ? lnOf(`${c}_Wo`) : null,
      w1: linearOf(`${f}_W1`, `${f}_b1`),
      w2: linearOf(`${f}_W2`, `${f}_b2`),
      ffnPreLn: hasPreLn ? lnOf(`${f}_ffn_pre`) : null,
      ffnPostLn: hasPostLn ? lnOf(`${f}_ffn`) : null,
    })
  }

  // Release raw tensor map references now that weights are packed.
  tensors.clear()

  const MAX_POS = 512
  const posTable = buildPositionalTable(MAX_POS, dim)
  const qBuf = new Int32Array(Math.max(dim, ffnDim))

  // Reusable scratch buffers for single-step decoder execution.
  const dTmp1 = new Float32Array(dim)
  const dTmp2 = new Float32Array(dim)
  const dTmp3 = new Float32Array(dim)
  const dQ = new Float32Array(dim)
  const dAttnOut = new Float32Array(dim)
  const dFfn = new Float32Array(ffnDim)
  const dScores = new Float32Array(MAX_POS)

  /** Encode a sequence of source token IDs into `[srcLen, dim]` Float32Array. */
  function encode(srcIds) {
    const T = Math.min(srcIds.length, MAX_POS)
    const x = new Float32Array(T * dim)
    const wData = wembTensor.data
    const scale = wembInvQ * embScale
    for (let t = 0; t < T; t++) {
      const id = srcIds[t]
      const srcOff = id * dim
      const dstOff = t * dim
      for (let d = 0; d < dim; d++) {
        x[dstOff + d] = wData[srcOff + d] * scale + posTable[dstOff + d]
      }
      if (encEmbLn) layerNormVec(x, dstOff, encEmbLn.scale, encEmbLn.bias, dim, x, dstOff)
    }

    const work = new Float32Array(T * dim)
    const Q = new Float32Array(T * dim)
    const K = new Float32Array(T * dim)
    const V = new Float32Array(T * dim)
    const attnOut = new Float32Array(T * dim)
    const proj = new Float32Array(T * dim)
    const ffnMid = new Float32Array(T * ffnDim)
    const scores = new Float32Array(T)

    for (let l = 0; l < encDepth; l++) {
      const layer = encLayers[l]
      // Self-attention sublayer
      const attnIn = layer.attnPreLn ? work : x
      if (layer.attnPreLn) {
        for (let t = 0; t < T; t++) layerNormVec(x, t * dim, layer.attnPreLn.scale, layer.attnPreLn.bias, dim, work, t * dim)
      }
      linearSeq(layer.wq, attnIn, T, Q, qBuf)
      linearSeq(layer.wk, attnIn, T, K, qBuf)
      linearSeq(layer.wv, attnIn, T, V, qBuf)

      attnOut.fill(0)
      for (let h = 0; h < heads; h++) {
        const hOff = h * headDim
        for (let t = 0; t < T; t++) {
          const qOff = t * dim + hOff
          let maxS = -Infinity
          for (let s = 0; s < T; s++) {
            const kOff = s * dim + hOff
            let dot = 0
            for (let d = 0; d < headDim; d++) dot += Q[qOff + d] * K[kOff + d]
            const sc = dot * attnScale
            scores[s] = sc
            if (sc > maxS) maxS = sc
          }
          let sumExp = 0
          for (let s = 0; s < T; s++) {
            const e = Math.exp(scores[s] - maxS)
            scores[s] = e
            sumExp += e
          }
          const invSum = 1 / sumExp
          const outOff = t * dim + hOff
          for (let s = 0; s < T; s++) {
            const w = scores[s] * invSum
            const vOff = s * dim + hOff
            for (let d = 0; d < headDim; d++) attnOut[outOff + d] += w * V[vOff + d]
          }
        }
      }

      linearSeq(layer.wo, attnOut, T, proj, qBuf)
      if (hasSkip) {
        for (let i = 0; i < T * dim; i++) x[i] += proj[i]
      } else {
        x.set(proj)
      }
      if (layer.attnPostLn) {
        for (let t = 0; t < T; t++) layerNormVec(x, t * dim, layer.attnPostLn.scale, layer.attnPostLn.bias, dim, x, t * dim)
      }

      // FFN sublayer
      const ffnIn = layer.ffnPreLn ? work : x
      if (layer.ffnPreLn) {
        for (let t = 0; t < T; t++) layerNormVec(x, t * dim, layer.ffnPreLn.scale, layer.ffnPreLn.bias, dim, work, t * dim)
      }
      linearSeq(layer.w1, ffnIn, T, ffnMid, qBuf)
      applyActivation(ffnMid, T * ffnDim, ffnAct)
      linearSeq(layer.w2, ffnMid, T, proj, qBuf)
      if (hasSkip) {
        for (let i = 0; i < T * dim; i++) x[i] += proj[i]
      } else {
        x.set(proj)
      }
      if (layer.ffnPostLn) {
        for (let t = 0; t < T; t++) layerNormVec(x, t * dim, layer.ffnPostLn.scale, layer.ffnPostLn.bias, dim, x, t * dim)
      }
    }

    if (encTopLn) {
      for (let t = 0; t < T; t++) layerNormVec(x, t * dim, encTopLn.scale, encTopLn.bias, dim, x, t * dim)
    }
    return { encOut: x, srcLen: T }
  }

  /** Precompute cross-attention K and V for every decoder layer from encoder output. */
  function buildCrossCache(encOut, srcLen) {
    return decLayers.map((layer) => {
      const K = new Float32Array(srcLen * dim)
      const V = new Float32Array(srcLen * dim)
      linearSeq(layer.wk, encOut, srcLen, K, qBuf)
      linearSeq(layer.wv, encOut, srcLen, V, qBuf)
      return { K, V }
    })
  }

  /**
   * Run one autoregressive decoder step for a single hypothesis.
   * `prevToken`: previous token ID, or `-1` for step 0 (zeros embedding).
   * `states`: array of length `decDepth` holding SSRU cell state `Float32Array(dim)` (or self-attn KV cache).
   * Returns `{ hidden, nextStates }`.
   */
  function decodeStep(prevToken, pos, states, crossCache, srcLen) {
    const h = new Float32Array(dim)
    const posOff = Math.min(pos, MAX_POS - 1) * dim
    if (prevToken >= 0) {
      const wData = decWembTensor.data
      const embOff = prevToken * dim
      const scale = decWembInvQ * embScale
      for (let d = 0; d < dim; d++) h[d] = wData[embOff + d] * scale + posTable[posOff + d]
    } else {
      for (let d = 0; d < dim; d++) h[d] = posTable[posOff + d]
    }
    if (decEmbLn) layerNormVec(h, 0, decEmbLn.scale, decEmbLn.bias, dim, h, 0)

    const nextStates = new Array(decDepth)
    for (let l = 0; l < decDepth; l++) {
      const layer = decLayers[l]
      const auto = layer.auto

      // 1. Autoregressive sublayer (SSRU or causal self-attention)
      if (auto.kind === 'ssru') {
        const subIn = auto.preLn ? dTmp3 : h
        if (auto.preLn) layerNormVec(h, 0, auto.preLn.scale, auto.preLn.bias, dim, dTmp3, 0)
        linearVec(auto.w, subIn, 0, dTmp1, 0, qBuf)
        linearVec(auto.wf, subIn, 0, dTmp2, 0, qBuf)
        const prevCell = states[l]
        const nextCell = new Float32Array(dim)
        for (let d = 0; d < dim; d++) {
          const gate = 1 / (1 + Math.exp(-dTmp2[d]))
          const c = gate * prevCell[d] + (1 - gate) * dTmp1[d]
          nextCell[d] = c
          const outVal = c > 0 ? c : 0 // ReLU(c)
          h[d] = hasSkip ? h[d] + outVal : outVal
        }
        nextStates[l] = nextCell
        if (auto.postLn) layerNormVec(h, 0, auto.postLn.scale, auto.postLn.bias, dim, h, 0)
      } else {
        const subIn = auto.preLn ? dTmp3 : h
        if (auto.preLn) layerNormVec(h, 0, auto.preLn.scale, auto.preLn.bias, dim, dTmp3, 0)
        linearVec(auto.wq, subIn, 0, dQ, 0, qBuf)
        const kNew = new Float32Array(dim)
        const vNew = new Float32Array(dim)
        linearVec(auto.wk, subIn, 0, kNew, 0, qBuf)
        linearVec(auto.wv, subIn, 0, vNew, 0, qBuf)
        const prevKv = states[l]
        const ks = prevKv.ks.concat([kNew])
        const vs = prevKv.vs.concat([vNew])
        nextStates[l] = { ks, vs }

        const len = ks.length
        dAttnOut.fill(0)
        for (let hd = 0; hd < heads; hd++) {
          const hOff = hd * headDim
          let maxS = -Infinity
          for (let s = 0; s < len; s++) {
            const ksVec = ks[s]
            let dot = 0
            for (let d = 0; d < headDim; d++) dot += dQ[hOff + d] * ksVec[hOff + d]
            const sc = dot * attnScale
            dScores[s] = sc
            if (sc > maxS) maxS = sc
          }
          let sumExp = 0
          for (let s = 0; s < len; s++) {
            const e = Math.exp(dScores[s] - maxS)
            dScores[s] = e
            sumExp += e
          }
          const invSum = 1 / sumExp
          for (let s = 0; s < len; s++) {
            const w = dScores[s] * invSum
            const vsVec = vs[s]
            for (let d = 0; d < headDim; d++) dAttnOut[hOff + d] += w * vsVec[hOff + d]
          }
        }
        linearVec(auto.wo, dAttnOut, 0, dTmp1, 0, qBuf)
        for (let d = 0; d < dim; d++) h[d] = hasSkip ? h[d] + dTmp1[d] : dTmp1[d]
        if (auto.postLn) layerNormVec(h, 0, auto.postLn.scale, auto.postLn.bias, dim, h, 0)
      }

      // 2. Encoder-decoder cross-attention sublayer
      const ctxIn = layer.ctxPreLn ? dTmp3 : h
      if (layer.ctxPreLn) layerNormVec(h, 0, layer.ctxPreLn.scale, layer.ctxPreLn.bias, dim, dTmp3, 0)
      linearVec(layer.wq, ctxIn, 0, dQ, 0, qBuf)
      const { K, V } = crossCache[l]
      dAttnOut.fill(0)
      for (let hd = 0; hd < heads; hd++) {
        const hOff = hd * headDim
        let maxS = -Infinity
        for (let s = 0; s < srcLen; s++) {
          const kOff = s * dim + hOff
          let dot = 0
          for (let d = 0; d < headDim; d++) dot += dQ[hOff + d] * K[kOff + d]
          const sc = dot * attnScale
          dScores[s] = sc
          if (sc > maxS) maxS = sc
        }
        let sumExp = 0
        for (let s = 0; s < srcLen; s++) {
          const e = Math.exp(dScores[s] - maxS)
          dScores[s] = e
          sumExp += e
        }
        const invSum = 1 / sumExp
        for (let s = 0; s < srcLen; s++) {
          const w = dScores[s] * invSum
          const vOff = s * dim + hOff
          for (let d = 0; d < headDim; d++) dAttnOut[hOff + d] += w * V[vOff + d]
        }
      }
      linearVec(layer.wo, dAttnOut, 0, dTmp1, 0, qBuf)
      for (let d = 0; d < dim; d++) h[d] = hasSkip ? h[d] + dTmp1[d] : dTmp1[d]
      if (layer.ctxPostLn) layerNormVec(h, 0, layer.ctxPostLn.scale, layer.ctxPostLn.bias, dim, h, 0)

      // 3. FFN sublayer
      const ffnIn = layer.ffnPreLn ? dTmp3 : h
      if (layer.ffnPreLn) layerNormVec(h, 0, layer.ffnPreLn.scale, layer.ffnPreLn.bias, dim, dTmp3, 0)
      linearVec(layer.w1, ffnIn, 0, dFfn, 0, qBuf)
      applyActivation(dFfn, ffnDim, ffnAct)
      linearVec(layer.w2, dFfn, 0, dTmp1, 0, qBuf)
      for (let d = 0; d < dim; d++) h[d] = hasSkip ? h[d] + dTmp1[d] : dTmp1[d]
      if (layer.ffnPostLn) layerNormVec(h, 0, layer.ffnPostLn.scale, layer.ffnPostLn.bias, dim, h, 0)
    }

    if (decTopLn) layerNormVec(h, 0, decTopLn.scale, decTopLn.bias, dim, h, 0)
    return { hidden: h, nextStates }
  }

  /** Compute output logits over `candidates` (Uint32Array of vocab IDs, or null for full vocab). */
  function computeLogits(hidden, candidates) {
    const n = candidates ? candidates.length : vocabSize
    const logits = new Float32Array(n)
    const wData = outWembTensor.data
    const scale = outWembInvQ
    if (!outWembIsTransposed) {
      for (let i = 0; i < n; i++) {
        const vid = candidates ? candidates[i] : i
        const off = vid * dim
        let dot = 0
        for (let d = 0; d < dim; d++) dot += hidden[d] * wData[off + d]
        logits[i] = dot * scale + (outBias ? outBias[vid] : 0)
      }
    } else {
      for (let i = 0; i < n; i++) {
        const vid = candidates ? candidates[i] : i
        let dot = 0
        for (let d = 0; d < dim; d++) dot += hidden[d] * wData[d * vocabSize + vid]
        logits[i] = dot * scale + (outBias ? outBias[vid] : 0)
      }
    }
    return logits
  }

  /** Log-softmax in place on `logits`, returning the same Float32Array. */
  function logSoftmax(logits) {
    let maxV = -Infinity
    for (let i = 0; i < logits.length; i++) if (logits[i] > maxV) maxV = logits[i]
    let sumExp = 0
    for (let i = 0; i < logits.length; i++) sumExp += Math.exp(logits[i] - maxV)
    const logZ = maxV + Math.log(sumExp)
    for (let i = 0; i < logits.length; i++) logits[i] -= logZ
    return logits
  }

  function initialStates() {
    return decLayers.map((layer) => (layer.auto.kind === 'ssru' ? new Float32Array(dim) : { ks: [], vs: [] }))
  }

  /**
   * Translate one sentence/segment from source text to target text.
   * `beamSize`: 1 for fast greedy decoding, 2-4 for higher-quality beam search.
   */
  function translate(text, { beamSize = 1, maxRatio = 2.5, lengthPenalty = 1.0 } = {}) {
    const trimmed = String(text ?? '').trim()
    if (!trimmed) return ''
    const srcIds = spm.encode(trimmed, true)
    if (srcIds.length <= 1) return trimmed

    const { encOut, srcLen } = encode(srcIds)
    const crossCache = buildCrossCache(encOut, srcLen)
    const candidates = shortlist ? shortlist.select(srcIds, vocabSize, tiedAll) : null
    const maxLen = Math.min(MAX_POS - 2, Math.max(16, Math.ceil(srcLen * maxRatio) + 10))
    const eosId = spm.eosId

    if (beamSize <= 1) {
      let states = initialStates()
      let prevToken = -1
      const outIds = []
      let repeatRun = 0
      for (let step = 0; step < maxLen; step++) {
        const { hidden, nextStates } = decodeStep(prevToken, step, states, crossCache, srcLen)
        states = nextStates
        const logits = computeLogits(hidden, candidates)
        let bestIdx = 0
        let bestVal = logits[0]
        for (let i = 1; i < logits.length; i++) {
          if (logits[i] > bestVal) {
            bestVal = logits[i]
            bestIdx = i
          }
        }
        const tokenId = candidates ? candidates[bestIdx] : bestIdx
        if (tokenId === eosId) break
        // Guard against degenerate token-repetition loops on unusual input (e.g. tables/ASCII art).
        if (tokenId === prevToken) {
          if (++repeatRun >= 6) break
        } else {
          repeatRun = 0
        }
        outIds.push(tokenId)
        prevToken = tokenId
      }
      return spm.decode(outIds)
    }

    // Beam search
    const normScore = (score, len) => score / Math.pow(Math.max(1, len), lengthPenalty)
    let beams = [{ tokens: [], score: 0, states: initialStates() }]
    const finished = []

    for (let step = 0; step < maxLen; step++) {
      const expanded = []
      for (const beam of beams) {
        const prevToken = beam.tokens.length ? beam.tokens[beam.tokens.length - 1] : -1
        const { hidden, nextStates } = decodeStep(prevToken, step, beam.states, crossCache, srcLen)
        const logProbs = logSoftmax(computeLogits(hidden, candidates))

        // Pick top-K candidates from this beam without sorting the whole array.
        const k = Math.min(beamSize * 2, logProbs.length)
        const topIdx = new Int32Array(k).fill(-1)
        const topVal = new Float32Array(k).fill(-Infinity)
        for (let i = 0; i < logProbs.length; i++) {
          const v = logProbs[i]
          if (v <= topVal[k - 1]) continue
          let pos = k - 1
          while (pos > 0 && v > topVal[pos - 1]) {
            topVal[pos] = topVal[pos - 1]
            topIdx[pos] = topIdx[pos - 1]
            pos--
          }
          topVal[pos] = v
          topIdx[pos] = i
        }

        for (let j = 0; j < k; j++) {
          if (topIdx[j] < 0) break
          const tokenId = candidates ? candidates[topIdx[j]] : topIdx[j]
          const nextScore = beam.score + topVal[j]
          if (tokenId === eosId) {
            finished.push({ tokens: beam.tokens, score: normScore(nextScore, beam.tokens.length + 1) })
          } else {
            // Simple guard against 6x immediate repetition
            const len = beam.tokens.length
            if (len >= 5 && beam.tokens[len - 1] === tokenId && beam.tokens[len - 2] === tokenId && beam.tokens[len - 3] === tokenId && beam.tokens[len - 4] === tokenId) {
              continue
            }
            expanded.push({ tokens: beam.tokens.concat(tokenId), score: nextScore, states: nextStates })
          }
        }
      }
      if (!expanded.length) break
      expanded.sort((a, b) => b.score - a.score)
      beams = expanded.slice(0, beamSize)
      if (finished.length >= beamSize) {
        finished.sort((a, b) => b.score - a.score)
        if (finished[0].score >= normScore(beams[0].score, step + 2)) break
      }
    }

    if (finished.length) {
      finished.sort((a, b) => b.score - a.score)
      return spm.decode(finished[0].tokens)
    }
    return beams.length ? spm.decode(beams[0].tokens) : ''
  }

  return { config, translate }
}
