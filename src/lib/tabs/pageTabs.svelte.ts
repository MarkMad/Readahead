// Tabs with a page of a plugin in them, beside those of books. Such a tab is known by `page:plugin/page:key`; what it is
// called and what the plugin wants its page to open with are kept here, so it is there after a restart.
//
// A plugin has one frame (plugins/PluginHost.svelte), which is laid over the place of one of its tabs: the one in use, or
// one on screen. Another of its tabs beside that says so, until it is pressed.

export interface PageTab {
  plugin: string
  /** The page's id, as the plugin added it. */
  page: string
  /** Which of its tabs: the plugin's own name for what is in it. */
  key: string
  title: string
  icon: string
  given: unknown
}
export interface Place {
  left: number
  top: number
  width: number
  height: number
}

const PAGES = 'rh.tabPages'
function saved(): Record<string, PageTab> {
  try {
    const all = JSON.parse(localStorage.getItem(PAGES) ?? '{}') as Record<string, PageTab>
    return Object.fromEntries(Object.entries(all).filter(([, p]) => typeof p?.plugin === 'string' && typeof p.page === 'string' && typeof p.title === 'string'))
  } catch {
    return {}
  }
}
let pages = $state.raw(saved())
function set(now: Record<string, PageTab>) {
  pages = now
  localStorage.setItem(PAGES, JSON.stringify(now))
}

export const isPage = (id: string) => id.startsWith('page:')
export const pageTabId = (plugin: string, page: string, key: string) => `page:${plugin}/${page}:${key}`
export const pageOf = (id: string): PageTab | undefined => pages[id]
export const keepPage = (id: string, page: PageTab) => set({ ...pages, [id]: page })
/** Forget those that have no tab any more. */
export function prunePages(used: string[]) {
  const left = Object.entries(pages).filter(([id]) => used.includes(id))
  if (left.length < Object.keys(pages).length) set(Object.fromEntries(left))
}

export const pageTabs = $state({
  /** Where on the screen each one is that shows (PageTab.svelte). */
  places: {} as Record<string, Place>,
  /** The one each plugin's frame is laid over, by plugin (plugins.svelte.ts). */
  held: {} as Record<string, string>,
})
