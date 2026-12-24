import { settings } from '../settings/settings.svelte'
import type { FoliateRelocate } from '../formats/foliate'
import type { Highlight } from '../reader/highlights'
import {
  byAppearance,
  deleteCharacter,
  findCharacters,
  isPassage,
  listCharacters,
  newCharacter,
  saveCharacter,
  withQuote,
  type Character,
} from './characters'

export type CharacterPlace = { cfi: string; progress: number | null; section: number }
export type CharacterPassage = { words: string; at: CharacterPlace }
export type EditingCharacter = { character: Character; isNew: boolean; quote: string; passage?: CharacterPassage }

export function createCharacterController(opts: {
  bookId: () => string
  getToolbar: () => { cfi: string; index?: number; text?: string } | null
  takeWords: () => string
  getLastDetail: () => FoliateRelocate | null
  getHighlightAt: (cfi: string) => Highlight | undefined
  onMarkPassage: (passage: CharacterPassage) => Promise<void>
  /** A change is saved. */
  onSaved: () => void
}) {
  let characters = $state<Character[]>([])
  let picking = $state<CharacterPassage | null>(null)
  let editing = $state<EditingCharacter | null>(null)

  const sorted = $derived([...characters].sort(byAppearance))

  /** Who a selected name is: shown in the menu over it. Only for a few words, and only a close match. */
  const selectedWho = $derived.by(() => {
    const tb = opts.getToolbar()
    if (!tb || !settings.characters || !characters.length) return null
    const text = tb.text ?? opts.getHighlightAt(tb.cfi)?.text ?? ''
    return text.length <= 60 ? (findCharacters(text, characters, 0.7)[0] ?? null) : null
  })

  const quoteOf = (p: CharacterPassage) => ({ cfi: p.at.cfi, text: p.words, progress: p.at.progress })

  async function load() {
    characters = await listCharacters(opts.bookId()).catch((e) => (console.error('No characters', e), []))
  }

  function addFromSelection() {
    const tb = opts.getToolbar()
    if (!tb) return
    const lit = opts.getHighlightAt(tb.cfi)
    const at: CharacterPlace = {
      cfi: tb.cfi,
      progress: lit?.progress ?? opts.getLastDetail()?.fraction ?? null,
      section: lit?.section ?? tb.index ?? 0,
    }
    const words = opts.takeWords().slice(0, 2000)
    if (!words) return
    if (characters.length) picking = { words, at }
    else startNew('', { words, at })
  }

  /** A new character from the sheet: named by what is in its box, or the words selected. */
  function startNew(name: string, p = picking) {
    if (!p) return
    // A passage is a quote of theirs, not their name.
    const long = isPassage(p.words)
    const c = newCharacter(name || (long ? '' : p.words), p.at)
    if (!long) return void (editing = { character: c, isNew: true, quote: p.words })
    editing = { character: withQuote(c, quoteOf(p)), isNew: true, quote: '', passage: p }
  }

  /** The selected passage added to someone as a quote, and highlighted in the book so it is easy to find again. */
  async function addPassage(c: Character) {
    const p = picking
    if (!p) return
    picking = null
    await store(withQuote(c, quoteOf(p)))
    await opts.onMarkPassage(p)
  }

  async function store(c: Character) {
    const next = { ...c, updatedAt: Date.now() }
    const passage = editing?.passage
    if (editing?.isNew) picking = null // added: back to the book
    editing = null
    characters = [...characters.filter((x) => x.id !== c.id), next]
    await saveCharacter(opts.bookId(), next).then(opts.onSaved, (e) => console.error('Could not save the character', e))
    if (passage) await opts.onMarkPassage(passage)
  }

  async function remove(id: string) {
    editing = null
    characters = characters.filter((x) => x.id !== id)
    await deleteCharacter(opts.bookId(), id).then(opts.onSaved, (e) => console.error('Could not delete the character', e))
  }

  return {
    get characters() {
      return characters
    },
    get sorted() {
      return sorted
    },
    get picking() {
      return picking
    },
    set picking(v: CharacterPassage | null) {
      picking = v
    },
    get editing() {
      return editing
    },
    set editing(v: EditingCharacter | null) {
      editing = v
    },
    get selectedWho() {
      return selectedWho
    },
    load,
    addFromSelection,
    startNew,
    addPassage,
    store,
    remove,
  }
}
