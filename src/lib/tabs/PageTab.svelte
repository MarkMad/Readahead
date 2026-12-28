<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../i18n'
  import { plugins } from '../plugins/plugins.svelte'
  import BarButtons from '../reader/BarButtons.svelte'
  import Icon, { hasIcon } from '../ui/Icon.svelte'
  import { pageOf, pageTabs } from './pageTabs.svelte'
  import SplitButton from './SplitButton.svelte'

  // A page of a plugin in a tab: the room for it, which the plugin's frame is laid over (plugins/PluginHost.svelte), and its
  // buttons in the top bar. `at`: where in the window it is, in CSS; as that changes it is measured again.
  let { id, active, at, onBack, onActivate }: { id: string; active: boolean; at: string; onBack: () => void; onActivate: () => void } = $props()

  const page = $derived(pageOf(id))
  const here = $derived(!!page && pageTabs.held[page.plugin] === id)
  /** Its plugin is not on, or no longer has this page. */
  const gone = $derived(!page || (plugins.loaded && !['starting', 'on', 'resting'].includes(plugins.status[page.plugin] ?? '')))

  let room: HTMLElement
  function measure() {
    const { left, top, width, height } = room.getBoundingClientRect()
    pageTabs.places[id] = { left, top, width, height }
  }
  $effect(() => {
    void at
    untrack(measure)
  })
  $effect(() => {
    const mine = id
    const seen = new ResizeObserver(measure)
    seen.observe(room)
    return () => {
      seen.disconnect()
      delete pageTabs.places[mine]
    }
  })
</script>

<svelte:window onresize={measure} />

<BarButtons {active} onleave={() => {}}>
  {#snippet leading()}
    <button class="ghost to-library" onclick={onBack} title={t('reader.backToLibrary')} aria-label={t('reader.library')}>
      <Icon name="back" />
      <span>{t('reader.library')}</span>
    </button>
  {/snippet}
  {#snippet actions()}<SplitButton bar />{/snippet}
</BarButtons>

<div class="room" bind:this={room}>
  {#if gone}
    <p>{t('tab.pageGone', { name: page?.title ?? '…' })}</p>
  {:else if here && plugins.status[page!.plugin] === 'starting'}
    <p role="status">{t('plug.starting')}</p>
  {:else if page && !here}
    <button onclick={onActivate}><Icon name={hasIcon(page.icon) ? page.icon : 'puzzle'} size={18} /> <span>{t('tab.showHere', { name: page.title })}</span></button>
  {/if}
</div>

<style>
  .room { flex: 1; display: grid; place-items: center; min-height: 0; padding: 1rem; text-align: center; color: var(--muted); }
  .room button { max-width: 100%; }
  .room button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  p { margin: 0; line-height: 1.45; }
  @media (max-width: 800px) { :global(html:not(.mobile)) .to-library span { display: none; } }
</style>
