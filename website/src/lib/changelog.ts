// "What's new", read from the app's CHANGELOG.md when the site is built, so a release needs no change here. The site
// is rebuilt when CHANGELOG.md changes (.github/workflows/pages.yml).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export type Version = { version: string; date?: string; groups: { title: string; items: string[] }[] }

/** Released versions, newest first. "Unreleased" is left out. */
export function versions(): Version[] {
  const markdown = readFileSync(resolve(process.cwd(), '../CHANGELOG.md'), 'utf-8')
  const out: Version[] = []
  let groups: Version['groups'] | null = null
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      const found = /^## (\d+\.\d+\.\d+)(?:\s+\S+\s+(\d{4}-\d{2}-\d{2}))?/.exec(line)
      groups = found ? [] : null
      if (found) out.push({ version: found[1], date: found[2], groups: groups! })
    } else if (!groups) continue
    else if (line.startsWith('### ')) groups.push({ title: line.slice(4).trim(), items: [] })
    else if (line.startsWith('- ')) groups.at(-1)?.items.push(line.slice(2))
    else if (/^\s+\S/.test(line) && groups.at(-1)?.items.length) {
      const items = groups.at(-1)!.items
      items.push(`${items.pop()} ${line.trim()}`)
    }
  }
  return out
}

/** The first sentence, without Markdown's marks. */
export const short = (item: string) => item.replace(/\*\*|`/g, '').split(/(?<=\.)\s+(?=\p{Lu})/u)[0]

export const day = (iso: string | undefined, lang: string) =>
  iso
    ? new Date(`${iso}T00:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-GB' : lang, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : ''
