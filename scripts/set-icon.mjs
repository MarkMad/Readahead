// Set the app's icon everywhere from one SVG (npm run icon: the black logo, icon-bw.svg; or give another SVG):
// Regenerates the Tauri icon set, the Android launcher icon (scripts/android-icon.mjs) and the favicon, and
// touches build.rs so the Windows executable picks up the new icon resource. The logo inside the app is its own file,
// src/assets/logo.svg.
import { execFileSync } from 'node:child_process'
import { copyFileSync, utimesSync } from 'node:fs'

const svg = process.argv[2] ?? 'icon-bw.svg'
execFileSync('npx', ['tauri', 'icon', svg], { stdio: 'inherit', shell: true })
execFileSync('node', ['scripts/android-icon.mjs', svg], { stdio: 'inherit' })
copyFileSync(svg, 'public/favicon.svg')
const now = new Date()
utimesSync('src-tauri/build.rs', now, now)
console.log(`Icon set from ${svg}`)
