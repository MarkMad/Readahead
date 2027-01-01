<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { bookDrag } from '../library/bookDrag'
  import { sync, syncByHand, syncProblem, syncSetUp, activePlaces } from './sync.svelte'

  // Pull the library down from its top to sync (phones). It sits first in the scrolling page and listens on it.
  let { say }: { say: (message: string, done?: boolean) => void } = $props()

  /** How far the page has to come down for letting go to sync. */
  const NEEDED = 60

  let marker: HTMLDivElement
  let pull = $state(0)
  let pulling = $state(false)
  let working = $state(false)

  onMount(() => {
    const page = marker.parentElement!
    let start: { x: number; y: number } | null = null

    const down = (e: TouchEvent) => {
      const t = e.touches[0]
      start = !working && e.touches.length === 1 && page.scrollTop <= 0 ? { x: t.clientX, y: t.clientY } : null
    }
    const move = (e: TouchEvent) => {
      // A held book is being moved about, not the page.
      if (bookDrag.held) {
        start = null
        pulling = false
        pull = 0
      }
      if (!start) return
      const dx = e.touches[0].clientX - start.x
      const dy = e.touches[0].clientY - start.y
      // Only a downward drag from the top; scrolling, pinching and sideways swipes are left alone.
      if (!pulling && (e.touches.length > 1 || page.scrollTop > 0 || dy < 0 || Math.abs(dx) > Math.max(10, dy))) {
        start = null
        return
      }
      // Taken from the first move: once the webview starts a scroll of its own, it can no longer be stopped.
      if (e.cancelable) e.preventDefault()
      pulling = dy > 10
      pull = pulling ? Math.min(100, dy * 0.5) : 0
    }
    const end = (e: TouchEvent) => {
      const go = e.type === 'touchend' && pulling && pull >= NEEDED
      start = null
      pulling = false
      pull = 0
      if (go) run()
    }

    page.addEventListener('touchstart', down, { passive: true })
    page.addEventListener('touchmove', move, { passive: false })
    page.addEventListener('touchend', end)
    page.addEventListener('touchcancel', end)
    return () => {
      page.removeEventListener('touchstart', down)
      page.removeEventListener('touchmove', move)
      page.removeEventListener('touchend', end)
      page.removeEventListener('touchcancel', end)
    }
  })

  async function run() {
    if (!syncSetUp()) return say(t('sync.notSetUp'))
    if (!activePlaces().length) return say(t('sync.offPull'))
    working = true
    // One may be running already (the app syncs by itself): wait for that one.
    if (sync.busy) while (sync.busy) await new Promise((r) => setTimeout(r, 200))
    else await syncByHand()
    working = false
    if (syncProblem()) say(t('sync.problem', { error: syncProblem() }))
    else say(sync.summary ? t('sync.syncedSummary', { summary: sync.summary }) : t('sync.upToDate'), true)
  }
</script>

<div class="pull" class:settling={!pulling} bind:this={marker} style:height="{working ? 48 : pull}px" role="status">
  {#if pulling || working}
    <Icon name="cloud" size={20} />
    <span>{working ? t('sync.syncing') : pull >= NEEDED ? t('sync.release') : t('sync.pull')}</span>
  {/if}
</div>

<style>
  .pull { display: flex; align-items: center; justify-content: center; gap: 0.5rem; overflow: hidden; color: var(--muted); font-size: 0.9rem; }
  .pull.settling { transition: height 0.2s ease-out; }
</style>
