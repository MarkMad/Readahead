// Syncs the unmodified Library3D plugin from ReadaheadPluginStore into public/cozy-lib3d/ so readaheadnow.com/cozy
// runs the real plugin same-origin (required for ES module MIME types and the builder.js Web Worker) without forking it.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const siteRoot = resolve(here, '..')
const dest = join(siteRoot, 'public', 'cozy-lib3d')

const candidates = [
  process.env.READAHEAD_PLUGINS_DIR ? join(process.env.READAHEAD_PLUGINS_DIR, 'plugins', 'Library3D') : null,
  process.env.READAHEAD_PLUGINS_DIR ? join(process.env.READAHEAD_PLUGINS_DIR, 'Library3D') : null,
  resolve(siteRoot, '..', '..', 'plugins', 'plugins', 'Library3D'),
].filter(Boolean)

const src = candidates.find((p) => existsSync(join(p, 'main.js')))

if (!src) {
  if (existsSync(join(dest, 'main.js'))) {
    console.log('[sync-library3d] Plugin store repo not found; keeping existing public/cozy-lib3d snapshot.')
    process.exit(0)
  }
  console.error('[sync-library3d] Could not find Library3D plugin sources. Checked:', candidates)
  process.exit(1)
}

mkdirSync(dest, { recursive: true })
for (const entry of readdirSync(dest)) {
  if (entry.endsWith('.js') || entry === 'manifest.json') rmSync(join(dest, entry), { force: true })
}

let copied = 0
for (const entry of readdirSync(src)) {
  if (entry.endsWith('.js') || entry === 'manifest.json') {
    cpSync(join(src, entry), join(dest, entry))
    copied++
  }
}
writeFileSync(
  join(dest, 'README.txt'),
  'Synced verbatim from TimurCravtov/ReadaheadPluginStore (plugins/Library3D) by scripts/sync-library3d.mjs.\nDo not edit these files here; edit them in ReadaheadPluginStore.\n',
)
console.log(`[sync-library3d] Synced ${copied} files from ${src} -> ${dest}`)
