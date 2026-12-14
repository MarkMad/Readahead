<script lang="ts">
  import { t } from '../i18n'
  import { tick } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { sidePanel } from './sidePanel'
  import type { TocItem } from '../formats/foliate'

  let {
    toc,
    current,
    pages,
    onGo,
    onClose,
  }: {
    toc: TocItem[] | null | undefined
    /** href of the chapter on screen. */
    current: string
    /** The page each chapter starts on, by href. */
    pages: Map<string, number>
    onGo: (href: string) => void
    onClose: () => void
  } = $props()

  interface Row {
    label: string
    href: string
    depth: number
    /** Its place in the whole list: two chapters may point to the same spot (as in some PDFs), so not the href. */
    id: number
  }

  const flatten = (items: TocItem[] | null | undefined, depth = 0): Omit<Row, 'id'>[] =>
    (items ?? []).flatMap((i): Omit<Row, 'id'>[] => [
      ...(i.href ? [{ label: i.label.trim(), href: i.href, depth }] : []),
      ...flatten(i.subitems, depth + 1),
    ])

  let filter = $state('')
  const rows = $derived(flatten(toc).map((r, id) => ({ ...r, id })))
  const shown = $derived.by(() => {
    const n = filter.trim().toLowerCase()
    // While filtering, depth means little: list the matches flat.
    return n ? rows.filter((r) => r.label.toLowerCase().includes(n)).map((r) => ({ ...r, depth: 0 })) : rows
  })

  let list: HTMLElement | undefined = $state()
  // Bring the current chapter into view when the panel opens.
  $effect(() => {
    list
    tick().then(() => list?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' }))
  })
</script>

<aside class="panel" aria-label={t('toc.label')} transition:sidePanel={{ from: 'left' }}>
  <header>
    <span class="title">{t('toc.title')}</span>
    <button class="close" aria-label={t('ui.close')} onclick={onClose}><Icon name="close" size={16} /></button>
  </header>

  <div class="body" bind:this={list}>
    {#if rows.length > 6}
      <label class="field">
        <Icon name="search" size={15} />
        <input type="search" placeholder={t('toc.search')} bind:value={filter} />
      </label>
    {/if}

    {#if shown.length}
      <ul>
        {#each shown as r (r.id)}
          <li>
            <button
              class="item"
              class:current={r.href === current}
              aria-current={r.href === current}
              style="padding-left: {0.7 + r.depth * 0.9}rem"
              onclick={() => onGo(r.href)}
            >
              <span class="label">{r.label || t('toc.untitled')}</span>
              {#if pages.has(r.href)}<span class="page">{pages.get(r.href)}</span>{/if}
            </button>
          </li>
        {/each}
      </ul>
    {:else if rows.length}
      <p class="empty">No chapter matches “{filter}”.</p>
    {:else}
      <p class="empty">{t('toc.none')}</p>
    {/if}
  </div>
</aside>

<style>
  .panel {
    position: absolute; top: 46px; /* under the reader's title bar */ left: 0; bottom: 0; z-index: 12; width: min(320px, 90%);
    display: flex; flex-direction: column; background: var(--bg);
    border-right: 1px solid color-mix(in srgb, var(--muted) 28%, transparent);
    box-shadow: 12px 0 32px rgb(0 0 0 / 0.14);
  }

  header { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.6rem 0.5rem 0.9rem; border-bottom: 1px solid color-mix(in srgb, var(--muted) 22%, transparent); }
  .title { flex: 1; font-size: 0.85rem; font-weight: 600; }
  .close { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: none; border-radius: 8px; }
  .close:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }

  .body { flex: 1; min-height: 0; overflow-y: auto; padding: 0.6rem; }
  .field {
    display: flex; align-items: center; gap: 0.5rem; padding: 0 0.65rem; margin-bottom: 0.6rem; height: 34px; border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--muted) 35%, transparent); color: var(--muted);
  }
  .field:focus-within { border-color: var(--accent); }
  .field input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--fg); font: inherit; font-size: 0.85rem; }

  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
  .item {
    display: flex; align-items: baseline; gap: 0.75rem; width: 100%; padding: 0.45rem 0.7rem; border: none; border-radius: 8px; text-align: left;
    font-size: 0.85rem; line-height: 1.3; color: var(--fg);
  }
  .item:hover { background: color-mix(in srgb, var(--fg) 7%, transparent); color: var(--fg); }
  .item.current { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); font-weight: 600; }
  .label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .page { flex-shrink: 0; color: var(--muted); font-size: 0.8em; font-weight: 400; font-variant-numeric: tabular-nums; }
  .item.current .page { color: inherit; }
  .empty { margin: 2rem 1rem; text-align: center; color: var(--muted); font-size: 0.85rem; line-height: 1.5; }

  /* Two thirds of a phone, as the notes panel: the page left beside it is where a tap closes it. */
  :global(html.mobile) .panel { width: min(max(67%, 260px), 440px); top: 52px; }
  :global(html.mobile) .title { font-size: 1.05rem; }
  :global(html.mobile) .close { width: 44px; height: 44px; }
  :global(html.mobile) .field { height: 46px; }
  :global(html.mobile) .field input { font-size: 1rem; }
  :global(html.mobile) .item { padding: 0.85rem 0.8rem; font-size: 1.05rem; }
</style>
