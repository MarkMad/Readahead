<script lang="ts">
  import { reopenSettings, t } from './lib/i18n'
  import { onMount, tick } from 'svelte'
  import { onBackButtonPress } from '@tauri-apps/api/app'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { listen } from '@tauri-apps/api/event'
  import Home from './lib/library/Home.svelte'
  import UpdateBanner from './lib/updates/UpdateBanner.svelte'
  import WhatsNewDialog from './lib/updates/WhatsNewDialog.svelte'
  import { autoCheckForUpdates, loadCurrentVersion } from './lib/updates/updater.svelte'
  import { takeWhatsNew, usedBefore, type ReleaseNotes } from './lib/updates/changelog'
  import type { Book } from './lib/library/library'
  import { folderUp, libraryNav } from './lib/library/libraryNav.svelte'
  import { openWithCover } from './lib/reader/openBook'
  import { search } from './lib/library/searchState.svelte'
  import { bookMenu } from './lib/ui/menuState.svelte'
  import { onOpenedFiles } from './lib/platform/openFiles'
  import { isEmbedded, notifyEmbedClose, onFreeBookRequests } from './lib/platform/freeBookLink'
  import { bookEdit, editText } from './lib/library/bookEdit.svelte'
  import { onJumpList } from './lib/platform/jumpList'
  import { daysForWidgets } from './lib/platform/widget'
  import { CHANGED } from './lib/stats/stats.svelte'
  import { message } from '@tauri-apps/plugin-dialog'
  import { openInWindow, opensInWindows } from './lib/platform/bookWindows'
  import PluginHost from './lib/plugins/PluginHost.svelte'
  import { pluginsHere } from './lib/plugins/plugins'
  import { setOpener } from './lib/plugins/reading'
  import { plugins } from './lib/plugins/plugins.svelte'
  import TabView from './lib/tabs/TabView.svelte'
  import TabDialogs from './lib/tabs/TabDialogs.svelte'
  import { isReading, openTab, tabs } from './lib/tabs/tabs.svelte'

  // A book handed over by the website's editor page opens in the editor; closing it goes back to that page.
  let editingForHost = false
  async function editForHost(book: Book) {
    // Another book is still being changed: it stays, so that nothing typed there is lost.
    if (bookEdit.text && bookEdit.text.id !== book.id) {
      await message(t('app.finishEditing'), { title: bookEdit.text.title })
      return
    }
    tabs.library = true
    libraryPage = 'library'
    editingForHost = true
    editText(book)
  }
  $effect(() => {
    if (!bookEdit.text && editingForHost) {
      editingForHost = false
      notifyEmbedClose()
    }
  })

  // The library's page survives reading a book, so Back from a note lands on the notes again.
  let libraryPage = $state<'library' | 'notes' | 'settings' | 'book' | 'catalogs' | 'stats'>(reopenSettings() ? 'settings' : 'library')
  // What changed, shown once after an update.
  let whatsNew = $state<{ version: string; releases: ReleaseNotes[] } | null>(null)
  // A free public-domain classic being fetched from a `?book=<slug>` link in the web app.
  let openingFreeBook = $state<string | null>(null)

  /** Open a book: here, or in a window of its own when the setting says so. `at`: a place in it (a note picked in the library),
   *  or where it was left off. `cover`: grow its cover first. */
  function read(b: Book, at: string | null = null, cover = false) {
    if (opensInWindows()) {
      openInWindow(b, at).catch((e) => message(String(e), { title: t('app.couldNotOpen'), kind: 'error' }))
      return
    }
    const show = () => openTab(b, at)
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
    const stopFreeBooks = onFreeBookRequests(
      (title) => (openingFreeBook = title),
      (b) => read(b),
      (reason) => message(reason, { title: t('app.couldNotOpen'), kind: 'error' }),
      (b) => editForHost(b),
    )
    // The taskbar's list: a book opens as one opened from outside; "Open a book…" picks files in the library.
    const stopJumpList = onJumpList(
      (b) => read(b),
      async () => {
        tabs.library = true
        libraryPage = 'library'
        await tick() // the library is there to take them
        window.dispatchEvent(new Event('readahead-add-books'))
      },
      () => {
        tabs.library = true
        libraryPage = 'stats'
      },
    )
    if (!/Android/i.test(navigator.userAgent)) {
      return () => {
        stopOpening()
        stopFreeBooks()
        stopJumpList()
      }
    }
    // The home screen's Streak, Reading time and Heatmap: anew after reading, a sync, or a change of what is counted.
    const sendDays = () => void daysForWidgets().catch(console.warn)
    const daysChanged = [listen(CHANGED, sendDays), listen('plugins-synced', sendDays)]
    document.addEventListener('visibilitychange', sendDays)
    sendDays()
    // Google's sign-in page opens as a Custom Tab over the app (see MainActivity.kt).
    const signIn = listen<string>('open-sign-in-page', (e) => {
      const browser = (window as unknown as { ReadaheadBrowser?: { open(url: string): void } }).ReadaheadBrowser
      browser ? browser.open(e.payload) : window.open(e.payload)
    })
    const listener = onBackButtonPress(() => {
      if (isReading() || bookMenu.id || search.open || plugins.panel || document.querySelector('[aria-modal="true"], [role="listbox"]')) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      } else if (libraryPage !== 'library') {
        // Up the way Esc goes (Home): a catalog's page at a time, a book's page back to where it was opened from.
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      }
      else if (libraryNav.folder) folderUp.go()
      else getCurrentWindow().close()
    })
    return () => {
      stopOpening()
      stopFreeBooks()
      stopJumpList()
      listener.then((l) => l.unregister())
      signIn.then((off) => off())
      for (const off of daysChanged) off.then((f) => f())
      document.removeEventListener('visibilitychange', sendDays)
    }
  })
