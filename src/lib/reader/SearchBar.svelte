<script lang="ts" module>
  export interface SearchGroup {
    label: string
    items: { cfi: string; excerpt: { pre: string; match: string; post: string } }[]
  }
</script>

<script lang="ts">
  import { t } from '../i18n'
  import { tick, untrack } from 'svelte'
  import { isMobile } from '../platform/platform'
  import Icon from '../ui/Icon.svelte'
  import { dropDown } from '../ui/motion'

  // Searching a book: a line in the title bar that stays while you go through what it found, with the list of matches
  // under it when wanted. With a mouse it grows out of the search button; on a phone it takes the whole bar.
  let {
    query,
    results,
    searching,
    at,
    listOpen,
    matchCase,
    wholeWords,
    onOptions,
    onSubmit,
    onStep,
    onPick,
    onToggleList,
    onClose,
  }: {
    /** What the results are for. */
    query: string
    results: SearchGroup[]
    searching: boolean
    /** The match gone to, counted through all groups; -1 before the first. */
    at: number
    listOpen: boolean
    /** Only matches with the same capital letters. */
    matchCase: boolean
    /** Only whole words, not parts of longer ones. */
    wholeWords: boolean
    onOptions: (o: { matchCase: boolean; wholeWords: boolean }) => void
    onSubmit: (text: string) => void
    onStep: (by: 1 | -1) => void
    onPick: (index: number) => void
    onToggleList: () => void
    onClose: () => void
  } = $props()

  let text = $state(untrack(() => query))
  let input = $state<HTMLInputElement>()
  let list = $state<HTMLElement>()
  const found = $derived(results.reduce((n, g) => n + g.items.length, 0))
  /** Each group with the number of the matches before it. */
  const groups = $derived(
    results.reduce<(SearchGroup & { from: number })[]>((all, g) => {
      const last = all.at(-1)
      all.push({ ...g, from: last ? last.from + last.items.length : 0 })
      return all
    }, []),
  )
  /** The results shown are those of what is in the field. */
  const current = $derived(!!query && text.trim() === query)

  // Opened to type in. When it comes with words in it (from the library's search), a phone's keyboard would only cover the page.
  const ready = untrack(() => !!query)
  $effect(() => {
    if (!(isMobile && ready)) input?.focus()
  })
  // Opening the list again shows the match you are at.
  $effect(() => {
    if (!listOpen || !list) return
    tick().then(() => list?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' }))
  })

  /** An option searches again; the field keeps the keyboard, so Enter still goes through the matches. */
  function setOption(o: { matchCase: boolean; wholeWords: boolean }) {
    onOptions(o)
    input?.focus()
  }

  function onKey(e: KeyboardEvent) {
    e.stopPropagation()
    if (e.key === 'Escape') return onClose()
    if (e.key !== 'Enter') return
    e.preventDefault()
    // As in a browser: Enter again goes on to the next match (Shift: the one before).
    if (current && !listOpen && found) onStep(e.shiftKey ? -1 : 1)
    else {
      onSubmit(text.trim())
      // A phone's keyboard would cover half of the list.
      if (matchMedia('(pointer: coarse)').matches) input?.blur()
    }
  }
</script>

<div class="search" role="search">
  <div class="line">
    <label class="field">
      <Icon name="search" size={15} />
      <input
        bind:this={input}
        bind:value={text}
        type="search"
        enterkeyhint="search"
        placeholder={t('find.placeholder')}
        aria-label={t('find.placeholder')}
        onkeydown={onKey}
      />
      <button
        class="opt"
        class:on={matchCase}
        aria-pressed={matchCase}
        onclick={() => setOption({ matchCase: !matchCase, wholeWords })}
        title={t('find.case')}
        aria-label={t('find.case')}>Aa</button
      >
      <button
        class="opt words"
        class:on={wholeWords}
        aria-pressed={wholeWords}
        onclick={() => setOption({ matchCase, wholeWords: !wholeWords })}
        title={t('find.words')}
        aria-label={t('find.words')}>ab</button
      >
    </label>
    {#if current}
      <button class="count" onclick={onToggleList} aria-expanded={listOpen} title={t('find.list')}>
        {at >= 0 ? `${at + 1}/${found}` : found}{searching ? '…' : ''}
      </button>
      <button class="step back" disabled={!found} onclick={() => onStep(-1)} aria-label={t('find.prev')} title="{t('find.prevKey')} (Shift+Enter)">
        <Icon name="chevron" size={18} />
      </button>
      <button class="step" disabled={!found} onclick={() => onStep(1)} aria-label={t('find.next')} title="{t('find.nextKey')} (Enter)">
        <Icon name="chevron" size={18} />
      </button>
    {/if}
    <button class="step shut" onclick={onClose} aria-label={t('find.close')} title="{t('ui.close')} (Esc)">
      <Icon name="close" size={16} />
    </button>
  </div>

  {#if listOpen && query}
    <div class="list" bind:this={list} transition:dropDown>
      {#if query.length < 2}
        <p class="empty">{t('find.twoLetters')}</p>
      {:else}
        {#each groups as g (g.from)}
          <h3>{g.label || t('find.untitledSection')}</h3>
          {#each g.items as r, i (r.cfi)}
            <button class="match" class:current={g.from + i === at} aria-current={g.from + i === at} onclick={() => onPick(g.from + i)}>
              {r.excerpt.pre}<mark>{r.excerpt.match}</mark>{r.excerpt.post}
            </button>
          {/each}
        {/each}
        {#if searching}<p class="empty">{t('find.searching')}</p>{:else if !found}<p class="empty">{t('find.nothing')}</p>{/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  /* In the title bar: the field grows out to the left of where the button was, and the list hangs under it. */
  .search { position: relative; width: min(440px, 46vw); color: var(--fg); animation: widen 180ms ease-out; }
  @keyframes widen { from { clip-path: inset(0 0 0 100%); } to { clip-path: inset(0); } }
  .line { display: flex; align-items: center; gap: 0.15rem; }
  .field {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.5rem; height: 32px; padding: 0 0.75rem; border-radius: 999px;
    color: var(--muted); background: color-mix(in srgb, var(--fg) 7%, transparent);
  }
  input { flex: 1; width: 100%; min-width: 0; border: none; outline: none; background: transparent; color: var(--fg); font: inherit; font-size: 0.9rem; }
  input::-webkit-search-cancel-button { display: none; }
  /* The options sit at the end of the field: faint until turned on. */
  .opt {
    flex-shrink: 0; height: 24px; min-width: 26px; padding: 0 0.3rem; margin-right: -0.4rem; border-radius: 6px;
    font-size: 0.78rem; font-weight: 600; color: var(--muted); transition: background 120ms ease, color 120ms ease;
  }
  .opt + .opt { margin-left: -0.3rem; }
  .opt.words { text-decoration: underline; text-underline-offset: 3px; text-decoration-thickness: 1px; }
  .opt:hover { background: color-mix(in srgb, var(--fg) 9%, transparent); color: var(--fg); }
  .opt.on { background: color-mix(in srgb, var(--accent) 22%, transparent); color: var(--fg); }
  button { border: none; background: transparent; color: var(--fg); min-height: 0; }
  button:disabled { opacity: 0.3; cursor: default; }
  .count { flex-shrink: 0; padding: 0 0.45rem; height: 32px; border-radius: 8px; font-size: 0.8rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .step { display: grid; place-items: center; flex-shrink: 0; width: 32px; height: 32px; padding: 0; border-radius: 50%; }
  .step:hover:not(:disabled), .count:hover { background: color-mix(in srgb, var(--fg) 9%, transparent); color: var(--fg); }
  /* The icon points right: the next match is below, the one before above. */
  .step :global(svg) { rotate: 90deg; }
  .step.back :global(svg) { rotate: -90deg; }
  .step.shut :global(svg) { rotate: none; }

  .list {
    position: absolute; top: calc(100% + 8px); right: 0; width: 100%; min-width: 340px; max-height: min(70vh, 560px); overflow-y: auto;
    box-sizing: border-box; padding: 0 0.4rem 0.5rem; border-radius: 14px; background: var(--bg); user-select: none;
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent); box-shadow: 0 12px 34px rgb(0 0 0 / 0.22);
  }
  h3 { margin: 0.8rem 0.5rem 0.25rem; font-size: 0.75rem; font-weight: 600; color: var(--muted); }
  .match {
    display: block; width: 100%; padding: 0.5rem 0.6rem; border-radius: 10px; text-align: left; font-size: 0.85rem; line-height: 1.4;
  }
  .match:hover { background: color-mix(in srgb, var(--fg) 7%, transparent); color: var(--fg); }
  .match.current { background: color-mix(in srgb, var(--accent) 13%, transparent); }
  mark { background: color-mix(in srgb, var(--accent) 35%, transparent); color: inherit; border-radius: 2px; padding: 0 1px; }
  .empty { margin: 1.2rem; text-align: center; color: var(--muted); font-size: 0.85rem; }

  /* A narrow window: the line has the bar to itself. */
  @media (max-width: 720px) {
    .search { width: 100%; }
    .list { min-width: 0; }
  }

  /* A phone: the line is the whole bar, and the list covers the page below it. */
  :global(html.mobile) .search { width: 100%; }
  :global(html.mobile) .field { height: 38px; gap: 0.4rem; padding: 0 0.7rem; }
  :global(html.mobile) input { font-size: 0.95rem; }
  :global(html.mobile) .count { height: 38px; padding: 0 0.25rem; }
  :global(html.mobile) .step { width: 34px; height: 38px; }
  :global(html.mobile) .list {
    position: fixed; top: calc(52px + env(safe-area-inset-top)); left: 0; right: 0; bottom: 0; width: auto; min-width: 0;
    max-height: none; border: none; border-radius: 0; box-shadow: none;
  }
  :global(html.mobile) .match { padding: 0.7rem 0.6rem; font-size: 1rem; }
  :global(html.mobile) h3 { font-size: 0.85rem; }
</style>
