<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import TagMenu from './TagMenu.svelte'
  import { bookMenu, openMenuAtPointer } from '../ui/menuState.svelte'
  import { hasTag, type TagAction } from './folders'

  let {
    tags,
    picked = $bindable(),
    canMerge,
    onAct,
  }: { tags: string[]; picked: string[]; canMerge: boolean; onAct: (action: TagAction, tag: string) => void } = $props()

  const toggle = (tag: string) =>
    (picked = hasTag(picked, tag) ? picked.filter((t) => t.toLowerCase() !== tag.toLowerCase()) : [...picked, tag])
</script>

<!-- The tags in use here; picking several shows the books that have all of them. -->
{#if tags.length}
  <div class="tags" role="group" aria-label={t('tags.filter')}>
    <Icon name="tag" size={14} />
    {#each tags as tag (tag.toLowerCase())}
      <button
        aria-pressed={hasTag(picked, tag)}
        class:on={hasTag(picked, tag)}
        onclick={() => toggle(tag)}
        oncontextmenu={(e) => openMenuAtPointer(`tag:${tag}`, e)}>{tag}</button
      >
      {#if bookMenu.id === `tag:${tag}`}<TagMenu {canMerge} onPick={(action) => onAct(action, tag)} />{/if}
    {/each}
    {#if picked.length}<button class="clear" onclick={() => (picked = [])}>{t('tags.clear')}</button>{/if}
  </div>
{/if}

<style>
  .tags { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; margin: -0.4rem 0 1.1rem; color: var(--muted); }
  button {
    height: 26px; padding: 0 0.65rem; font-size: 0.78rem; border: none; border-radius: 999px;
    background: color-mix(in srgb, var(--fg) 6%, transparent); color: var(--fg);
    -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 12%, transparent); }
  button.on, button.on:hover { background: var(--fg); color: var(--bg); }
  .clear { background: transparent; color: var(--muted); }
</style>
