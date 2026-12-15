import type { Book } from './library'

// The book whose details are being edited (BookDetailsDialog, shown by Home): any book's menu can start it without
// every page in between passing it along.
export const bookEdit = $state<{ details: Book | null }>({ details: null })

export const editDetails = (book: Book) => (bookEdit.details = book)
