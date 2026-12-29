// Syncs unmodified plugins from ReadaheadPluginStore into website/public/ so readaheadnow.com runs the real plugins
// same-origin (required for ES module MIME types and Web Workers) without forking their code.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const siteRoot = resolve(here, '..')

const PLUGINS = [
  { id: 'Library3D', dest: join(siteRoot, 'public', 'cozy-lib3d') },
  { id: 'PdfToEpub', dest: join(siteRoot, 'public', 'tools-plugins', 'PdfToEpub') },
  // 10 MB, so it is not kept in this repository (.gitignore): the store has to be there.
  { id: 'PdfTools', dest: join(siteRoot, 'public', 'tools-plugins', 'PdfTools') },
  { id: 'BookTranslator', dest: join(siteRoot, 'public', 'tools-plugins', 'BookTranslator') },
]

function isRuntimeFile(name) {
  return name.endsWith('.js') || name === 'manifest.json' || name === 'NOTICE.md' || name.startsWith('LICENSE')
}

function findSource(id) {
  const candidates = [
    process.env.READAHEAD_PLUGINS_DIR ? join(process.env.READAHEAD_PLUGINS_DIR, 'plugins', id) : null,
    process.env.READAHEAD_PLUGINS_DIR ? join(process.env.READAHEAD_PLUGINS_DIR, id) : null,
    resolve(siteRoot, '..', '..', 'plugins', 'plugins', id),
  ].filter(Boolean)
  return candidates.find((p) => existsSync(join(p, 'main.js'))) ?? null
}

function copyTree(srcDir, destDir) {
  mkdirSync(destDir, { recursive: true })
  let count = 0
  for (const entry of readdirSync(srcDir)) {
    const srcPath = join(srcDir, entry)
    const destPath = join(destDir, entry)
    const st = statSync(srcPath)
    if (st.isDirectory()) {
      count += copyTree(srcPath, destPath)
    } else if (isRuntimeFile(entry)) {
      cpSync(srcPath, destPath)
      count++
    }
  }
  return count
}

let hadError = false

for (const { id, dest } of PLUGINS) {
  const src = findSource(id)
  if (!src) {
    if (existsSync(join(dest, 'main.js'))) {
      console.log(`[sync-plugins] ${id}: plugin store repo not found; keeping existing snapshot in ${dest}`)
      continue
    }
    console.error(`[sync-plugins] ${id}: could not find plugin sources and no existing snapshot at ${dest}`)
    hadError = true
    continue
  }

  rmSync(dest, { recursive: true, force: true })
  const copied = copyTree(src, dest)
  writeFileSync(
    join(dest, 'README.txt'),
    `Synced verbatim from TimurCravtov/ReadaheadPluginStore (plugins/${id}) by scripts/sync-plugins.mjs.\nDo not edit these files here; edit them in ReadaheadPluginStore.\n`,
  )
  console.log(`[sync-plugins] ${id}: synced ${copied} files -> ${dest}`)
}

if (hadError) process.exit(1)
