import { firstPageAlone, pagesToLookAt, type PdfFile } from '../formats/pdfCover'
import { cleanHand, cropByHand, cropByItself, measureTrim, type HandCrop, type PageCrop, type PdfPages, type Trim } from '../formats/pdfCrop'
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
  /** How its margins are cropped by themselves (formats/pdfCrop.ts; null: nothing is printed on it), and the rules that said so. */
  trim?: Trim | null
  trimRules?: number
  /** The areas drawn by hand, and whether they are in use. */
  hand?: HandCrop
  byHand?: boolean
}

const KEY = 'readahead.pdf'
/** Goes up when the rules in pdfCover.ts change, so that PDFs are looked at again. */
const RULES = 1
/** The same for those in pdfCrop.ts. */
const TRIM_RULES = 1

function load(): Record<string, Kept> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Kept>
    return Object.fromEntries(Object.entries(saved).map(([id, k]) => [id, { ...k, own: k.own && cleanPdf(k.own), hand: cleanHand(k.hand) }]))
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
function look(key: string, find: () => Promise<void>): Promise<void> {
  const now =
    looking.get(key) ??
    find()
      // Or it was closed meanwhile: the next time, then.
      .catch((e) => console.error('Could not look at the PDF', e))
      .finally(() => looking.delete(key))
  looking.set(key, now)
  return now
}

export function lookForCover(id: string, pdf: PdfFile | undefined): Promise<void> | undefined {
  if (!pdf || foundAlone(id) !== undefined) return
  return look(`cover ${id}`, async () => keep(id, { alone: await firstPageAlone(pdf), rules: RULES }))
}

/** How a PDF's margins are cropped by themselves; undefined before it was looked at. */
export const foundTrim = (id: string | null): Trim | null | undefined => (id && kept[id]?.trimRules === TRIM_RULES ? kept[id].trim : undefined)

export function lookForTrim(id: string, pdf: PdfPages | undefined): Promise<void> | undefined {
  if (!pdf || foundTrim(id) !== undefined) return
  return look(`trim ${id}`, async () => keep(id, { trim: await measureTrim(pdf, pagesToLookAt(pdf.numPages)), trimRules: TRIM_RULES }))
}

/** How a PDF is cropped: not at all, its margins by themselves, or to the areas drawn by hand. */
export type CropMode = 'off' | 'auto' | 'hand'
export const cropMode = (id: string | null): CropMode => (id && kept[id]?.byHand && kept[id].hand ? 'hand' : pdfFor(id).pdfTrim ? 'auto' : 'off')
/** The areas drawn by hand, also while they are not in use. */
export const handCrop = (id: string | null): HandCrop | undefined => (id ? kept[id]?.hand : undefined)

export function setCropMode(id: string | null, mode: CropMode) {
  if (id && (mode === 'hand') !== !!kept[id]?.byHand) keep(id, { byHand: mode === 'hand' })
  if (mode !== 'hand') updatePdf(id, { pdfTrim: mode === 'auto' })
}

export function setHandCrop(id: string, hand: HandCrop) {
  keep(id, { hand, byHand: true })
}

/** What the renderer is to show of the pages; null for all of them, also until it is known where the margins are. */
export function pageCrop(id: string, pdf: PdfPages | undefined): PageCrop | null {
  const mode = cropMode(id)
  if (mode === 'hand') return cropByHand(kept[id]!.hand!)
  const trim = mode === 'auto' && foundTrim(id)
  return trim && pdf ? cropByItself(pdf, trim) : null
}

// Books' own windows share these with the library's.
addEventListener('storage', (e) => {
  if (e.key === KEY) kept = load()
})
