import type { Book } from './library'

// The book whose details are being edited (BookDetailsDialog, shown by Home): any book's menu can start it without
// every page in between passing it along.
export const bookEdit = $state<{ details: Book | null; text: Book | null }>({ details: null, text: null })

export const editDetails = (book: Book) => (bookEdit.details = book)

/** Open the book's text in the editor (BookEditor). */
export const editText = (book: Book) => (bookEdit.text = book)
