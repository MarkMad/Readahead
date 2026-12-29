// Offline model cache manager built on `api.cache`.
// Handles checking installed pairs, downloading MPL-2.0 models with SHA-256 verification,
// importing local model files for air-gapped offline use, and deleting cached models.

import { CDN_BASE, MODELS, cacheKeyOf, routeFor, specOf } from './catalog.js'

const PARTS = ['model', 'vocab', 'lex']

/** Whether `api.cache` is available in this version of Readahead. */
export const hasCacheApi = (api) => Boolean(api.cache?.get && api.cache?.set && api.cache?.list)

/** Return a Map of `key -> size` for all cached files belonging to this plugin. */
export async function listCached(api) {
  if (!hasCacheApi(api)) return new Map()
  const entries = await api.cache.list()
  return new Map(entries.map((e) => [e.key, e.size]))
}

/** Check whether a specific pair+tier has its model and vocab cached locally (`lex` is optional for manual imports). */
export function isPairInstalled(cachedMap, pair, tier) {
  const spec = specOf(pair, tier)
  if (!spec) return false
  return cachedMap.has(cacheKeyOf(pair, spec.tier, 'model')) && cachedMap.has(cacheKeyOf(pair, spec.tier, 'vocab'))
}

/** Total cached bytes currently stored for a pair+tier. */
export function installedSizeOf(cachedMap, pair, tier) {
  const spec = specOf(pair, tier)
  if (!spec) return 0
  return PARTS.reduce((sum, part) => sum + (cachedMap.get(cacheKeyOf(pair, spec.tier, part)) ?? 0), 0)
}

/** Total cached bytes across all installed models. */
export function totalCachedBytes(cachedMap) {
  let sum = 0
  for (const size of cachedMap.values()) sum += size
  return sum
}

/** Which model pairs are missing for translating `from -> to` at `tier`. */
export function missingPairsFor(cachedMap, from, to, tier) {
  const route = routeFor(from, to)
  return route.filter((pair) => !isPairInstalled(cachedMap, pair, tier))
}

/**
 * Download one model pair (`model`, `vocab`, `lex`) from Mozilla's official CDN directly into `api.cache`,
 * verifying SHA-256 on every file. Calls `onProgress({ part, index, total, bytesDone, bytesTotal })`.
 */
export async function downloadPair(api, pair, tier = 'fast', onProgress = null) {
  if (!hasCacheApi(api)) throw new Error('This version of Readahead does not support local plugin cache (api.cache).')
  const spec = specOf(pair, tier)
  if (!spec) throw new Error(`No translation model available for ${pair}`)

  const cached = await listCached(api)
  const totalBytes = spec.totalSize
  let doneBytes = 0

  for (let i = 0; i < PARTS.length; i++) {
    const part = PARTS[i]
    const info = spec[part]
    const key = cacheKeyOf(pair, spec.tier, part)
    onProgress?.({ pair, tier: spec.tier, part, index: i, total: PARTS.length, bytesDone: doneBytes, bytesTotal: totalBytes })
    if (cached.get(key) === info.size) {
      doneBytes += info.size
      continue
    }
    const url = CDN_BASE + info.path
    await api.cache.fetch(key, url, { sha256: info.sha256 })
    doneBytes += info.size
    onProgress?.({ pair, tier: spec.tier, part, index: i + 1, total: PARTS.length, bytesDone: doneBytes, bytesTotal: totalBytes })
  }
  return spec
}

/** Delete all cached files for a pair (for a given tier, or both tiers if `tier` is omitted). */
export async function removePair(api, pair, tier = null) {
  if (!hasCacheApi(api)) return
  const tiers = tier ? [tier] : Object.keys(MODELS[pair] ?? {})
  for (const t of tiers) {
    for (const part of PARTS) {
      await api.cache.remove(cacheKeyOf(pair, t, part))
    }
  }
}

/**
 * Import local model files picked by the user (`File[]` from `<input type="file">`) for a given `pair` and `tier`.
 * Recognizes `*.spm` as vocab, `*lex*` / `*s2t*` as shortlist, and `*model*.bin` / other `.bin` as model weights.
 */
export async function importLocalPair(api, pair, tier, files) {
  if (!hasCacheApi(api)) throw new Error('This version of Readahead does not support local plugin cache (api.cache).')
  const spec = specOf(pair, tier)
  const targetTier = spec?.tier ?? tier
  let hasModel = false
  let hasVocab = false

  for (const file of files) {
    const name = file.name.toLowerCase()
    let part = null
    if (name.endsWith('.spm')) part = 'vocab'
    else if (name.includes('lex') || name.includes('s2t')) part = 'lex'
    else if (name.endsWith('.bin')) part = 'model'
    if (!part) continue
    const bytes = new Uint8Array(await file.arrayBuffer())
    await api.cache.set(cacheKeyOf(pair, targetTier, part), bytes)
    if (part === 'model') hasModel = true
    if (part === 'vocab') hasVocab = true
  }
  if (!hasModel || !hasVocab) {
    throw new Error('Select at least the model (.bin) and vocabulary (.spm) files for this language pair.')
  }
  return targetTier
}

/** Load raw bytes (`{ model, vocab, lex }`) for a cached pair+tier from `api.cache`. */
export async function loadPairBytes(api, pair, tier = 'fast') {
  if (!hasCacheApi(api)) throw new Error('Local plugin cache (api.cache) is not available.')
  const spec = specOf(pair, tier)
  if (!spec) throw new Error(`Unknown translation model: ${pair}`)
  const [model, vocab, lex] = await Promise.all([
    api.cache.get(cacheKeyOf(pair, spec.tier, 'model')),
    api.cache.get(cacheKeyOf(pair, spec.tier, 'vocab')),
    api.cache.get(cacheKeyOf(pair, spec.tier, 'lex')),
  ])
  if (!model || !vocab) throw new Error(`Model ${pair} (${spec.tier}) is not installed locally.`)
  return { pair, tier: spec.tier, model, vocab, lex }
}