</script>

<main>
  {#if isReading()}
    <TabView onLibrary={() => { if (!notifyEmbedClose()) tabs.library = true }} />
  {:else}
    <UpdateBanner />
    <Home
      bind:page={libraryPage}
      onOpen={(b, at) => read(b, at ?? null, true)}
    />
  {/if}
  {#if openingFreeBook}
    <div class="free-opening" role="status" aria-live="polite">
      <div class="free-opening-card">
        <span class="free-spinner" aria-hidden="true"></span>
        <strong>{t('app.openingFreeBook', { title: openingFreeBook })}</strong>
        <small>{t('app.freeBookSource')}</small>
      </div>
    </div>
  {/if}
  {#if tabs.asking}<TabDialogs />{/if}
  {#if whatsNew && !isEmbedded()}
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
  /* A book in full screen has all of it: the phone's bars come over the page, and it stays as it is (fullscreen.svelte.ts). */
  :global(html.full) main { padding: var(--cut-top, 0px) var(--cut-right) 0 var(--cut-left); }
  .free-opening {
    position: fixed; inset: 0; z-index: 90; display: grid; place-items: center;
    background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(12px);
  }
  .free-opening-card {
    display: flex; flex-direction: column; align-items: center; gap: 0.45rem; padding: 1.5rem 2rem;
    border-radius: 16px; background: var(--bg); border: 1px solid color-mix(in srgb, var(--fg) 14%, transparent);
    box-shadow: 0 20px 50px -20px rgb(0 0 0 / 0.35); text-align: center; max-width: min(24rem, calc(100vw - 2rem));
  }
  .free-opening-card small { color: var(--muted); font-size: 0.82rem; }
  .free-spinner {
    width: 24px; height: 24px; border-radius: 50%; margin-bottom: 0.25rem;
    border: 2.5px solid color-mix(in srgb, var(--fg) 16%, transparent); border-top-color: var(--accent);
    animation: free-spin 700ms linear infinite;
  }
  @keyframes free-spin { to { transform: rotate(360deg); } }
</style>
