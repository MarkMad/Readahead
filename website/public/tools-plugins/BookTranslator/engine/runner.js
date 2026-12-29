// Manages Marian translation execution on background worker thread(s) via `api.thread('engine/worker.js')`,
// with a clean automatic fallback to in-page execution when threads are unavailable.

import { routeFor, specOf } from './catalog.js'
import { loadPairBytes } from './manager.js'
import { hasLetters, splitParagraph } from './split.js'

/** Create an in-page fallback engine if `api.thread` cannot start. */
async function createLocalEngine() {
  const [{ loadMarianModel }, { loadShortlist }, { loadSentencePiece }] = await Promise.all([
    import('./marian.js'),
    import('./shortlist.js'),
    import('./spm.js'),
  ])
  const loaded = new Map()
  return {
    async load(key, modelBytes, vocabBytes, lexBytes) {
      if (loaded.has(key)) return
      while (loaded.size >= 2) loaded.delete(loaded.keys().next().value)
      const spm = loadSentencePiece(vocabBytes)
      const lex = lexBytes ? loadShortlist(lexBytes) : null
      loaded.set(key, loadMarianModel(modelBytes, spm, lex))
    },
    async translate(keys, texts, beamSize) {
      const out = new Array(texts.length)
      for (let i = 0; i < texts.length; i++) {
        const text = texts[i]
        if (!text || !hasLetters(text)) {
          out[i] = text
          continue
        }
        const parts = splitParagraph(text)
        let result = ''
        for (const { lead, core, trail } of parts) {
          if (!core || !hasLetters(core)) {
            result += lead + core + trail
            continue
          }
          let cur = core
          for (const k of keys) cur = loaded.get(k).translate(cur, { beamSize })
          result += lead + cur + trail
          // Yield periodically so the UI stays responsive when running without a worker.
          await new Promise((r) => setTimeout(r, 0))
        }
        out[i] = result
      }
      return out
    },
    close() {
      loaded.clear()
    },
  }
}

/** Wrap one `api.thread('engine/worker.js')` Worker in a promise-based RPC interface. */
async function createWorkerEngine(api) {
  const worker = await api.thread('engine/worker.js')
  let nextId = 0
  const pending = new Map()

  const onMessage = ({ data }) => {
    const entry = pending.get(data.id)
    if (!entry) return
    pending.delete(data.id)
    if (data.ok) entry.resolve(data.value)
    else entry.reject(new Error(data.error || 'Worker translation failed'))
  }
  const onError = (e) => {
    const err = new Error(e?.message || 'Translation worker crashed')
    for (const entry of pending.values()) entry.reject(err)
    pending.clear()
  }
  worker.addEventListener('message', onMessage)
  worker.addEventListener('error', onError)

  const call = (payload, transfers = []) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      worker.postMessage({ id, ...payload }, transfers)
    })

  return {
    async load(key, modelBytes, vocabBytes, lexBytes) {
      if (await call({ type: 'has', key })) return
      const m = modelBytes.slice()
      const v = vocabBytes.slice()
      const l = lexBytes ? lexBytes.slice() : null
      const xfer = [m.buffer, v.buffer, ...(l ? [l.buffer] : [])]
      await call({ type: 'load', key, model: m, vocab: v, lex: l }, xfer)
    },
    translate: (keys, texts, beamSize) => call({ type: 'translate', keys, texts, beamSize }),
    close() {
      for (const entry of pending.values()) entry.reject(new Error('Translation stopped'))
      pending.clear()
      worker.terminate()
    },
  }
}

/**
 * Create a reusable translation pool for `from -> to` at `tier` (`fast` or `quality`).
 * Uses 2 workers on desktop for fast single-hop/pivot models, and 1 worker on phones to keep RAM modest.
 */
export async function openTranslator(api, { from, to, tier = 'fast', beamSize = 1 }) {
  const route = routeFor(from, to)
  if (!route.length) throw new Error(`Unsupported language pair: ${from} -> ${to}`)

  // Load raw model bytes once from api.cache before transferring copies to worker(s).
  const loadedBytes = await Promise.all(route.map((pair) => loadPairBytes(api, pair, tier)))
  const keys = loadedBytes.map((b) => `${b.pair}:${b.tier}`)

  const wantWorkers = api.app.mobile ? 1 : (tier === 'quality' && route.length > 1 ? 1 : 2)
  const engines = []
  try {
    for (let i = 0; i < wantWorkers; i++) {
      engines.push(await createWorkerEngine(api))
    }
  } catch (e) {
    // Clean up any partial workers and fall back to single in-page engine.
    for (const eng of engines) eng.close()
    engines.length = 0
    console.warn('Translation worker unavailable, falling back to page thread:', e)
    engines.push(await createLocalEngine())
  }

  // Load models into each worker in parallel.
  await Promise.all(
    engines.map(async (eng) => {
      for (let i = 0; i < loadedBytes.length; i++) {
        const b = loadedBytes[i]
        await eng.load(keys[i], b.model, b.vocab, b.lex)
      }
    }),
  )
  // Release raw Uint8Array copies on the main thread now that workers own their packed weights.
  loadedBytes.length = 0

  let closed = false

  /**
   * Translate an array of paragraphs across the worker pool one paragraph per worker task,
   * calling `onStart(text)` when a paragraph begins and `onUnit(done, total, { source, target })`
   * as soon as each paragraph completes.
   */
  async function translateBatch(texts, { onStart, onUnit, shouldStop, waitIfPaused } = {}) {
    if (closed) throw new Error('Translator is closed')
    const total = texts.length
    const results = new Array(total)
    if (!total) return results

    let cursor = 0
    let done = 0

    const runOne = async (engine) => {
      while (!closed) {
        if (shouldStop?.()) return
        if (waitIfPaused) await waitIfPaused()
        if (shouldStop?.() || closed) return
        const idx = cursor
        if (idx >= total) return
        cursor = idx + 1
        const source = texts[idx]
        onStart?.(source, idx)
        const [target] = await engine.translate(keys, [source], beamSize)
        results[idx] = target
        done++
        onUnit?.(done, total, { source, target })
      }
    }

    await Promise.all(engines.map(runOne))
    return results
  }

  return {
    route,
    tier: specOf(route[0], tier)?.tier ?? tier,
    workers: engines.length,
    translateBatch,
    close() {
      if (closed) return
      closed = true
      for (const eng of engines) eng.close()
    },
  }
}
