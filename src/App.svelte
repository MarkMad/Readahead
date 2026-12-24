<script lang="ts">
  import { reopenSettings, t } from './lib/i18n'
  import { onMount, tick } from 'svelte'
  import { onBackButtonPress } from '@tauri-apps/api/app'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { listen } from '@tauri-apps/api/event'
  import Home from './lib/library/Home.svelte'
  import Reader from './lib/reader/Reader.svelte'
  import UpdateBanner from './lib/updates/UpdateBanner.svelte'
  import WhatsNewDialog from './lib/updates/WhatsNewDialog.svelte'
  import { autoCheckForUpdates, loadCurrentVersion } from './lib/updates/updater.svelte'
  import { takeWhatsNew, usedBefore, type ReleaseNotes } from './lib/updates/changelog'
  import type { Book } from './lib/library/library'
  import { libraryNav } from './lib/library/libraryNav.svelte'
  import { openWithCover } from './lib/reader/openBook'
  import { bookMenu } from './lib/ui/menuState.svelte'
  import { onOpenedFiles } from './lib/platform/openFiles'
  import { onJumpList } from './lib/platform/jumpList'
  import { message } from '@tauri-apps/plugin-dialog'
  import { openInWindow, opensInWindows } from './lib/platform/bookWindows'
  import PluginHost from './lib/plugins/PluginHost.svelte'
  import { pluginsHere } from './lib/plugins/plugins'
  import { setOpener } from './lib/plugins/reading'
  import { plugins } from './lib/plugins/plugins.svelte'
  import TabView from './lib/tabs/TabView.svelte'
  import TabDialogs from './lib/tabs/TabDialogs.svelte'
  import { openTab, tabbed, tabs } from './lib/tabs/tabs.svelte'

  // The book being read, or null for the library.
  let reading = $state<Book | null>(null)
  // Where in the book to open it (a note picked in the library); null: where it was left off.
  let startAt = $state<string | null>(null)
  /** Books are on screen, in tabs. */
  const inTabs = $derived(tabbed() && !tabs.library && !reading && tabs.now.panes.length > 0)
  // The library's page survives reading a book, so Back from a note lands on the notes again.
  let libraryPage = $state<'library' | 'notes' | 'settings' | 'book' | 'catalogs'>(reopenSettings() ? 'settings' : 'library')
  // What changed, shown once after an update.
  let whatsNew = $state<{ version: string; releases: ReleaseNotes[] } | null>(null)

  /** Open a book: here, in a tab, or in a window of its own, as the settings say. `cover`: grow its cover first. */
  function read(b: Book, at: string | null = null, cover = false) {
    if (opensInWindows()) {
      openInWindow(b, at).catch((e) => message(String(e), { title: t('app.couldNotOpen'), kind: 'error' }))
      return
    }
    const show = () => {
      if (tabbed()) return openTab(b, at)
      startAt = at
      reading = b
    }
    cover ? openWithCover(b.id, show) : show()
  }

  onMount(() => setOpener((b, at) => read(b, at)))

  // Android's back button: the same as Esc in the reader (which closes whatever is open, then
  // leaves the book). In the library it closes a dialog, then leaves the notes or settings page, then goes up a folder,
  // then leaves the app.
  onMount(() => {
    const used = usedBefore() // before the update check below writes anything
    loadCurrentVersion().then((version) => {
      const releases = version ? takeWhatsNew(version, used) : []
      if (releases.length) whatsNew = { version, releases }
    })
    autoCheckForUpdates()
    const stopOpening = onOpenedFiles(
      (b) => read(b),
      (reason) => message(reason, { title: t('app.couldNotOpen'), kind: 'error' }),
    )
    // The taskbar's list: a book opens as one opened from outside; "Open a book…" picks files in the library.
    const stopJumpList = onJumpList(
      (b) => read(b),
      async () => {
        reading = null
        tabs.library = true
        libraryPage = 'library'
        await tick() // the library is there to take them
        window.dispatchEvent(new Event('readahead-add-books'))
      },
    )
    if (!/Android/i.test(navigator.userAgent)) {
      return () => {
        stopOpening()
        stopJumpList()
      }
    }
    // Google's sign-in page opens as a Custom Tab over the app (see MainActivity.kt).
    const signIn = listen<string>('open-sign-in-page', (e) => {
      const browser = (window as unknown as { ReadaheadBrowser?: { open(url: string): void } }).ReadaheadBrowser
      browser ? browser.open(e.payload) : window.open(e.payload)
    })
    const listener = onBackButtonPress(() => {
      if (reading || inTabs || bookMenu.id || plugins.panel || document.querySelector('[aria-modal="true"], [role="listbox"]')) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      } else if (libraryPage !== 'library') {
        // Up the way Esc goes (Home): a catalog's page at a time, a book's page back to where it was opened from.
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      }
      else if (libraryNav.folder) libraryNav.folder = libraryNav.parent
      else getCurrentWindow().close()
    })
    return () => {
      stopOpening()
      stopJumpList()
      listener.then((l) => l.unregister())
      signIn.then((off) => off())
    }
  })
</script>

<main>
  {#if reading}
    {#key reading.id}
      <Reader book={reading} {startAt} onBack={() => (reading = null)} />
    {/key}
  {:else if inTabs}
    <TabView onLibrary={() => (tabs.library = true)} />
  {:else}
    <UpdateBanner />
    <Home
      bind:page={libraryPage}
      onOpen={(b, at) => read(b, at ?? null, true)}
    />
  {/if}
  {#if tabs.asking}<TabDialogs />{/if}
  {#if whatsNew}
    <WhatsNewDialog title={t('upd.whatsNewIn', { version: whatsNew.version })} releases={whatsNew.releases} onClose={() => (whatsNew = null)} />
  {/if}
  {#if pluginsHere}<PluginHost />{/if}
</main>

<style>
  /* On phones the page runs edge to edge: keep clear of the status bar, notch and gesture bar. */
  main {
    display: flex; flex-direction: column; height: 100%; box-sizing: border-box;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  }
</style>
