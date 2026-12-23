// Makes the Xcode project for the iPhone and iPad app (on a Mac, with Xcode):
//
//   node scripts/ios-project.mjs
//
// The project (src-tauri/gen/apple) is not in the repository: `tauri ios init` makes it from tauri.conf.json,
// tauri.ios.conf.json and Info.ios.plist, so what the app needs is set there. This also gives it the app's icon.
import { spawnSync } from 'node:child_process'
import { copyFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))

const project = 'src-tauri/gen/apple'
rmSync(project, { recursive: true, force: true })
const made = spawnSync('npx', ['tauri', 'ios', 'init', '--ci'], { stdio: 'inherit' })
if (made.status !== 0) process.exit(made.status ?? 1)

const icons = 'src-tauri/icons/ios'
for (const name of readdirSync(icons)) copyFileSync(join(icons, name), join(project, 'Assets.xcassets/AppIcon.appiconset', name))
console.log(`Made ${project} with the app's icon.`)
