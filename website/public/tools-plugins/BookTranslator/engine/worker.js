// Worker thread (`api.thread('engine/worker.js')`) running Marian NMT off the UI thread.
// Keeps up to 2 loaded language pairs in memory (for pivot translations like ru -> en -> de)
// so a whole book translates smoothly without freezing the app on desktop or mobile.

import { loadMarianModel } from './marian.js'
import { loadShortlist } from './shortlist.js'
import { loadSentencePiece } from './spm.js'
import { hasLetters, splitParagraph } from './split.js'

const loaded = new Map() // key -> { model }

function unloadAll() {
  loaded.clear()
}

function loadOne(key, modelBytes, vocabBytes, lexBytes) {
  if (loaded.has(key)) return loaded.get(key)
  // Keep at most 2 models resident (enough for any pivot pair like ru->en + en->de).
  while (loaded.size >= 2) loaded.delete(loaded.keys().next().value)
  const spm = loadSentencePiece(vocabBytes)
  const shortlist = lexBytes ? loadShortlist(lexBytes) : null
  const model = loadMarianModel(modelBytes, spm, shortlist)
  const entry = { model }
  loaded.set(key, entry)
  return entry
}

function translateParagraph(keys, text, beamSize) {
  if (!text || !hasLetters(text)) return text
  const parts = splitParagraph(text)
  if (!parts.length) return text

  let out = ''
  for (const { lead, core, trail } of parts) {
    if (!core || !hasLetters(core)) {
      out += lead + core + trail
      continue
    }
    let current = core
    for (const key of keys) {
      const entry = loaded.get(key)
      if (!entry) throw new Error(`Model ${key} is not loaded in worker`)
      current = entry.model.translate(current, { beamSize })
    }
    out += lead + current + trail
  }
  return out
}

self.addEventListener('message', ({ data }) => {
  const { id, type } = data
  try {
    if (type === 'load') {
      loadOne(data.key, data.model, data.vocab, data.lex)
      self.postMessage({ id, ok: true, value: true })
    } else if (type === 'has') {
      self.postMessage({ id, ok: true, value: loaded.has(data.key) })
    } else if (type === 'unload') {
      unloadAll()
      self.postMessage({ id, ok: true, value: true })
    } else if (type === 'translate') {
      const { keys, texts, beamSize = 1 } = data
      const results = new Array(texts.length)
      for (let i = 0; i < texts.length; i++) {
        results[i] = translateParagraph(keys, texts[i], beamSize)
      }
      self.postMessage({ id, ok: true, value: results })
    } else {
      throw new Error(`Unknown worker message: ${type}`)
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) })
  }
})
