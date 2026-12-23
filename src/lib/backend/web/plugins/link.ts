// The web version has no address to serve a plugin's files from: its frame has no origin, and a page cannot answer for
// one. So the frame is handed the code, and makes a `blob:` link of each file. Such a link is only known once it is
// made, so the files are put in order, each after those it loads, with the places marked where a link has to go.

import { parser } from '@lezer/javascript'
import type { Files } from './package'

/** The code of one file, cut where it names another of the plugin's. */
export interface Module {
  path: string
  pieces: (string | { file: string })[]
}

export interface Code {
  modules: Module[]
  /** Everything that is not code, by its path. */
  assets: Record<string, Uint8Array>
}

/** Where `code` names a module to load: `import … from`, `export … from`, `import '…'` and `import('…')`. */
function named(code: string): { from: number; to: number; name: string }[] {
  const out: { from: number; to: number; name: string }[] = []
  parser.parse(code).iterate({
    enter({ node, name }) {
      if (name !== 'ImportDeclaration' && name !== 'ExportDeclaration' && name !== 'DynamicImport') return
      const text = node.getChild('String')
      // `export default 'text'` names nothing.
      if (!text || (name === 'ExportDeclaration' && !node.getChild('from'))) return
      out.push({ from: text.from, to: text.to, name: code.slice(text.from + 1, text.to - 1) })
    },
  })
  return out
}

/** The files `code` starts on a thread of their own: `api.thread('path.js')`. */
function threadsIn(code: string): string[] {
  const out: string[] = []
  parser.parse(code).iterate({
    enter({ node, name }) {
      if (name !== 'CallExpression') return
      const called = node.getChild('MemberExpression')?.getChild('PropertyName')
      const path = node.getChild('ArgList')?.getChild('String')
      if (called && path && code.slice(called.from, called.to) === 'thread') out.push(code.slice(path.from + 1, path.to - 1))
    },
  })
  return out
}

function resolve(from: string, name: string): string {
  if (!/^\.\.?\//.test(name)) throw `${from} loads "${name}", which is not one of the plugin's files: those start with ./`
  const parts = from.split('/').slice(0, -1)
  for (const part of name.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export function link(files: Files): Code {
  const modules: Module[] = []
  const done = new Set<string>()
  const threads = new Set<string>()
  const visit = (path: string, by: string[]) => {
    if (done.has(path)) return
    if (by.includes(path)) throw `${[...by.slice(by.indexOf(path)), path].join(' loads ')}: files that load each other do not work in the web version`
    const content = files.get(path)
    if (!content) throw `${by.at(-1) ?? 'api.thread'} loads ${path}, which is not there`
    const code = new TextDecoder().decode(content)
    for (const path of threadsIn(code)) threads.add(path)
    const pieces: Module['pieces'] = []
    let at = 0
    for (const n of named(code)) {
      const file = resolve(path, n.name)
      visit(file, [...by, path])
      pieces.push(code.slice(at, n.from), { file })
      at = n.to
    }
    pieces.push(code.slice(at))
    done.add(path)
    modules.push({ path, pieces })
  }
  visit('main.js', [])
  // Nothing loads them, and one may start another.
  for (const path of threads) visit(path, [])
  return { modules, assets: Object.fromEntries([...files].filter(([path]) => !/\.m?js$/.test(path) && path !== 'manifest.json')) }
}
