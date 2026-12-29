// Checks that an Android package (.apk or .aab) runs on phones with memory pages of 16 KB, which Google Play asks for:
// every 64-bit library in it has its segments on 16 KB boundaries (src-tauri/build.rs), and lies on one in an APK, where
// Android maps it from the package itself.
//
//   node scripts/check-16kb.mjs <file.apk | file.aab>
//
// https://developer.android.com/guide/practices/page-sizes
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

const PAGE = 16384
const LIBRARY = /(^|\/)lib\/(arm64-v8a|x86_64)\/[^/]+\.so$/

/** The files in a zip: their names, whether they are compressed, where they begin, and what is in them. */
function* filesOf(zip) {
  let end = zip.length - 22
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('This is not a zip file')
  let at = zip.readUInt32LE(end + 16)
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const [method, size, name, extra, comment, header] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)]
    const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28)
    yield {
      name: zip.toString('utf8', at + 46, at + 46 + name),
      compressed: method !== 0,
      start,
      read: () => (method ? inflateRawSync(zip.subarray(start, start + size)) : zip.subarray(start, start + size)),
    }
    at += 46 + name + extra + comment
  }
}

/** The least alignment of the segments a 64-bit library is loaded in. */
export function alignmentOf(elf) {
  if (elf.readUInt32BE(0) !== 0x7f454c46 || elf[4] !== 2) throw new Error('This is not a 64-bit library')
  const [table, size, count] = [Number(elf.readBigUInt64LE(32)), elf.readUInt16LE(54), elf.readUInt16LE(56)]
  const segments = Array.from({ length: count }, (_, i) => table + i * size).filter((at) => elf.readUInt32LE(at) === 1)
  return Math.min(...segments.map((at) => Number(elf.readBigUInt64LE(at + 48))))
}

/** What is wrong with the package, and the libraries that were looked at. */
export function check(zip) {
  const libraries = []
  const problems = []
  for (const file of filesOf(zip)) {
    if (!LIBRARY.test(file.name)) continue
    const alignment = alignmentOf(file.read())
    libraries.push(`${file.name}: ${alignment / 1024} KB`)
    if (alignment % PAGE) problems.push(`${file.name} is built for pages of ${alignment / 1024} KB`)
    // A bundle is only what Google Play makes the APKs from.
    if (!file.compressed && !file.name.startsWith('base/') && file.start % PAGE) problems.push(`${file.name} does not begin on a 16 KB boundary in the package`)
  }
  if (!libraries.length) problems.push('There is no 64-bit library in it')
  return { libraries, problems }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2]
  if (!path) throw new Error('Which file? node scripts/check-16kb.mjs <file.apk | file.aab>')
  const { libraries, problems } = check(readFileSync(path))
  for (const line of libraries) console.log(line)
  for (const line of problems) console.error(`::error::${line}`)
  if (problems.length) process.exit(1)
  console.log('Ready for pages of 16 KB.')
}
