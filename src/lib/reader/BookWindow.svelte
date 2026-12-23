<script lang="ts">
  import { t } from '../i18n'
  import { onMount, tick } from 'svelte'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import Reader from './Reader.svelte'
  import TitleBar from '../ui/TitleBar.svelte'
  import EmptyState from '../ui/EmptyState.svelte'
  import { listBooks, progressSaved, type Book } from '../library/library'
  import { openInWindow, ownBook, showLibrary } from '../platform/bookWindows'
  import PluginHost from '../plugins/PluginHost.svelte'
  import { pluginsHere } from '../plugins/plugins'
  import { setOpener } from '../plugins/reading'

  // A book in a window of its own (book_window.rs): only the reader. Leaving the book closes the window and brings the
  // library forward.
  const start = ownBook!
  const win = getCurrentWindow()
  let book = $state<Book | null>(null)
  let missing = $state(false)
  let startAt = $state(start.at)
  // The library asked for another place in the book (a note): the reader opens it again there.
  let opened = $state(0)

  onMount(() => {
    listBooks().then(
      (books) => {
        book = books.find((b) => b.id === start.id) ?? null
        missing = !book
      },
      (e) => {
        console.error(e)
        missing = true
      },
    )
    // The reader goes before the window does, so where the book was left is saved.
    const offClose = win.onCloseRequested(async () => {
      book = null
      await tick()
      await progressSaved()
    })
    const offGoTo = win.listen<string>('book-go-to', (e) => {
      startAt = e.payload
      opened++
    })
    return () => {
      offClose.then((off) => off())
      offGoTo.then((off) => off())
    }
  })

  onMount(() => setOpener((b, at) => void openInWindow(b, at).catch(console.error)))

  async function back() {
    await showLibrary().catch(console.error)
    await win.close()
  }
</script>

<main>
  {#if book}
    {#key opened}
      <Reader {book} {startAt} onBack={back} />
    {/key}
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
  {#if pluginsHere}<PluginHost />{/if}
</main>

<style>
  main { display: flex; flex-direction: column; height: 100%; }
</style>
