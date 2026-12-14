<script lang="ts">
  import { t } from '../i18n'
  import { untrack } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import Sheet from '../ui/Sheet.svelte'
  import { openLink } from '../platform/links'
  import { previews, searchEngines, searchWith, type Preview } from './lookup'

  // Searching for selected words: what Wikipedia says, right here, and the search engines (the usual one first) a tap
  // away in the browser.
  let { words, language, onClose }: { words: string; language: string; onClose: () => void } = $props()

  let query = $state(untrack(() => words))
  /** What the results are for: the field is searched on Enter, not on every key. */
  let asked = $state(untrack(() => words))
  let results = $state<Preview[] | null>(null)
  let failed = $state(false)
  const engines = $derived(searchEngines())

  $effect(() => {
    const stop = new AbortController()
    results = null
    failed = false
    previews(asked, language, stop.signal).then(
      (r) => (results = r),
      (e) => {
        if (stop.signal.aborted) return
        console.warn('No preview', e)
        failed = true
      },
    )
    return () => stop.abort()
  })
</script>

<!-- Escape is the reader's: it closes what is on top. -->
<Sheet label={t('look.search')} {onClose} escape={false} layer={46}>
  <div class="body">
    <form
      onsubmit={(e) => {
        e.preventDefault()
        if (query.trim()) asked = query.trim()
      }}
    >
      <label class="field"><Icon name="search" size={15} /><input type="search" enterkeyhint="search" aria-label={t('look.searchFor')} bind:value={query} /></label>
      <button type="button" class="close" aria-label={t('ui.close')} onclick={onClose}><Icon name="close" size={16} /></button>
    </form>

    <h3>Wikipedia <span>{language}</span></h3>
    <ul>
      {#each results ?? [] as r (r.url)}
        <li>
          <button onclick={() => openLink(r.url)}>
            <span class="about"><strong>{r.title}</strong><span>{r.text}</span></span>
            {#if r.image}<img src={r.image} alt="" />{/if}
          </button>
        </li>
      {/each}
    </ul>
    {#if failed}<p class="state">{t('look.noReach')}</p>
    {:else if !results}<p class="state">{t('look.searching')}</p>
    {:else if !results.length}<p class="state">{t('look.nothing')}</p>{/if}

    <div class="engines" role="group" aria-label={t('look.inBrowser')}>
      <span>{t('look.openIn')}</span>
      {#each engines as engine (engine.id)}
        <button onclick={() => searchWith(engine, query.trim() || asked, language)}>{engine.label} ↗</button>
      {/each}
    </div>
  </div>
</Sheet>

<style>
  .body { display: flex; flex-direction: column; gap: 0.6rem; min-height: 0; padding: 0 0.8rem 0.6rem; }
  form { display: flex; gap: 0.4rem; }
  .field {
    display: flex; flex: 1; min-width: 0; align-items: center; gap: 0.5rem; padding: 0 0.7rem; height: 38px; border-radius: 19px;
    background: color-mix(in srgb, var(--fg) 7%, transparent); color: var(--muted);
  }
  .field input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--fg); font: inherit; }
  .close { display: grid; place-items: center; width: 38px; padding: 0; border: none; border-radius: 50%; }
  h3 { margin: 0 0.4rem -0.3rem; font-size: 0.85rem; }
  h3 span { color: var(--muted); font-weight: 400; }
  .engines {
    display: flex; flex-shrink: 0; align-items: center; gap: 0.35rem; overflow-x: auto; scrollbar-width: none; padding-top: 0.55rem;
    border-top: 1px solid color-mix(in srgb, var(--muted) 22%, transparent);
  }
  .engines > span { flex-shrink: 0; color: var(--muted); font-size: 0.8rem; }
  .engines button {
    flex-shrink: 0; padding: 0.3rem 0.8rem; border: none; border-radius: 999px; font-size: 0.85rem;
    background: color-mix(in srgb, var(--fg) 7%, transparent);
  }
  ul { margin: 0; padding: 0; list-style: none; overflow-y: auto; min-height: 0; }
  li button {
    display: flex; align-items: flex-start; gap: 0.7rem; width: 100%; padding: 0.55rem 0.4rem; border: none; border-radius: 10px; text-align: left;
  }
  li button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .about { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 0.15rem; }
  .about span {
    color: var(--muted); font-size: 0.82rem; line-height: 1.4;
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  img { width: 48px; height: 48px; flex-shrink: 0; object-fit: cover; border-radius: 8px; }
  .state { margin: 0; text-align: center; color: var(--muted); font-size: 0.75rem; }
</style>
