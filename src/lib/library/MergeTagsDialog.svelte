<script lang="ts">
  import { t } from '../i18n'
  import { untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import { MAX_TAG_NAME } from './folders'

  let {
    tag,
    others,
    onMerge,
    onCancel,
  }: {
    /** The tag that was held. */
    tag: string
    /** Every other tag in the library. */
    others: string[]
    /** `from` includes the held tag; `to` is what they all become. */
    onMerge: (from: string[], to: string) => void
    onCancel: () => void
  } = $props()

  let picked = $state<string[]>([])
  let name = $state(untrack(() => tag))
  let error = $state('')

  const toggle = (t: string) => {
    picked = picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t]
    error = ''
  }

  function merge() {
    if (!picked.length) return (error = t('tags.pickMerge'))
    if (!name.trim()) return (error = t('tags.enterName'))
    onMerge([tag, ...picked], name)
  }
</script>

<Dialog title={t('tags.mergeTitle', { tag })} width={400} onClose={onCancel} action={{ label: t('tags.merge'), run: merge }}>
  <div class="chips">
    {#each others as t (t)}
      <button type="button" aria-pressed={picked.includes(t)} class:on={picked.includes(t)} onclick={() => toggle(t)}>{t}</button>
    {/each}
  </div>
  <label>
    <span class="field-label">{t('tags.mergedName')}</span>
    <input
      class="filled"
      type="text"
      bind:value={name}
      oninput={() => (error = '')}
      onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), merge())}
      maxlength={MAX_TAG_NAME}
    />
  </label>
  {#if error}<p role="alert">{error}</p>{/if}
</Dialog>

<style>
  .chips { display: flex; flex-wrap: wrap; gap: 0.35rem; max-height: 35vh; overflow-y: auto; }
  .chips button {
    min-height: 30px; padding: 0 0.75rem; font-size: 0.85rem; border: none; border-radius: 999px;
    background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); overflow-wrap: anywhere;
  }
  .chips button.on, .chips button.on:hover { background: var(--fg); color: var(--bg); }
  label { display: flex; flex-direction: column; gap: 0.35rem; }
  p { margin: 0; padding-left: 0.2rem; font-size: 0.82rem; color: var(--danger); }
</style>
