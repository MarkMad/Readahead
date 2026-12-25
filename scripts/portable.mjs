// Packs the portable app for Windows, a ZIP to unpack and run (src-tauri/src/portable.rs), from the app built last:
//
//   npm run tauri build && node scripts/portable.mjs
//
//   --exe <file>       another app than target/release/readahead.exe
//   --check            then unpack it into a new folder, start it, and see that everything it keeps is in there
//
// It is the app the installers have in them. Being named "portable" is what makes it keep its data beside itself.
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (process.platform !== 'win32') fail('The portable app is for Windows, and is packed there.')

const args = process.argv.slice(2)
const root = resolve(import.meta.dirname, '..')
const version = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8')).version
const exe = args.includes('--exe') ? resolve(args[args.indexOf('--exe') + 1]) : join(root, 'src-tauri/target/release/readahead.exe')
if (!existsSync(exe)) fail(`No ${exe}: build the app first.`)

const APP = 'Readahead-portable.exe'
const out = join(root, 'src-tauri/target/release/bundle/portable')
// The name is also in src-tauri/src/updater.rs, which sends the portable app to the next version's.
const zip = join(out, `Readahead_${version}_x64-portable.zip`)
// Windows' own: the one in Git Bash makes no ZIP files.
const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/tar.exe')

const README = `Readahead ${version}, portable
${'='.repeat(20 + version.length)}

Unpack the whole ZIP file first, then start ${APP}.

Your books, notes and settings are kept in the folder "Data", beside the app, and nothing is installed. To move
Readahead to another place or another computer, close it and move the whole folder.

To update: close Readahead, unpack the new ZIP file over this folder, and let it replace the files. Your "Data" folder
stays as it is.

If you sync your books, the sign-in is kept in "Data" too, so that it moves with the app. Whoever has the folder can
use it: keep it as safe as you would a password.

It needs Windows 10 or 11, 64-bit, with Microsoft Edge WebView2, which nearly every computer has already.

https://github.com/TimurCravtov/Readahead
`

const stage = join(out, 'Readahead')
rmSync(out, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
copyFileSync(exe, join(stage, APP))
copyFileSync(join(root, 'LICENSE'), join(stage, 'LICENSE.txt'))
writeFileSync(join(stage, 'README.txt'), README.replace(/\n/g, '\r\n'))
execFileSync(tar, ['-a', '-c', '-f', zip, '-C', out, 'Readahead'], { stdio: 'inherit' })
rmSync(stage, { recursive: true })
console.log(`✓ ${zip} (${Math.round(statSync(zip).size / 1048576)} MB)`)

if (args.includes('--check')) await check()

/** Unpack it, start it, and see that it keeps everything in its folder and nothing where installed apps do. */
async function check() {
  // Not in the temporary folder: the app does not start from there. The brackets are there to be a nuisance.
  const dir = join(root, 'src-tauri/target', `portable-check-${process.pid}`)
  const home = join(dir, '[My apps]')
  mkdirSync(home, { recursive: true })
  execFileSync(tar, ['-x', '-f', zip, '-C', home])
  const elsewhere = [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean)
  const traces = () => elsewhere.flatMap((d) => readdirSync(d).filter((n) => /readahead/i.test(n)).map((n) => join(d, n)))
  const before = traces()
  const data = join(home, 'Readahead/Data')
  const wanted = ['library.db', 'covers', 'EBWebView'].map((n) => join(data, n))

  const app = spawn(join(home, 'Readahead', APP), { stdio: 'inherit' })
  let ended = null
  app.on('exit', (code) => (ended = code ?? 'killed'))
  const until = Date.now() + 60_000
  while (ended === null && Date.now() < until && !wanted.every((p) => existsSync(p))) await sleep(500)
  // Long enough for a page that breaks right after it opens.
  if (ended === null) await sleep(5000)
  const problems = []
  if (ended !== null) problems.push(`the app stopped right after starting (${ended})`)
  for (const p of wanted) if (!existsSync(p)) problems.push(`there is no ${p}`)
  for (const p of traces().filter((p) => !before.includes(p))) problems.push(`it made ${p}`)
  if (ended === null) execFileSync('taskkill', ['/pid', String(app.pid), '/t', '/f'], { stdio: 'ignore' })
  await remove(dir)
  if (problems.length) fail(problems.join('\n✗ '))
  console.log('✓ It starts, and keeps everything in its folder')
}

/** The web view lets go of its files a moment after the app is gone. What is still held then is only left there. */
async function remove(dir) {
  for (let tries = 0; tries < 20; tries++) {
    await sleep(500)
    try {
      return rmSync(dir, { recursive: true, force: true })
    } catch {}
  }
  console.warn(`Could not remove ${dir}`)
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}
