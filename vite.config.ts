import { createHash } from 'node:crypto'
import { cpSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

// pdf.js loads its worker, fonts, CMaps and picture decoders by URL, so they are served as plain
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
  '.wasm': 'application/wasm',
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

const framePolicy = (JSON.parse(readFileSync(resolve('src-tauri/tauri.conf.json'), 'utf8')).app.security.csp as string)
  .split(';')
  .find((part) => part.trim().startsWith('frame-src'))!
  .trim()

const version = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version as string

// What a link to the web version shows when it is pasted into a chat or a post: a title, a line and a picture. Only the
// web build has it; the address is where the site lives (READAHEAD_WEB_URL says otherwise), as the picture has to be
// given by its full address.
function webPreview(): Plugin {
  const site = (process.env.READAHEAD_WEB_URL ?? 'https://online.readaheadnow.com').replace(/\/$/, '')
  const title = 'Readahead :: Your way to read anything'
  const text = 'An ebook reader in your browser: EPUB, PDF, MOBI, FB2, comics and Word files. Your books, place and notes stay with you and sync through your own Google Drive.'
  const alt = 'Readahead: your way to read anything, with the library open beside it'
  const meta = (attrs: Record<string, string>) => ({ tag: 'meta', attrs, injectTo: 'head' as const })
  return {
    name: 'readahead-web-preview',
    transformIndexHtml: () => [
      meta({ name: 'description', content: text }),
      meta({ property: 'og:type', content: 'website' }),
      meta({ property: 'og:site_name', content: 'Readahead' }),
      meta({ property: 'og:title', content: title }),
      meta({ property: 'og:description', content: text }),
      meta({ property: 'og:url', content: `${site}/` }),
      meta({ property: 'og:image', content: `${site}/og-image.jpg` }),
      meta({ property: 'og:image:type', content: 'image/jpeg' }),
      meta({ property: 'og:image:width', content: '1200' }),
      meta({ property: 'og:image:height', content: '630' }),
      meta({ property: 'og:image:alt', content: alt }),
      meta({ name: 'twitter:card', content: 'summary_large_image' }),
      meta({ name: 'twitter:title', content: title }),
      meta({ name: 'twitter:description', content: text }),
      meta({ name: 'twitter:image', content: `${site}/og-image.jpg` }),
      meta({ name: 'twitter:image:alt', content: alt }),
    ],
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'og-image.jpg', source: readFileSync(resolve('docs/assets/og-image.jpg')) })
    },
    configureServer(server) {
      server.middlewares.use('/og-image.jpg', (_req, res) => {
        res.setHeader('Content-Type', 'image/jpeg')
        res.end(readFileSync(resolve('docs/assets/og-image.jpg')))
      })
    },
  }
}

// The two pages a plugin of the web version runs in (src/lib/plugins/frame; the desktop app serves its own, see
// src-tauri/src/plugins/serve.rs). The policy that holds a plugin is in the page, as whoever hosts the site may send no
// headers, and it names our script by its hash: the page has no origin, so no address counts as its own. The plugin's
// code comes as blob: links made in the page itself (backend/web/plugins/link.ts).
function pluginPages(): Plugin {
  // A browser takes the hash after making the line ends plain, and Git on Windows may have made them otherwise.
  const file = (name: string) => readFileSync(resolve('src/lib/plugins/frame', name), 'utf8').replaceAll('\r\n', '\n')
  const page = (script: string, style: string, policy: string, types = "'none'") => {
    const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`
    const all = `default-src 'none'; ${policy.replace('OURS', hash)}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'; trusted-types ${types}`
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${all}"><meta http-equiv="x-dns-prefetch-control" content="off"><style>${style}</style></head><body><script type="module">${script}</script></body></html>`
  }
  const pages: Record<string, () => string> = {
    // cage.js narrows frame-src to the one page before it opens a frame.
    'plugin/cage.html': () => page(file('cage.js'), 'html, body, iframe { display: block; width: 100%; height: 100%; margin: 0; border: none; overflow: hidden }', 'script-src OURS; frame-src http: https:'),
    'plugin/frame.html': () => page(file('runtime.js'), file('look.css'), "script-src OURS blob:; worker-src blob:; img-src data: blob:; font-src data: blob:; media-src data: blob:", 'thread'),
  }
  return {
    name: 'readahead-plugin-pages',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const make = pages[(req.url ?? '').split('?')[0]!.slice(1)]
        if (!make) return next()
        res.setHeader('Content-Type', 'text/html')
        res.end(make())
      })
    },
    generateBundle() {
      for (const [fileName, make] of Object.entries(pages)) this.emitFile({ type: 'asset', fileName, source: make() })
    },
  }
}

// The web version's script policy, the same as the apps' (tauri.conf.json): a book's pages are shown in frames that may
// run scripts (foliate-js needs that for events) and share the site's origin, so only this keeps a book's own scripts
// from running there. A page made from a blob, as a book's pages are, takes the policy of the page that made it. Frames
// are the book's own pages (blobs) and the plugin pages above, which are the site's own ('self'): a book cannot put a
// web page of its own on the screen.
function webScriptPolicy(): Plugin {
  return {
    name: 'readahead-web-csp',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'self'; frame-src 'self' blob:" },
        injectTo: 'head-prepend',
      },
    ],
  }
}

// Tauri expects a fixed dev port and must not clear the terminal.
export default defineConfig(({ mode }) => {
  const web = mode === 'web'
  return {
    plugins: [
      svelte(),
      {
        // KaTeX lists each of its fonts three times. Every webview the app runs in reads woff2: the other two are left out.
        name: 'katex-woff2-only',
        enforce: 'pre' as const,
        transform(code: string, id: string) {
          if (!/katex(\.min)?\.css/.test(id)) return
          return code.replace(/,url\([^)]*\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)/g, '')
        },
      },
      ...(web ? [webScriptPolicy(), webPreview(), pluginPages()] : []),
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
    // Each its own, as both servers may run at once and would throw out each other's packages.
    cacheDir: web ? 'node_modules/.vite-web' : 'node_modules/.vite',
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
      watch: { ignored: ['**/src-tauri/**', '**/dist/**', '**/dist-web/**'] },
      // Tauri adds its content policy only to pages it serves itself, so the dev app would run without the part that
      // keeps a plugin's frame from going to a website. This is that part of the one in tauri.conf.json.
      headers: web ? {} : { 'Content-Security-Policy': `object-src 'none'; ${framePolicy}` },
    },
    // The web library runs in a worker (src/lib/backend/web/store), which loads SQLite's WebAssembly: as a module so it
    // can import, and left out of pre-bundling, which would lose where the .wasm file is.
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
    // The web build goes to its own folder: `dist` is what Tauri packs.
    build: { target: 'es2022', outDir: web ? 'dist-web' : 'dist' },
  }
})
