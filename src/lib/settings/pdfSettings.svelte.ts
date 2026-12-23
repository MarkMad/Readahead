import { firstPageAlone, type PdfFile } from '../formats/pdfCover'
import { cleanPdf, settings, updateSettings, type PdfSettings } from './settings.svelte'

/**
 * How PDFs are shown: one set of choices for all of them, and for a PDF that needs others its own. Kept on this device,
 * like the rest of the settings, with what was found out about each PDF.
 */
interface Kept {
  /** The choices for this PDF alone. */
  own?: PdfSettings
  /** Whether its first page stands alone (formats/pdfCover.ts), and the rules that said so. */
  alone?: boolean
  rules?: number
}

const KEY = 'readahead.pdf'
/** Goes up when the rules in pdfCover.ts change, so that PDFs are looked at again. */
const RULES = 1

function load(): Record<string, Kept> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Kept>
    return Object.fromEntries(Object.entries(saved).map(([id, k]) => [id, { ...k, own: k.own && cleanPdf(k.own) }]))
  } catch {
    return {}
  }
}

let kept = $state.raw(load())

function keep(id: string, patch: Kept) {
  // What another window kept in the meantime stays.
  kept = { ...load(), [id]: { ...kept[id], ...patch } }
  try {
    localStorage.setItem(KEY, JSON.stringify(kept))
  } catch (e) {
    console.error('The choices for this PDF are not kept', e)
  }
}

/** The choices for a PDF, or with null the ones for all of them. */
export const pdfFor = (id: string | null): PdfSettings => (id ? kept[id]?.own : undefined) ?? settings
export const hasOwn = (id: string) => !!kept[id]?.own

/** Give a PDF choices of its own, which start as the ones it has now, or have it follow the others again. */
export function setOwn(id: string, on: boolean) {
  keep(id, { own: on ? cleanPdf(settings) : undefined })
}

export function updatePdf(id: string | null, patch: Partial<PdfSettings>) {
  const own = id ? kept[id]?.own : undefined
  if (id && own) keep(id, { own: { ...own, ...patch } })
  else updateSettings(patch)
}

/** Whether a PDF's first page was found to stand alone; undefined before it was looked at. */
export const foundAlone = (id: string | null): boolean | undefined => (id && kept[id]?.rules === RULES ? kept[id].alone : undefined)

/** Whether the first page is on its own, by what was chosen or else found. */
export function coverAlone(id: string | null): boolean {
  const { pdfCover } = pdfFor(id)
  return pdfCover === 'auto' ? !!foundAlone(id) : pdfCover === 'alone'
}

const looking = new Map<string, Promise<void>>()

/** Look at a PDF, once: what is found is kept. */
export function lookForCover(id: string, pdf: PdfFile | undefined): Promise<void> | undefined {
  if (!pdf || foundAlone(id) !== undefined) return
  const now =
    looking.get(id) ??
    firstPageAlone(pdf)
      .then((alone) => keep(id, { alone, rules: RULES }))
      // Or it was closed meanwhile: the next time, then.
      .catch((e) => console.error('Could not tell whether the PDF has a cover', e))
      .finally(() => looking.delete(id))
  looking.set(id, now)
  return now
}

// Books' own windows share these with the library's.
addEventListener('storage', (e) => {
  if (e.key === KEY) kept = load()
})
