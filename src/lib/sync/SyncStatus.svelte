<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { sync, syncByHand, syncProblem, activePlaces, placeName, ago } from './sync.svelte'

  // Shown in the title bar while syncing over the internet (Google Drive or a WebDAV server): one glance says
  // whether everything is up to date, and a click syncs now.
  let now = $state(Date.now())
  onMount(() => {
    const timer = setInterval(() => (now = Date.now()), 30_000)
    return () => clearInterval(timer)
  })

  const places = $derived(activePlaces())
  const names = $derived(places.map(placeName).join(', '))
  /** The place that has waited longest says how fresh it all is; none if one hasn't synced yet. */
  const oldest = $derived(places.every((p) => p.lastSync) ? Math.min(...places.map((p) => p.lastSync!)) : null)
  const phase = $derived(sync.busy ? 'busy' : syncProblem() ? 'error' : 'ok')

  const label = $derived(
    phase === 'busy'
      ? t('sync.syncing')
      : phase === 'error'
        ? t('sync.problemRetry', { error: syncProblem() })
        : oldest
          ? t('sync.placeSynced', { place: names, ago: ago(oldest, now), summary: sync.summary ? ` (${sync.summary})` : '' })
          : t('sync.placeNotYet', { place: names }),
  )
</script>

{#if places.some((p) => p.kind !== 'folder')}
  <button
    class="ghost nav sync"
    class:error={phase === 'error'}
    class:busy={phase === 'busy'}
    title={label}
    aria-label={label}
    disabled={phase === 'busy'}
    onclick={syncByHand}
  >
    <span class="icon" aria-hidden="true">
      <Icon name={phase === 'error' ? 'cloudAlert' : 'cloud'} size={20} />
    </span>
  </button>
{/if}

<style>
  .sync { position: relative; }
  .icon { position: relative; display: grid; place-items: center; }
  .sync.error { color: var(--accent); }
  /* While a sync runs the cloud takes the accent color and breathes. */
  .sync.busy { opacity: 1; color: var(--accent); }
  .busy .icon { animation: breathe 1.2s ease-in-out infinite; }
  @keyframes breathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
  @media (prefers-reduced-motion: reduce) { .busy .icon { animation: none; } }
</style>
