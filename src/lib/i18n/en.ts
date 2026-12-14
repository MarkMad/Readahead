/**
 * The app's words in English, the language the others are translated from. Every key here must be in ru.ts, ro.ts and
 * fr.ts too (svelte-check fails otherwise). An entry with forms for numbers lists them as Intl.PluralRules names them:
 * English needs one and other; Russian one, few, many and other; Romanian one, few and other; French one, many and other.
 */
export type Plural = { one?: string; few?: string; many?: string; other: string }

const en = {
  // Shared: dialogs, the window bar, search
  "ui.cancel": "Cancel",
  "ui.delete": "Delete",
  "ui.save": "Save",
  "ui.close": "Close",
  "ui.back": "Back",
  "ui.minimize": "Minimize",
  "ui.maximize": "Maximize",
  "ui.restore": "Restore",
  "ui.search": "Search",
  "ui.picture": "Picture",
  "ui.savedToDownloads": "Saved to Downloads › Readahead",
  "ui.savedTo": "Saved to {where}",
  // Shared: the picture viewer
  "ui.zoomOut": "Zoom out",
  "ui.zoomIn": "Zoom in",
  "ui.fit": "Fit",
  "ui.savePicture": "Save picture",
} as const satisfies Record<string, string | Plural>

export default en
export type Key = keyof typeof en
export type Messages = { [K in Key]: (typeof en)[K] extends string ? string : Plural }
