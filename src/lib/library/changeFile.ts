// A book's file changed in place, for a plugin. The first time, the file it came with is kept beside it (replace_book_file).
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { forgetText } from './bookText'
import { refreshCover, type Book } from './library'

/** Sent once the file is another one: a reader that has the book open shows it anew (TabView). */
export const FILE_CHANGED = 'book-file-changed'

async function changed(book: Book) {
  forgetText(book.id)
  await emit(FILE_CHANGED, { id: book.id })
  void refreshCover(book).then(() => emit('library-changed'))
}

export async function changeBookFile(book: Book, bytes: Uint8Array): Promise<void> {
  await invoke('replace_book_file', bytes, { headers: { 'x-book-id': book.id } })
  await changed(book)
}

/** Back to the file it came with. False if it is that one. */
export async function restoreBookFile(book: Book): Promise<boolean> {
  if (!(await invoke<boolean>('book_was_edited', { id: book.id }))) return false
  await invoke('restore_book_file', { id: book.id })
  await changed(book)
  return true
}
