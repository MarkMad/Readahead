import { tick } from 'svelte'
import { t } from '../i18n'
import * as CFI from '../../../vendor/foliate-js/epubcfi.js'
import type { FoliateRelocate, PageInfo } from '../formats/foliate'
import { deleteBookmark, listBookmarks, renameBookmark, saveBookmark, type Bookmark } from './bookmarks'

export function sortByBook<T extends { cfi: string }>(xs: T[]): T[] {
  return [...xs].sort((a, b) => {
    try {
      return CFI.compare(a.cfi, b.cfi)
    } catch {
      return 0
    }
  })
}

export function createBookmarkController(opts: {
  bookId: () => string
  getLastDetail: () => FoliateRelocate | null
  getPage: () => PageInfo | null
  getHere: () => { cfi: string } | null
  onOpenDrawer: () => void
  /** A change is saved. */
  onSaved: () => void
}) {
  let bookmarks = $state<Bookmark[]>([])
  let cornerOpen = $state(false)
  let renameCfi = $state<string | null>(null)

  const sorted = $derived(sortByBook(bookmarks))

  const pageBookmarks = $derived.by(() => {
    const here = opts.getHere()
    if (!here) return []
    const start: string = CFI.collapse(here.cfi)
    const end: string = CFI.collapse(here.cfi, true)
    return bookmarks.filter((b) => {
      try {
        // A page with no extent (comics) matches only its own address.
        return start === end ? b.cfi === start : CFI.compare(b.cfi, start) >= 0 && CFI.compare(b.cfi, end) < 0
      } catch {
        return false
      }
    })
  })

  const bookmarked = $derived(pageBookmarks.length > 0)

  // Close the ribbon menu when the page or its bookmarked status changes.
  $effect(() => {
    void [opts.getHere()?.cfi, bookmarked]
    cornerOpen = false
  })

  async function load() {
    bookmarks = await listBookmarks(opts.bookId())
  }

  /** Bookmark this page, or remove its bookmarks. With `openList` a new one opens the list, its name ready to type over. */
  async function bookmarkPage(openList: boolean) {
    const d = opts.getLastDetail()
    if (!d) return
    if (pageBookmarks.length) {
      const gone = pageBookmarks.map((b) => b.cfi)
      bookmarks = bookmarks.filter((b) => !gone.includes(b.cfi))
      await Promise.all(gone.map((cfi) => deleteBookmark(opts.bookId(), cfi)))
      opts.onSaved()
      return
    }
    const page = opts.getPage()
    const b: Bookmark = {
      cfi: CFI.collapse(d.cfi),
      name: d.tocItem?.label?.trim() || (page ? t('reader.page', { n: page.current + 1 }) : ''),
      section: d.section?.current ?? 0,
      label: d.tocItem?.label ?? '',
      excerpt: (d.range?.toString() ?? '').replace(/\s+/g, ' ').trim().slice(0, 140),
      progress: d.fraction,
      createdAt: Date.now(),
    }
    bookmarks = [...bookmarks, b]
    if (openList) {
      opts.onOpenDrawer()
      renameCfi = b.cfi
    }
    await saveBookmark(opts.bookId(), b)
    opts.onSaved()
  }

  const toggle = () => bookmarkPage(true)

  async function addNamedFromCorner() {
    bookmarkPage(false)
    await tick()
    renameFromCorner()
  }

  function renameFromCorner() {
    cornerOpen = false
    const first = pageBookmarks[0]
    if (!first) return
    renameCfi = first.cfi
    opts.onOpenDrawer()
  }

  async function rename(cfi: string, name: string) {
    bookmarks = bookmarks.map((b) => (b.cfi === cfi ? { ...b, name } : b))
    await renameBookmark(opts.bookId(), cfi, name)
    opts.onSaved()
  }

  async function remove(cfi: string) {
    bookmarks = bookmarks.filter((b) => b.cfi !== cfi)
    await deleteBookmark(opts.bookId(), cfi)
    opts.onSaved()
  }

  return {
    get bookmarks() {
      return bookmarks
    },
    get sorted() {
      return sorted
    },
    get pageBookmarks() {
      return pageBookmarks
    },
    get bookmarked() {
      return bookmarked
    },
    get cornerOpen() {
      return cornerOpen
    },
    set cornerOpen(v: boolean) {
      cornerOpen = v
    },
    get renameCfi() {
      return renameCfi
    },
    set renameCfi(v: string | null) {
      renameCfi = v
    },
    load,
    bookmarkPage,
    toggle,
    addNamedFromCorner,
    renameFromCorner,
    rename,
    remove,
  }
}
