import { isMobile } from '../platform/platform'

/** How tall the reader's top bar is, with the tabs under it when they are there (TitleBar.svelte). */
export const bar = $state({
  height: isMobile ? 52 : 46,
  /** The tabs over the top of each book, in split view (TabView.svelte). */
  strip: 0,
})
