// The Android launcher icon: the logo whole, with a margin, on a white rounded tile.
//   node scripts/android-icon.mjs [logo.svg] [--dev]     (npm run icon runs it after `tauri icon`)
// With --dev it makes only the launcher icon, for the debug build (Readahead Dev).
// Without an argument it uses the logo the app has now (public/favicon.svg, which npm run icon sets).
// `tauri icon` scales the logo to the full adaptive-icon canvas, so the launcher's mask cuts its edges off, and leaves
// the older icons transparent. This draws the three icons as SVGs and has `tauri icon` render them at each density:
//   ic_launcher_foreground  adaptive icon (Android 8+): the logo inside the 66 dp circle that no mask ever cuts,
//                           over the white background colour in values/ic_launcher_background.xml
//   ic_launcher             Android 7: the logo on a white rounded square
//   ic_launcher_round       Android 7, launchers that want a round icon: the logo on a white circle
// and, for each other icon to choose from (src/lib/appIcon/art.ts), ic_icon_<name> and its adaptive icon.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { art } from '../src/lib/appIcon/art.ts'

const source = readFileSync(process.argv[2] ?? 'public/favicon.svg', 'utf8')
// The logo's own drawing, without its <svg> element and title, to place inside another canvas.
const inner = source.slice(source.indexOf('>', source.indexOf('<svg')) + 1, source.lastIndexOf('</svg>')).replace(/<title>.*?<\/title>/s, '')
/** How wide the logo is on its 512 canvas (the open pages and their light edge). */
const LOGO_WIDTH = 458 / 512

/** An icon `size` units square: `tile` (an SVG shape, or nothing) and the logo `width` units wide, centred. */
function icon(size, width, tile = '') {
  const canvas = width / LOGO_WIDTH
  const at = (size - canvas) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
${tile}<svg x="${at}" y="${at}" width="${canvas}" height="${canvas}" viewBox="0 0 512 512">${inner}</svg>
</svg>
`
}

const icons = {
  // 108 dp canvas, 72 dp of it visible: 50 dp of logo leaves about 11 dp of white on each side.
  ic_launcher_foreground: { dp: 108, svg: icon(108, 50) },
  ic_launcher: { dp: 48, svg: icon(48, 30, '<rect x="2" y="2" width="44" height="44" rx="10" fill="#fff"/>\n') },
  ic_launcher_round: { dp: 48, svg: icon(48, 28, '<circle cx="24" cy="24" r="22" fill="#fff"/>\n') },
}
// The others to choose from in Settings → App icon. 'rounded' is left out: the usual icon is that on Android.
const minimal = readFileSync('icon-notification.svg', 'utf8')
const dev = process.argv.includes('--dev')
const others = (dev ? [] : ['mono', 'minimal', 'red']).map((name) => {
  const { background, drawing, viewBox, canvas } = art(name, source, minimal)
  // As wide as the logo is in the usual icon, and for Android 7 the same part of a 44 dp tile.
  const on = (size, tile, shape) => {
    const width = tile * canvas
    const at = (size - width) / 2
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
${shape}<svg x="${at}" y="${at}" width="${width}" height="${width}" viewBox="${viewBox}">${drawing}</svg>
</svg>
`
  }
  icons[`ic_icon_${name}_foreground`] = { dp: 108, svg: on(108, 72, '') }
  icons[`ic_icon_${name}`] = { dp: 48, svg: on(48, 44, `<rect x="2" y="2" width="44" height="44" rx="10" fill="${background}"/>\n`) }
  return { name, background }
})
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
const targets = dev ? ['src-tauri/gen/android/app/src/debug/res'] : ['src-tauri/icons/android', 'src-tauri/gen/android/app/src/main/res']

const work = mkdtempSync(join(tmpdir(), 'android-icon-'))
try {
  for (const [name, { dp, svg }] of Object.entries(icons)) {
    const file = join(work, `${name}.svg`)
    writeFileSync(file, svg)
    const sizes = Object.values(densities).map((x) => dp * x)
    const out = join(work, name)
    execFileSync('npx', ['tauri', 'icon', file, '-o', out, ...sizes.flatMap((s) => ['-p', String(s)])], { stdio: 'ignore', shell: true })
    for (const [density, x] of Object.entries(densities)) {
      for (const target of targets) {
        const dir = join(target, `mipmap-${density}`)
        mkdirSync(dir, { recursive: true })
        copyFileSync(join(out, `${dp * x}x${dp * x}.png`), join(dir, `${name}.png`))
      }
    }
  }
  // The debug build takes these from the main one.
  for (const target of dev ? [] : targets) {
    mkdirSync(join(target, 'values'), { recursive: true })
    mkdirSync(join(target, 'mipmap-anydpi-v26'), { recursive: true })
    for (const { name, background } of others) {
      writeFileSync(
        join(target, 'values', `ic_icon_${name}.xml`),
        `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_icon_${name}_background">${background}</color>\n</resources>\n`,
      )
      writeFileSync(
        join(target, 'mipmap-anydpi-v26', `ic_icon_${name}.xml`),
        `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <foreground android:drawable="@mipmap/ic_icon_${name}_foreground"/>
  <background android:drawable="@color/ic_icon_${name}_background"/>
</adaptive-icon>
`,
      )
    }
    writeFileSync(
      join(target, 'values', 'ic_launcher_background.xml'),
      '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n',
    )
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
console.log('Android launcher icon: logo on a white rounded tile')
