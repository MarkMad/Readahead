import { t } from '../i18n'
import { fontFacts, type FontFacts } from './fontFile'
import { FONTS, settings, updateSettings, type FontName } from './settings.svelte'

// Fonts the reader added from files. The files are kept in the browser's database (IndexedDB) beside the settings, on this
// device only, and each family is one more font in the list.

interface Kept extends FontFacts {
  /** Family, weight and style: the same one added again takes the place of the old one. */
  id: string
  file: Blob
}

export interface OwnFont {
  id: FontName
  label: string
  stack: string
  /** The @font-face rules, for the app's page and for the book's. */
  css: string
  /** Whether the bold and the slanted letters have files too, or the browser imitates them. */
  whole: boolean
}

const MOST_BYTES = 40 * 1024 * 1024
const own = $state<{ fonts: OwnFont[] }>({ fonts: [] })
export const ownFonts = () => own.fonts

/** The font a setting names, the reader's own ones included. Undefined while they are being read, and for one that is gone. */
export const fontOf = (id: FontName): { stack: string | null; bundled?: string; css?: string } | undefined =>
  FONTS.find((f) => f.id === id) ?? own.fonts.find((f) => f.id === id)

const done = <T>(r: IDBRequest<T>) => new Promise<T>((yes, no) => ((r.onsuccess = () => yes(r.result)), (r.onerror = () => no(r.error))))
let db: Promise<IDBDatabase> | null = null
function files(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  db ??= (() => {
    const open = indexedDB.open('readahead-fonts', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'id' })
    return done(open)
  })()
  db.catch(() => (db = null))
  return db.then((d) => d.transaction('files', mode).objectStore('files'))
}

const style = document.head.appendChild(document.createElement('style'))
style.id = 'readahead-own-fonts'
/** The address of each file, for as long as the app is open: the book's pages use it too. */
const urls = new Map<string, string>()

async function read() {
  const kept: Kept[] = await done((await files('readonly')).getAll())
  const families = new Map<string, Kept[]>()
  for (const k of kept) families.set(k.family, [...(families.get(k.family) ?? []), k])
  own.fonts = [...families].map(([family, faces]) => {
    // A name of its own, so that "Lora" with more alphabets is not mixed with the app's.
    const name = `Own ${family}`
    const css = faces.map((f) => {
      const key = `${f.id}|${f.file.size}`
      const url = urls.get(key) ?? URL.createObjectURL(f.file)
      urls.set(key, url)
      return `@font-face { font-family: '${name}'; font-style: ${f.style}; font-weight: ${f.weight}; font-display: swap; src: url('${url}'); }`
    })
    const bold = (f: Kept) => Number(f.weight.split(' ').at(-1)) >= 600
    const whole = faces.some((f) => bold(f) && f.style === 'normal') && faces.some((f) => f.style === 'italic')
    return { id: `own:${family}` as const, label: family, stack: `'${name}', Georgia, serif`, css: css.join('\n'), whole }
  }).sort((a, b) => a.label.localeCompare(b.label))
  style.textContent = own.fonts.map((f) => f.css).join('\n')
}

// The library's window and books' own windows show the same fonts.
const others = 'BroadcastChannel' in window ? new BroadcastChannel('readahead-fonts') : null
if (others) others.onmessage = () => void read().catch(console.error)
async function changed() {
  await read()
  others?.postMessage('changed')
}

/** Add font files and read in the first of them. Returns what went wrong, for the ones that could not be added. */
export async function addFonts(picked: File[]): Promise<string[]> {
  const bad: string[] = []
  let first: FontName | null = null
  for (const file of picked) {
    try {
      const bytes = await file.arrayBuffer()
      if (bytes.byteLength > MOST_BYTES) throw new Error('Too large')
      // Refuses what the browser cannot draw with.
      await new FontFace('check', bytes.slice(0)).load()
      const facts = fontFacts(new Uint8Array(bytes), file.name)
      const kept: Kept = { ...facts, id: `${facts.family}|${facts.weight}|${facts.style}`, file: new Blob([bytes]) }
      await done((await files('readwrite')).put(kept))
      first ??= `own:${facts.family}`
    } catch (e) {
      console.error(file.name, e)
      bad.push(t('font.bad', { name: file.name }))
    }
  }
  if (first) {
    await changed()
    updateSettings({ font: first })
  }
  return bad
}

const PACKED = 'font:'
const asDataUrl = (file: Blob) =>
  new Promise<string>((yes, no) => {
    const reader = new FileReader()
    reader.onload = () => yes(String(reader.result))
    reader.onerror = () => no(reader.error)
    reader.readAsDataURL(file)
  })

/** The font files as text, for a backup (backup.ts): `font:` and what it is called, with its bytes in base64. */
export async function packFonts(): Promise<Record<string, string>> {
  const kept: Kept[] = await done((await files('readonly')).getAll())
  return Object.fromEntries(await Promise.all(kept.map(async (k) => [`${PACKED}${k.id}`, (await asDataUrl(k.file)).split(',')[1] ?? ''])))
}

/** Add the fonts of a backup, as if they were picked again. */
export async function unpackFonts(packed: Record<string, string>) {
  const picked = Object.entries(packed).filter(([key]) => key.startsWith(PACKED))
  if (picked.length) await addFonts(picked.map(([key, bytes]) => new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], `${key.slice(PACKED.length).split('|')[0]}.ttf`)))
}

export async function removeFont(id: FontName) {
  if (settings.font === id) updateSettings({ font: 'book' })
  const family = own.fonts.find((f) => f.id === id)?.label
  const store = await files('readwrite')
  const kept: Kept[] = await done(store.getAll())
  await Promise.all(kept.filter((k) => k.family === family).map((k) => done(store.delete(k.id))))
  await changed()
}

void read().catch(console.error)
