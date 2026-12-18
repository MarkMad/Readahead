import { cpSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// pdf.js loads its worker, fonts and CMaps by URL, so they are served as plain
// files at /pdfjs (and copied into the build) rather than bundled.
const PDFJS = resolve('vendor/foliate-js/vendor/pdfjs')
let outDir = resolve('dist')
const TYPES: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.bcmap': 'application/octet-stream',
}

// A touch screen leaves an element "hovered" after a tap, so a button stayed lit after being pressed. This keeps every
// :hover style to devices that can really hover (a mouse), wherever it is written. Selectors of the same rule that are
// not :hover ones (a comma list) are left as they are.
const hoverOnlyWithPointer = () => ({
  postcssPlugin: 'hover-only-with-pointer',
  Rule(rule: any, { AtRule }: any) {
    if (rule.__hoverDone || !rule.selector?.includes(':hover')) return
    for (let p = rule.parent; p; p = p.parent) {
      if (p.type === 'atrule' && (/hover:\s*hover/.test(p.params) || p.name.endsWith('keyframes'))) return
    }
    const selectors: string[] = rule.selectors
    const hover = selectors.filter((sel) => sel.includes(':hover'))
    const other = selectors.filter((sel) => !sel.includes(':hover'))
    const moved = rule.clone()
    moved.selectors = hover
    moved.__hoverDone = true
    const media = new AtRule({ name: 'media', params: '(hover: hover)' })
    media.append(moved)
    if (other.length) {
      rule.selectors = other
      rule.after(media)
    } else rule.replaceWith(media)
  },
})
hoverOnlyWithPointer.postcss = true

// The web version (`--mode web`) is the same app without Tauri: the modules that reach the Rust backend are swapped
// for ones that run in the page (src/lib/backend/web). The desktop and Android builds do not see any of this.
const TAURI_IN_THE_BROWSER = [
  ['@tauri-apps/api/core', 'core'],
  ['@tauri-apps/api/event', 'event'],
  ['@tauri-apps/api/app', 'app'],
  ['@tauri-apps/api/window', 'window'],
  ['@tauri-apps/api/webview', 'webview'],
  ['@tauri-apps/plugin-dialog', 'dialog'],
] as const

const version = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version as string

// Tauri expects a fixed dev port and must not clear the terminal.
export default defineConfig(({ mode }) => {
  const web = mode === 'web'
  return {
    plugins: [
      svelte(),
      {
        name: 'pdfjs-static',
        configureServer(server) {
          server.middlewares.use('/pdfjs', (req, res, next) => {
            const file = resolve(PDFJS, '.' + decodeURIComponent((req.url ?? '').split('?')[0]!))
            if (!file.startsWith(PDFJS) || !existsSync(file) || !statSync(file).isFile()) return next()
            res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
            createReadStream(file).pipe(res)
          })
        },
        configResolved(config) {
          outDir = resolve(config.root, config.build.outDir)
        },
        closeBundle() {
          cpSync(PDFJS, resolve(outDir, 'pdfjs'), { recursive: true, filter: (src) => !src.endsWith('.map') })
        },
      },
      {
        // foliate-js registers custom elements on import, which can't be hot-swapped.
        name: 'full-reload-on-vendor-change',
        handleHotUpdate({ file, server }) {
          if (file.includes('/vendor/')) {
            server.ws.send({ type: 'full-reload' })
            return []
          }
        },
      },
    ],
    clearScreen: false,
    css: { postcss: { plugins: [hoverOnlyWithPointer()] } },
    define: { __APP_VERSION__: JSON.stringify(version) },
    resolve: {
      alias: web
        ? TAURI_IN_THE_BROWSER.map(([module, file]) => ({
            find: new RegExp(`^${module.replace(/[/.]/g, '\\$&')}$`),
            replacement: resolve(`src/lib/backend/web/${file}.ts`),
          }))
        : [],
    },
    server: {
      // IPv4 loopback: `adb reverse` (the phone's dev app) reaches the dev server there, and `localhost` may mean IPv6 only.
      host: '127.0.0.1',
      // The web version has a port of its own, so both can run at once.
      port: web ? 1421 : 1420,
      strictPort: true,
      watch: { ignored: ['**/src-tauri/**'] },
    },
    // The web library runs in a worker (src/lib/backend/web/store), which loads SQLite's WebAssembly: as a module so it
    // can import, and left out of pre-bundling, which would lose where the .wasm file is.
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
    // The web build goes to its own folder: `dist` is what Tauri packs.
    build: { target: 'es2022', outDir: web ? 'dist-web' : 'dist' },
  }
})
