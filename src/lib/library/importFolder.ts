// Importing a folder of books: what was found in it, and the library folder each book goes to. Only the deciding is
// here (scripts/import-folder.test.mjs); looking through the folder is in folderSource.ts, the importing in
// importRun.svelte.ts.

/** A book file in the folder, as the platform found it. */
export interface Found {
  path: string
  name: string
  /** The folders it is in, from the picked one down (without that one). */
  dirs: string[]
  size: number
}

export interface FoundFolder {
  /** What the folder is opened by again; '' when it cannot be. */
  root: string
  /** '' when it has none, as for several things dropped together. */
  name: string
  files: Found[]
  /** There was more than is looked at. */
  more: boolean
}

/** Its folders as they are, only the first level of them, or none. */
export type Structure = 'keep' | 'top' | 'flat'

export interface Options {
  structure: Structure
  /** Everything in one folder named as the imported one. */
  wrap: boolean
  /** The kinds of files left out. */
  without: Kind[]
}

/** File types people think of as one. */
export const KINDS = {
  epub: ['epub'],
  kindle: ['mobi', 'azw3', 'azw'],
  fb2: ['fb2', 'fbz'],
  pdf: ['pdf'],
  djvu: ['djvu', 'djv'],
  comics: ['cbz', 'cbr', 'cb7'],
  text: ['txt', 'md', 'markdown'],
  office: ['docx', 'rtf', 'pptx', 'xlsx', 'csv'],
} as const
export type Kind = keyof typeof KINDS

export function kindOf(name: string): Kind | null {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return (Object.keys(KINDS) as Kind[]).find((k) => (KINDS[k] as readonly string[]).includes(ext)) ?? null
}

/** The kinds there are, with how many of each. */
export function kindsIn(files: Found[]): { kind: Kind; count: number }[] {
  const counts = new Map<Kind, number>()
  for (const f of files) {
    const kind = kindOf(f.name)
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return (Object.keys(KINDS) as Kind[]).flatMap((kind) => (counts.has(kind) ? [{ kind, count: counts.get(kind)! }] : []))
}

/** Beside books, text and office files are mostly something else (a readme, a spreadsheet): left out to begin with. */
export function leftOut(files: Found[]): Kind[] {
  const others: Kind[] = ['text', 'office']
  const kinds = kindsIn(files).map((k) => k.kind)
  return kinds.some((k) => !others.includes(k)) ? others : []
}

export const chosen = (files: Found[], options: Options) =>
  files.filter((f) => {
    const kind = kindOf(f.name)
    return !!kind && !options.without.includes(kind)
  })

/** The longest folder name Rust accepts (organize.rs). */
const MAX_NAME = 60
const cleanName = (name: string) => [...name.normalize('NFC').replace(/\s+/g, ' ').trim()].slice(0, MAX_NAME).join('').trim()

/** The library folders a book goes in, outermost first. `levels`: how many may be made below where the import goes. */
export function placeOf(file: Found, folder: FoundFolder, options: Options, levels: number): string[] {
  const dirs = options.structure === 'keep' ? file.dirs : options.structure === 'top' ? file.dirs.slice(0, 1) : []
  const names = [...(options.wrap ? [folder.name] : []), ...dirs].map(cleanName).filter(Boolean)
  // Books further down than the library's folders go are put in the last one that fits.
  return names.slice(0, levels)
}

/** Whether some books are further down than the library's folders go. */
export const tooDeep = (files: Found[], folder: FoundFolder, options: Options, levels: number) =>
  files.some((f) => placeOf(f, folder, options, Infinity).length > levels)

export interface Branch {
  name: string
  depth: number
  /** The books right in it. */
  count: number
}

/** The folders there will be, in tree order, and how many books are in none. */
export function outline(files: Found[], folder: FoundFolder, options: Options, levels: number): { loose: number; folders: Branch[] } {
  interface Node { name: string; count: number; inside: Map<string, Node> }
  const top: Node = { name: '', count: 0, inside: new Map() }
  for (const f of files) {
    let at = top
    for (const name of placeOf(f, folder, options, levels)) {
      const key = name.toLowerCase()
      if (!at.inside.has(key)) at.inside.set(key, { name, count: 0, inside: new Map() })
      at = at.inside.get(key)!
    }
    at.count++
  }
  const list = (node: Node, depth: number): Branch[] =>
    [...node.inside.values()]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .flatMap((n) => [{ name: n.name, depth, count: n.count }, ...list(n, depth + 1)])
  return { loose: top.count, folders: list(top, 0) }
}

interface LibraryFolder {
  id: string
  name: string
  parentId: string | null
}

/**
 * Finds the library folder for a path of names below `into`, making the ones that are not there. A folder that is there
 * already, in any mix of capitals, is used again.
 */
export function folderMaker(folders: LibraryFolder[], into: string | null, create: (name: string, parentId: string | null) => Promise<LibraryFolder>) {
  const known = new Map(folders.map((f) => [`${f.parentId ?? ''}/${f.name.toLowerCase()}`, f.id]))
  return async (names: string[]): Promise<string | null> => {
    let at = into
    for (const name of names) {
      const key = `${at ?? ''}/${name.toLowerCase()}`
      if (!known.has(key)) known.set(key, (await create(name, at)).id)
      at = known.get(key)!
    }
    return at
  }
}

/** Several things dropped together, as one folder without a name. */
export function together(folders: FoundFolder[], loose: Found[]): FoundFolder {
  if (folders.length === 1 && !loose.length) return folders[0]!
  return {
    root: '',
    name: '',
    more: folders.some((f) => f.more),
    files: [...loose, ...folders.flatMap((f) => f.files.map((x) => ({ ...x, dirs: [f.name, ...x.dirs] })))],
  }
}

/** A short mark for a file, by which it is known when the folder is looked through again. */
export function markOf(f: Found): string {
  // FNV-1a, in two halves that differ in where they start.
  const hash = (seed: number) => [...`${f.path}\n${f.size}`].reduce((h, c) => Math.imul(h ^ c.codePointAt(0)!, 16777619), seed) >>> 0
  return hash(0x811c9dc5).toString(36) + hash(0x01000193).toString(36)
}
