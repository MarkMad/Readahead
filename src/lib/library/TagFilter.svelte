<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import TagMenu from './TagMenu.svelte'
  import TagViews from './TagViews.svelte'
  import { settings } from '../settings/settings.svelte'
  import { bookMenu, openMenuAtPointer, toggleMenuAtButton } from '../ui/menuState.svelte'
  import { animDuration, fold } from '../ui/motion'
  import { hasTag, type TagAction } from './folders'

  // The tags in use here; picking several shows the books that have all of them. They are on one line that
  // scrolls sideways, or on as many as they need, or are behind a button with their number, beside which the picked ones stay.
  let {
    tags,
    picked = $bindable(),
    canMerge,
    onAct,
  }: { tags: string[]; picked: string[]; canMerge: boolean; onAct: (action: TagAction, tag: string) => void } = $props()

  const view = $derived(settings.tagsView)
  /** Collapsed, and unfolded for now. */
  let open = $state(false)

  function toggle(tag: string, e: MouseEvent) {
    picked = hasTag(picked, tag) ? picked.filter((t) => t.toLowerCase() !== tag.toLowerCase()) : [...picked, tag]
    if (view === 'line') (e.currentTarget as Element).scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: settings.animations ? 'smooth' : 'auto' })
  }

  // From one view to another it grows or shrinks, and the books below move along.
  let box = $state<HTMLElement>()
  let was = 0
  $effect.pre(() => {
    void view
    was = box?.offsetHeight ?? 0
  })
  $effect(() => {
    void view
    open = false
    const to = box?.offsetHeight ?? 0
    const duration = animDuration(260)
    // It is gone where no book has a tag: a folder may have none.
    if (box && was && to !== was && duration) box.animate([{ height: `${was}px`, overflow: 'clip' }, { height: `${to}px`, overflow: 'clip' }], { duration, easing: 'cubic-bezier(0.3, 0.9, 0.2, 1)' })
  })

  /** The one line: whether there is more of it at either end, where it fades out. */
  let line = $state<HTMLElement>()
  let width = $state(0)
  let more = $state({ left: false, right: false })
  function look() {
    if (line) more = { left: line.scrollLeft > 2, right: line.scrollLeft < line.scrollWidth - line.clientWidth - 2 }
  }
  $effect(() => {
    void [tags, width, picked.length]
    look()
  })
  /** A mouse has only a wheel to go along it with. At its end the wheel is the page's again. */
  function onwheel(e: WheelEvent) {
    if (!line || !e.deltaY || e.deltaX || e.shiftKey || e.ctrlKey) return
    const from = line.scrollLeft
    line.scrollLeft += e.deltaY
    if (line.scrollLeft !== from) e.preventDefault()
  }
</script>

{#snippet chips(some: string[])}
  {#each some as tag (tag.toLowerCase())}
    <button class="tag" aria-pressed={hasTag(picked, tag)} class:on={hasTag(picked, tag)} onclick={(e) => toggle(tag, e)} oncontextmenu={(e) => openMenuAtPointer(`tag:${tag}`, e)}>{tag}</button>
  {/each}
{/snippet}

{#if tags.length}
  <div class="tags {view}" role="group" aria-label={t('tags.filter')} bind:this={box}>
    <div class="row">
      <button class="how" aria-haspopup="menu" aria-expanded={bookMenu.id === 'tags'} aria-label={t('tags.view')} title={t('tags.view')} onclick={(e) => toggleMenuAtButton('tags', e)}><Icon name="tag" size={14} /></button>
      {#if view === 'line'}
        <div class="line" class:left={more.left} class:right={more.right} bind:this={line} bind:clientWidth={width} onscroll={look} {onwheel}>{@render chips(tags)}</div>
      {:else if view === 'collapsed'}
        <button class="all" aria-expanded={open} onclick={() => (open = !open)}>{t('tags.count', { n: tags.length })} <Icon name="chevronDown" size={13} /></button>
        {#if !open}{@render chips(picked)}{/if}
      {:else}
        {@render chips(tags)}
      {/if}
      {#if picked.length}<button class="clear" onclick={() => (picked = [])}>{t('tags.clear')}</button>{/if}
    </div>
    {#if view === 'collapsed' && open}<div class="row rest" transition:fold>{@render chips(tags)}</div>{/if}
  </div>
{/if}

<!-- Not beside its tag: the one line would cut it off. -->
{#each tags as tag (tag.toLowerCase())}
  {#if bookMenu.id === `tag:${tag}`}<TagMenu {canMerge} onPick={(action) => onAct(action, tag)} />{/if}
{/each}
{#if bookMenu.id === 'tags'}<Menu><TagViews /></Menu>{/if}

<style>
  .tags { margin: -0.4rem 0 1.1rem; color: var(--muted); }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; }
  .rest { padding-top: 0.4rem; }
  button {
    height: 22px; min-height: 0; padding: 0 0.6rem; font-size: 0.75rem; border: none; border-radius: 999px;
    background: color-mix(in srgb, var(--fg) 6%, transparent); color: var(--fg);
    -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 12%, transparent); }
  button.on, button.on:hover { background: var(--fg); color: var(--bg); }
  .clear { flex-shrink: 0; background: transparent; color: var(--muted); }
  .how { display: grid; flex-shrink: 0; place-items: center; width: 24px; margin-left: -6px; padding: 0; background: transparent; color: var(--muted); }
  .how[aria-expanded='true'] { color: var(--fg); background: color-mix(in srgb, var(--fg) 12%, transparent); }
  /* A finger needs more than what is seen. */
  :global(html.mobile) .tags button { position: relative; height: 32px; min-height: 0; padding-inline: 0.8rem; font-size: 0.82rem; }
  :global(html.mobile) .tags .how { width: 32px; padding: 0; }
  :global(html.mobile) .tags button::after { content: ''; position: absolute; inset: -3px 0; }
  :global(html.mobile) .tags :is(.how, .all, .clear, .line > .tag)::after { inset: -6px 0; }
  :global(html.mobile) .row > .line { padding-block: 6px; margin-block: -6px; }
  .all { display: inline-flex; align-items: center; gap: 0.3rem; }
  .all > :global(svg) { transition: rotate 200ms ease; }
  .all[aria-expanded='true'] > :global(svg) { rotate: 180deg; }

  .tags.line > .row { flex-wrap: nowrap; }
  .row > .line {
    --l: 0px; --r: 0px; display: flex; flex: 0 1 auto; gap: 0.3rem; min-width: 0; overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain;
    mask-image: linear-gradient(to right, transparent, #000 var(--l), #000 calc(100% - var(--r)), transparent);
  }
  .row > .line.left { --l: 28px; }
  .row > .line.right { --r: 28px; }
  .line > .tag { flex-shrink: 0; white-space: nowrap; }
</style>
