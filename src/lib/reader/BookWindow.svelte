<script lang="ts">
  import { t } from '../i18n'
  import { onMount, tick, untrack } from 'svelte'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import TitleBar from '../ui/TitleBar.svelte'
  import EmptyState from '../ui/EmptyState.svelte'
  import { progressSaved } from '../library/library'
  import { openInWindow, ownBook, showLibrary } from '../platform/bookWindows'
  import PluginHost from '../plugins/PluginHost.svelte'
  import { pluginsHere } from '../plugins/plugins'
  import { setOpener } from '../plugins/reading'
  import TabDialogs from '../tabs/TabDialogs.svelte'
  import TabView from '../tabs/TabView.svelte'
  import { bookOf, isReading, learnAgain, openTab, tabbed, tabs } from '../tabs/tabs.svelte'

  // A book in a window of its own (book_window.rs): only the reader, with the other books opened in tabs here. Leaving it
  // closes the window and brings the library forward.
  const start = ownBook!
  const win = getCurrentWindow()
  let missing = $state(false)
  let opened = $state(false)
  let closing = false
  /** The window's own book, at a place in it or where it was left. */
  function show(at: string | null) {
    const book = bookOf(start.id)
    if (book) openTab(book, at)
    return !!book
  }

  onMount(() => {
    learnAgain().then(
      () => {
        opened = show(start.at)
        missing = !opened
      },
      (e) => {
        console.error(e)
        missing = true
      },
    )
    // The reader goes before the window does, so where the book was left is saved.
    const offClose = win.onCloseRequested(async () => {
      closing = true
      tabs.library = true
      await tick()
      await progressSaved()
    })
    // The library asked for another place in the book (a note).
    const offGoTo = win.listen<string>('book-go-to', (e) => void show(e.payload))
    return () => {
      offClose.then((off) => off())
      offGoTo.then((off) => off())
    }
  })

  onMount(() => setOpener((b, at) => (tabbed() ? openTab(b, at) : void openInWindow(b, at).catch(console.error))))

  // The last tab was closed.
  $effect(() => {
    if (opened && !isReading()) untrack(() => void (closing || win.close()))
  })

  async function back() {
    await showLibrary().catch(console.error)
    await win.close()
  }
</script>

<main>
  {#if isReading()}
    <TabView onLibrary={back} />
  {:else if missing}
    <TitleBar />
    <EmptyState
      icon="book"
      title={t('win.notInLibrary')}
      text={t('win.removed')}
      action={t('win.openLibrary')}
      actionIcon="book"
      onAction={back}
    />
  {/if}
  {#if tabs.asking}<TabDialogs />{/if}
  {#if pluginsHere}<PluginHost />{/if}
</main>

<style>
  main { display: flex; flex-direction: column; height: 100%; }
</style>
