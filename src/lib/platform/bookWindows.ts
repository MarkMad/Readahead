// Books in windows of their own, on a computer (src-tauri/src/book_window.rs). A phone has one window.
import { invoke } from '@tauri-apps/api/core'
import type { Book } from '../library/library'
import { isMobile, isWeb } from './platform'
import { settings } from '../settings/settings.svelte'

export const canOpenWindows = !isMobile && !isWeb

/** In a book's own window: the book it shows, and where to open it (a note's place) or null. Null in the library's. */
export const ownBook: { id: string; at: string | null } | null =
  (window as unknown as { __READAHEAD_BOOK__?: { id: string; at: string | null } }).__READAHEAD_BOOK__ ?? null

/** The library opens books in their own windows (the setting, on a computer). */
export const opensInWindows = () => canOpenWindows && settings.bookWindows && !ownBook

/** Open a book in a window of its own, or bring forward the one it is already in (and go to `at` there). */
export const openInWindow = (book: Book, at: string | null = null) =>
  invoke<void>('open_book_window', { id: book.id, title: book.title, at })

/** Bring the library's window forward, opening it again if it was closed. */
export const showLibrary = () => invoke<void>('show_library')
