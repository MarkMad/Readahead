<script lang="ts">
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import Icon from './Icon.svelte'

  // A page's search field.
  let {
    query = $bindable(),
    placeholder = t('ui.search'),
    label = placeholder,
    filled = !!query,
    onClear,
  }: {
    query: string
    placeholder?: string
    /** What it searches, where the placeholder does not say. */
    label?: string
    /** There is something to clear, if only filters: it has its cross. The browser's own is there only while typing. */
    filled?: boolean
    onClear?: () => void
  } = $props()

  let input: HTMLInputElement

  /** On a phone that is the end of the search, and the keyboard goes; with a mouse the next words can be typed. */
  function clear() {
    query = ''
    onClear?.()
    if (isMobile) input.blur()
    else input.focus()
  }
</script>

<label class="search">
  <Icon name="search" size={15} />
  <input type="search" {placeholder} title={label} aria-label={label} bind:value={query} bind:this={input} />
  {#if filled}<button type="button" class="clear" aria-label={t('ui.clear')} title={t('ui.clear')} onclick={clear}><Icon name="close" size={14} /></button>{/if}
</label>

<style>
  .search {
    display: flex; align-items: center; gap: 0.5rem; height: 36px; padding: 0 0.9rem; border-radius: 999px;
    flex: 1 1 0; min-width: 0; max-width: 320px;
    color: var(--muted); background: color-mix(in srgb, var(--fg) 7%, transparent);
    border: 1px solid transparent; transition: border-color 120ms ease, background-color 120ms ease;
  }
  .search:focus-within { border-color: color-mix(in srgb, var(--fg) 22%, transparent); background: transparent; }
  input {
    width: 100%; min-width: 0; border: none; outline: none; background: transparent; color: var(--fg); font: inherit;
    font-size: 0.85rem;
  }
  input::-webkit-search-cancel-button { display: none; }
  .clear { display: grid; flex-shrink: 0; place-items: center; width: 26px; height: 26px; margin-right: -0.4rem; padding: 0; border: none; border-radius: 50%; color: var(--muted); background: none; }
  .clear:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 9%, transparent); }
  :global(html.mobile) .clear { width: 40px; height: 44px; margin-right: -0.85rem; background: none; }
  :global(html.mobile) .search { height: 46px; max-width: none; gap: 0.65rem; padding: 0 1.1rem; }
  :global(html.mobile) input { font-size: 1rem; }
</style>
