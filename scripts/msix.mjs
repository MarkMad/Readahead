// Builds the Microsoft Store package (MSIX), unsigned: the Store signs it. See "Microsoft Store" in docs/updates.md.
//
//   npm run msix                       the Store package, as scripts/msix/identity.json names it in Partner Center
//   npm run msix -- --test --install   a test package of its own (its own name, library and orange icon), installed
//                                      on this computer from its folder; needs Windows' Developer Mode
//   --no-build                         package the app built last instead of building it again
//
// The app is built without updates (VITE_READAHEAD_STORE=microsoft): the Store updates it. Needs the Windows SDK
// (makeappx, makepri) and Python with Pillow (the images: scripts/msix/assets.py).
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const test = args.includes('--test')
const build = !args.includes('--no-build')
const install = args.includes('--install')
if (install && !test) fail('Only a --test package is installed from here: the Store one comes from the Store.')

const root = resolve(import.meta.dirname, '..')
const tauri = (p) => join(root, 'src-tauri', p)
const version = JSON.parse(readFileSync(tauri('tauri.conf.json'), 'utf8')).version

// The test package is another app to Windows and to Readahead (its own identifier, so its own library and a single
// instance of its own): installing it touches neither the Store app nor the others on this computer.
const TEST = {
  name: 'Readahead.StoreTest',
  publisher: 'CN=Readahead Test',
  publisherName: 'Readahead (test)',
  displayName: 'Readahead Store Test',
  identifier: 'dev.readahead.app.storetest',
  icon: tauri('icons/dev/icon.png'),
}
const id = test
  ? TEST
  : { ...JSON.parse(readFileSync(join(root, 'scripts/msix/identity.json'), 'utf8')), displayName: 'Readahead', icon: tauri('icons/icon.png') }
if (!id.name || !/^CN=/.test(id.publisher ?? '') || !id.publisherName) {
  fail(
    'Fill in scripts/msix/identity.json from Partner Center (the app > Product management > Product identity):\n' +
      '  name: Package/Identity/Name, publisher: Package/Identity/Publisher (CN=…),\n' +
      '  publisherName: Package/Properties/PublisherDisplayName',
  )
}

const out = tauri('target/msix')
const stage = join(out, test ? 'test' : 'store')
const file = join(out, `${test ? 'ReadaheadStoreTest' : 'Readahead'}_${version}.0_x64.msix`)

if (build) {
  const config = ['--config', tauri('tauri.dev.conf.json')]
  if (test) {
    mkdirSync(out, { recursive: true })
    const own = join(out, 'test.conf.json')
    writeFileSync(own, JSON.stringify({ identifier: TEST.identifier, productName: TEST.displayName }))
    config.push('--config', own)
  }
  run('npx', ['tauri', 'build', '--no-bundle', ...(test ? config : [])], {
    shell: true,
    env: { ...process.env, VITE_READAHEAD_STORE: 'microsoft' },
  })
}
const exe = tauri('target/release/readahead.exe')
if (!existsSync(exe)) fail(`No ${exe}: build it first (leave out --no-bundle).`)

console.log(`\n▸ Packing ${id.displayName} ${version}`)
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
copyFileSync(exe, join(stage, 'readahead.exe'))
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const fields = {
  IDENTITY_NAME: id.name,
  PUBLISHER: id.publisher,
  PUBLISHER_NAME: id.publisherName,
  DISPLAY_NAME: id.displayName,
  VERSION: `${version}.0`, // the Store wants the fourth number 0
}
const manifest = readFileSync(join(root, 'scripts/msix/AppxManifest.xml'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => {
  if (!(k in fields)) fail(`AppxManifest.xml asks for {{${k}}}, which msix.mjs doesn't fill`)
  return xml(fields[k])
})
writeFileSync(join(stage, 'AppxManifest.xml'), manifest)
run('python', [join(root, 'scripts/msix/assets.py'), id.icon, join(stage, 'Assets')])

// resources.pri: which of the images Windows takes for each size and scale.
const sdk = windowsSdk()
const priConfig = join(out, 'priconfig.xml')
run(join(sdk, 'makepri.exe'), ['createconfig', '/cf', priConfig, '/dq', 'en-US', '/pv', '10.0.0', '/o'], { quiet: true })
run(join(sdk, 'makepri.exe'), ['new', '/pr', stage, '/cf', priConfig, '/mn', join(stage, 'AppxManifest.xml'), '/of', join(stage, 'resources.pri'), '/o'], { quiet: true })
run(join(sdk, 'makeappx.exe'), ['pack', '/d', stage, '/p', file, '/o'], { quiet: true })
console.log(`✓ ${file}`)

if (install) {
  console.log('\n▸ Installing it from its folder')
  run('powershell', ['-NoProfile', '-Command', `Add-AppxPackage -Register '${join(stage, 'AppxManifest.xml')}' -ForceApplicationShutdown`])
  const family = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-AppxPackage -Name '${id.name}').PackageFamilyName`], { encoding: 'utf8' }).trim()
  console.log(`✓ Installed. Start it from Start ("${id.displayName}") or: explorer shell:AppsFolder\\${family}!Readahead`)
}

function windowsSdk() {
  const bin = 'C:/Program Files (x86)/Windows Kits/10/bin'
  const versions = existsSync(bin) ? readdirSync(bin).filter((v) => /^10\.\d+\.\d+\.\d+$/.test(v)) : []
  const byNumber = (a, b) => a.split('.').map(Number).reduce((d, n, i) => d || n - Number(b.split('.')[i]), 0)
  const found = versions.sort(byNumber).reverse().map((v) => join(bin, v, 'x64')).find((d) => existsSync(join(d, 'makeappx.exe')))
  if (!found) fail('No Windows SDK (makeappx.exe) under ' + bin)
  return found
}

function run(cmd, argv, { quiet = false, ...options } = {}) {
  try {
    execFileSync(cmd, argv, { cwd: root, stdio: quiet ? 'pipe' : 'inherit', ...options })
  } catch (e) {
    if (quiet) process.stderr.write(`${e.stdout ?? ''}${e.stderr ?? ''}`)
    fail(`${cmd.split(/[\\/]/).pop()} failed`)
  }
}

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}
