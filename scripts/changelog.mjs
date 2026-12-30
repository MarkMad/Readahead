// CHANGELOG.md for the release script and the Release workflow (the app reads the same file: src/lib/updates/changelog.ts).
//
//   node scripts/changelog.mjs notes 0.3.0   that version's notes (v0.3.0 works too)
//   node scripts/changelog.mjs recent 10     the newest 10 versions, with their headings (latest.json carries these, so
//                                            the app can show everything since the version it has)
//   node scripts/changelog.mjs play 0.3.0    that version's notes trimmed to Google Play's 500-character limit
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const FILE = fileURLToPath(new URL('../CHANGELOG.md', import.meta.url))

/**
 * The file's `## ` sections in order: the heading's text, its version and date (null for Unreleased), and the text
 * under it.
 */
export function sections(md) {
  const out = []
  let current = null
  for (const line of md.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^## +(.+?)\s*$/.exec(line)
    if (heading) {
      const v = /^\[?v?(\d+\.\d+\.\d+)\]?(?:\s+[—–-]\s+(\S+))?/.exec(heading[1])
      current = { title: heading[1], version: v?.[1] ?? null, date: v?.[2] ?? null, lines: [] }
      out.push(current)
    } else if (current) current.lines.push(line)
  }
  return out.map(({ lines, ...s }) => ({ ...s, body: lines.join('\n').trim() }))
}

/** The notes of one version. */
export function notes(md, version) {
  const v = version.replace(/^v/, '')
  const found = sections(md).find((s) => s.version === v)
  if (!found?.body) throw new Error(`CHANGELOG.md has no notes for ${v}`)
  return found.body
}

/** The newest `count` versions, each under its `## ` heading. */
export function recent(md, count) {
  return sections(md)
    .filter((s) => s.version && s.body)
    .slice(0, count)
    .map((s) => `## ${s.title}\n\n${s.body}`)
    .join('\n\n')
}

function plainText(s) {
  return s
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function firstSentence(s) {
  const m = /^.+?[.!?](?=\s+[A-Z0-9"“'(]|$)/.exec(s)
  return m ? m[0].trim() : s
}

function parseBullets(body) {
  const items = []
  let group = ''
  let current = null
  for (const line of body.split('\n')) {
    const h = /^###\s+(.+?)\s*$/.exec(line)
    if (h) {
      group = h[1].toLowerCase()
      current = null
      continue
    }
    const b = /^-\s+(.*)$/.exec(line)
    if (b) {
      current = { group, text: b[1].trim() }
      items.push(current)
    } else if (current && /^\s+\S/.test(line)) {
      current.text += ' ' + line.trim()
    } else {
      current = null
    }
  }
  return items.map(({ group, text }) => {
    const clean = plainText(text)
    return group === 'fixed' && !/^fixed[:\s]/i.test(clean) ? `Fixed: ${clean}` : clean
  })
}

function packBullets(bullets, limit) {
  const tail = "• More in What's new in the app"
  const kept = []
  let len = 0
  for (let i = 0; i < bullets.length; i++) {
    const line = `• ${bullets[i]}`
    const sep = kept.length ? 1 : 0
    const remaining = bullets.length - 1 - i
    const reserve = remaining > 0 ? 1 + tail.length : 0
    if (len + sep + line.length + reserve <= limit) {
      kept.push(line)
      len += sep + line.length
    } else {
      if (kept.length && len + 1 + tail.length <= limit) kept.push(tail)
      break
    }
  }
  if (!kept.length && bullets.length) {
    const line = `• ${bullets[0]}`
    const cut = line.slice(0, limit - 1).replace(/\s+\S*$/, '')
    kept.push(`${cut || line.slice(0, limit - 1)}…`)
  }
  return kept.join('\n')
}

/**
 * One version's notes formatted for Google Play's release notes box (plain bullets, at most `limit` characters).
 * Keeps full bullets when the whole version fits; otherwise trims each bullet to its first sentence so more changes fit.
 */
export function playNotes(md, version, limit = 500) {
  const bullets = parseBullets(notes(md, version))
  if (!bullets.length) throw new Error(`CHANGELOG.md has no bullet items for ${version}`)
  const full = bullets.map((b) => `• ${b}`).join('\n')
  if (full.length <= limit) return full
  return packBullets(bullets.map(firstSentence), limit)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, arg] = process.argv.slice(2)
  try {
    const md = readFileSync(FILE, 'utf8')
    if (what === 'notes' && arg) console.log(notes(md, arg))
    else if (what === 'recent') console.log(recent(md, Number(arg) || 10))
    else if (what === 'play' && arg) process.stdout.write(playNotes(md, arg))
    else throw new Error('usage: node scripts/changelog.mjs notes <version> | recent [count] | play <version>')
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
