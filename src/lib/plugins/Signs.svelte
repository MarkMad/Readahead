<script lang="ts">
  import Icon from '../ui/Icon.svelte'
  import { iconOf, openSign, signsIn } from './plugins.svelte'

  // What plugins have at words in a book, such as a recording: a button for each, which opens it.
  let { bookId, cfi, onOpen }: { bookId: string; cfi: string; onOpen?: () => void } = $props()

  const signs = $derived(signsIn(bookId).get(cfi) ?? [])
</script>

{#if signs.length}
  <div class="signs">
    {#each signs as s}
      <button title={s.by.name === s.by.from ? s.by.name : `${s.by.name} (${s.by.from})`} onclick={() => (onOpen?.(), openSign(s))}>
        <Icon name={iconOf(s.by)} size={15} />
        <span>{s.by.name}</span>
        {#if s.label}<small>{s.label}</small>{/if}
      </button>
    {/each}
  </div>
{/if}

<style>
  /* It takes the width there is, and never asks for more. */
  .signs { display: flex; flex-wrap: wrap; gap: 0.35rem; box-sizing: border-box; width: 0; min-width: 100%; padding: var(--room, 0 0.7rem 0.55rem); }
  button {
    display: inline-flex; align-items: center; gap: 0.35rem; max-width: 100%; height: 28px; min-height: 0; padding: 0 0.7rem 0 0.55rem; border: none;
    border-radius: 999px; font-size: 0.8rem; color: var(--fg); background: color-mix(in srgb, var(--accent) 13%, transparent);
  }
  button:hover { color: var(--fg); background: color-mix(in srgb, var(--accent) 24%, transparent); }
  button :global(svg) { flex-shrink: 0; color: var(--accent); }
  span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { flex-shrink: 0; font-size: inherit; color: var(--muted); font-variant-numeric: tabular-nums; }
  :global(html.mobile) button { height: 38px; padding: 0 0.95rem 0 0.75rem; font-size: 0.92rem; }
</style>
