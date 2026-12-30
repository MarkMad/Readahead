// Reactive state, persistence, execution, undo, and automatic triggers for library organization rules.

import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { locale } from '../i18n'
import { folderMaker } from '../library/importFolder'
import {
  createFolder,
  deleteFolder,
  folderStore,
  listFolders,
  putBack,
  setBookFolder,
  setBookTags,
  type Folder,
  type Places,
} from '../library/folders'
import {
  listBooks,
  setBookRead,
  setBookSync,
  setOnFinished,
  setOnMetadataSaved,
  type Book,
} from '../library/library'
import { pins } from '../library/pins.svelte'
import { activePlaces, syncNow } from '../sync/sync.svelte'
import { parseRules, planBook, ruleFromBook, type BookPlan, type Rule, type RunMode } from './rules'

const BACKUP_KEY = 'readahead.rules'

export const rulesState = $state({
  list: [] as Rule[],
  loaded: false,
  /** When set, Home opens RuleDialog pre-filled with this draft (e.g. from a book's menu). */
  draft: null as Rule | null,
})

function mirrorBackup(list: Rule[]) {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(list))
  } catch {
    /* ignore storage quota */
  }
}

let syncTimer: ReturnType<typeof setTimeout> | undefined
function syncSoon() {
  if (!activePlaces().length) return
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => void syncNow(), 1500)
}

export async function loadRules(): Promise<Rule[]> {
  try {
    const payload = await invoke<{ rules: string; updatedAt: number }>('get_rules')
    let parsed = parseRules(payload.rules)
    // If restored from a backup (localStorage has rules while DB has never saved them), migrate them into the DB.
    if (payload.updatedAt === 0 && !parsed.length) {
      const restored = parseRules(localStorage.getItem(BACKUP_KEY))
      if (restored.length) {
        parsed = restored
        await invoke('save_rules', { rules: JSON.stringify(parsed) }).catch(console.warn)
      }
    }
    rulesState.list = parsed
    rulesState.loaded = true
    mirrorBackup(parsed)
    return parsed
  } catch (e) {
    console.warn('Could not load rules', e)
    rulesState.loaded = true
    return rulesState.list
  }
}

export async function saveRulesList(next: Rule[]): Promise<void> {
  const clean = parseRules(JSON.stringify(next))
  rulesState.list = clean
  rulesState.loaded = true
  mirrorBackup(clean)
  await invoke('save_rules', { rules: JSON.stringify(clean) })
  syncSoon()
}

export function openRuleDraft(book: Book) {
  rulesState.draft = ruleFromBook(book)
}

function setPins(ids: string[]) {
  pins.ids = ids
  try {
    localStorage.setItem('rh.pinned', JSON.stringify(ids))
  } catch {
    /* ignore */
  }
}

export interface RunResult {
  changed: number
  undo: () => Promise<void>
}

/**
 * Execute planned changes on the library and return an Undo function that reverts folders (including newly created
 * empty folders), book placements, tags, pins, read marks, and sync flags.
 */
export async function applyPlans(
  plans: BookPlan<Book>[],
  currentBooks: Book[],
  currentFolders: Folder[],
): Promise<RunResult> {
  if (!plans.length) return { changed: 0, undo: async () => {} }

  const placesBefore: Places = {
    folders: currentFolders.map(({ id, name, parentId }) => ({ id, name, parentId })),
    books: currentBooks.map(({ id, folderId }) => ({ id, folderId })),
  }
  const pinsBefore = [...pins.ids]
  const tagsBefore = new Map<string, string[]>()
  const readBefore = new Map<string, boolean | null>()
  const syncBefore = new Map<string, boolean>()
  const createdFolders: string[] = []

  const makeFolder = folderMaker(currentFolders, null, async (name, parentId) => {
    const made = await createFolder(name, parentId)
    createdFolders.push(made.id)
    return made
  })

  let nextPins = [...pins.ids]
  let pinsChanged = false

  for (const plan of plans) {
    const { book } = plan
    if (plan.moveTo) {
      const targetId = await makeFolder(plan.moveTo)
      await setBookFolder(book.id, targetId)
    }
    if (plan.addTags.length || plan.removeTags.length) {
      tagsBefore.set(book.id, [...book.tags])
      const removeKeys = new Set(plan.removeTags.map((t) => t.toLowerCase()))
      const kept = book.tags.filter((t) => !removeKeys.has(t.toLowerCase()))
      const keptKeys = new Set(kept.map((t) => t.toLowerCase()))
      const finalTags = [...kept, ...plan.addTags.filter((t) => !keptKeys.has(t.toLowerCase()))]
      await setBookTags(book.id, finalTags)
    }
    if (plan.pin !== null) {
      pinsChanged = true
      if (plan.pin && !nextPins.includes(book.id)) nextPins = [...nextPins, book.id]
      else if (!plan.pin) nextPins = nextPins.filter((id) => id !== book.id)
    }
    if (plan.read !== null) {
      readBefore.set(book.id, book.read)
      const val = plan.read ? true : book.progress >= 0.995 ? false : null
      await setBookRead(book.id, val)
    }
    if (plan.sync !== null) {
      syncBefore.set(book.id, book.syncEnabled)
      await setBookSync(book.id, plan.sync, false)
    }
  }

  if (pinsChanged) setPins(nextPins)
  await emit('library-changed').catch(() => {})
  syncSoon()

  const undo = async () => {
    const [nowBooks, nowFolders] = await Promise.all([listBooks(), listFolders()])
    const placesNow: Places = {
      folders: nowFolders.map(({ id, name, parentId }) => ({ id, name, parentId })),
      books: nowBooks.map(({ id, folderId }) => ({ id, folderId })),
    }
    await putBack(folderStore, placesBefore, placesNow)
    // Remove folders created during the run (deepest first; since books moved back, these are empty).
    const existingIds = new Set((await listFolders()).map((f) => f.id))
    for (const id of [...createdFolders].reverse()) {
      if (existingIds.has(id)) await deleteFolder(id).catch(() => {})
    }
    for (const [id, tags] of tagsBefore) await setBookTags(id, tags).catch(() => {})
    for (const [id, read] of readBefore) await setBookRead(id, read).catch(() => {})
    for (const [id, enabled] of syncBefore) await setBookSync(id, enabled, false).catch(() => {})
    if (pinsChanged) setPins(pinsBefore)
    await emit('library-changed').catch(() => {})
    syncSoon()
  }

  return { changed: plans.length, undo }
}

const finishedTriggered = new Set<string>()

/** Run enabled rules automatically for one book (on add, edit, or finish). */
export async function runAutoRules(bookId: string, mode: Exclude<RunMode, 'manual'>): Promise<boolean> {
  if (!rulesState.loaded) await loadRules()
  if (!rulesState.list.some((r) => r.enabled)) return false
  const [books, folders] = await Promise.all([listBooks(), listFolders()])
  const book = books.find((b) => b.id === bookId)
  if (!book) return false
  const plan = planBook(book, rulesState.list, folders, pins.ids, mode, { uiLocale: locale })
  if (!plan) return false
  await applyPlans([plan], books, folders)
  return true
}

// Wire automatic hooks for newly added books (after metadata is read) and books that reach finished while reading.
setOnMetadataSaved((bookId) => {
  void runAutoRules(bookId, 'auto-added').catch(console.warn)
})
setOnFinished((bookId) => {
  if (finishedTriggered.has(bookId)) return
  finishedTriggered.add(bookId)
  void runAutoRules(bookId, 'auto-finished').catch(console.warn)
})
