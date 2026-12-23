<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { allWidgets } from './plugins.svelte'
  import { isShown, moveWidget, showWidget } from './widgets'

  // In the settings: which widgets are at the top of the library, and in what order.
  const all = $derived(allWidgets())
  const keys = $derived(all.map((w) => w.key))
</script>

<ul>
  {#each all as w, i (w.key)}
    <li>
      <span class="who"><span>{w.widget?.name ?? t('lib.continueReading')}</span>{#if w.widget}<span class="from">{w.widget.from}</span>{/if}</span>
      <button class="ghost nav up" disabled={!i} title={t('set.moveUp')} aria-label={t('set.moveUp')} onclick={() => moveWidget(keys, w.key, -1)}><Icon name="chevron" size={16} /></button>
      <button class="ghost nav down" disabled={i === all.length - 1} title={t('set.moveDown')} aria-label={t('set.moveDown')} onclick={() => moveWidget(keys, w.key, 1)}><Icon name="chevron" size={16} /></button>
      <input type="checkbox" role="switch" aria-label={w.widget?.name ?? t('lib.continueReading')} checked={isShown(w.key)} onchange={(e) => showWidget(w.key, e.currentTarget.checked)} />
    </li>
  {/each}
</ul>

<style>
  ul { list-style: none; margin: 0 0 0.6rem; padding: 0; display: flex; flex-direction: column; }
  li { display: flex; align-items: center; gap: 0.15rem; min-height: 40px; font-size: 0.88rem; }
  .who { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 0.5rem; }
  .from { color: var(--muted); font-size: 0.78rem; }
  li input { margin-left: 0.5rem; }
  .up > :global(svg) { rotate: -90deg; }
  .down > :global(svg) { rotate: 90deg; }
</style>
