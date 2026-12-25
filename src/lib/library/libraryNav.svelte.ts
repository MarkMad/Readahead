/** The folder the library page shows (null: the top level). Kept here so it survives reading a book. */
export const libraryNav = $state({ folder: null as string | null, parent: null as string | null, book: null as string | null })
/** Out of the open folder, to the one it is in. The library page puts its own here, which shows the folder closing. */
export const folderUp = {
  go(): void {
    libraryNav.folder = libraryNav.parent
  },
}
