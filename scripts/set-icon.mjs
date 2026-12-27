// Set the app's icon everywhere from one SVG (npm run icon: the black logo, icon-bw.svg; or give another SVG):
// Regenerates the Tauri icon set, the Android launcher icon (scripts/android-icon.mjs), the favicon, the
// websites' logo and the one inside the app (the same drawing, without the margin), and touches build.rs so the Windows
// executable picks up the new icon resource. Readahead Dev gets the same icon in orange.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const svg = process.argv[2] ?? 'icon-bw.svg'
execFileSync('npx', ['tauri', 'icon', svg], { stdio: 'inherit', shell: true })
execFileSync('node', ['scripts/android-icon.mjs', svg], { stdio: 'inherit' })
copyFileSync(svg, 'public/favicon.svg')
copyFileSync(svg, 'website/public/logo.svg')
const drawing = readFileSync(svg, 'utf8')
writeFileSync('src/assets/logo.svg', drawing.replace('viewBox="0 0 512 512"', 'viewBox="21 21 470 470"'))

const work = mkdtempSync(join(tmpdir(), 'dev-icon-'))
try {
  const dev = join(work, 'dev.svg')
  writeFileSync(dev, drawing.replaceAll('#0f0f0f', '#ee6704').replaceAll('#494948', '#fea758'))
  execFileSync('npx', ['tauri', 'icon', dev, '-o', work], { stdio: 'ignore', shell: true })
  for (const name of ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.png', 'icon.ico']) copyFileSync(join(work, name), join('src-tauri/icons/dev', name))
  execFileSync('node', ['scripts/android-icon.mjs', dev, '--dev'], { stdio: 'inherit' })
} finally {
  rmSync(work, { recursive: true, force: true })
}
const now = new Date()
utimesSync('src-tauri/build.rs', now, now)
console.log(`Icon set from ${svg}`)
