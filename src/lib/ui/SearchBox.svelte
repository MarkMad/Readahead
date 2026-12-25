<script lang="ts">
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import Icon from './Icon.svelte'

  // A page's search field.
  let {
    query = $bindable(),
    placeholder = t('ui.search'),
    label = placeholder,
  }: {
    query: string
    placeholder?: string
    /** What it searches, where the placeholder does not say. */
    label?: string
  } = $props()

  /** Its cross pressed on a phone is the end of the search: the keyboard goes too. ("search" comes with that and Enter.) */
  function onCleared(input: HTMLInputElement) {
    const done = () => isMobile && !input.value && input.blur()
    input.addEventListener('search', done)
    return () => input.removeEventListener('search', done)
  }
</script>

<label class="search">
  <Icon name="search" size={15} />
  <input type="search" {placeholder} title={label} aria-label={label} bind:value={query} {@attach onCleared} />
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
  :global(html.mobile) .search { height: 46px; max-width: none; gap: 0.65rem; padding: 0 1.1rem; }
  :global(html.mobile) input { font-size: 1rem; }
</style>
