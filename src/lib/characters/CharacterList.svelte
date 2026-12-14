<script lang="ts">
  import { t } from '../i18n'
  import { untrack } from 'svelte'
  import { slide } from 'svelte/transition'
  import Icon from '../ui/Icon.svelte'
  import EmptyState from '../ui/EmptyState.svelte'
  import { settings } from '../settings/settings.svelte'
  import { filterCharacters, isPassage, names, quotesOf, type Character } from './characters'

  // A book's characters: a box to find one (forgiving, see characterMatch.ts), and a row each that opens to show who
  // they are. Used over a selection, in the reader's side panel and on the book's page.
  let {
    characters,
    query = $bindable(''),
    open = $bindable<string | null>(null),
    words = '',
    pageOf,
    onEdit,
    onAdd,
    onAlias,
    onPassage,
    onJump,
  }: {
    characters: Character[]
    query?: string
    /** The character shown opened, by id. */
    open?: string | null
    /** Words selected in the book, which can become another name of someone. */
    words?: string
    /** "p. 12" for a 0..1 position in the book, or ''. */
    pageOf?: (progress: number | null) => string
    onEdit?: (c: Character) => void
    /** A new character, named by the text in the box (or nothing). */
    onAdd?: (name: string) => void
    onAlias?: (c: Character, alias: string) => void
    /** The selected words added to them as a quote. */
    onPassage?: (c: Character) => void
    onJump?: (cfi: string) => void
  } = $props()

  const shown = $derived(filterCharacters(query, characters))
  let field = $state<HTMLInputElement>()

  // The first one found opens by itself, so a single match shows who it is straight away.
  let opened = untrack(() => open !== null)
  $effect(() => {
    const first = shown[0]?.id ?? null
    if (!opened) open = first
  })

  function toggle(id: string) {
    opened = true
    open = open === id ? null : id
  }

  const others = (c: Character) => names(c).slice(1)
  const knownAs = (c: Character, w: string) => names(c).some((n) => n.toLowerCase() === w.trim().toLowerCase())
  const where = (c: Character) => {
    if (c.progress == null) return ''
    const page = pageOf?.(c.progress) ?? ''
    return page || `${Math.round(c.progress * 100)}%`
  }
</script>

<div class="characters">
  {#if characters.length > 3 || query}
    <label class="field">
      <Icon name="search" size={15} />
      <input bind:this={field} type="search" placeholder={t('chr.find')} aria-label={t('chr.find')} bind:value={query} />
    </label>
  {/if}
  {#if onAdd && (characters.length || query)}
    <button class="add" onclick={() => onAdd(query.trim())}>
      <Icon name="plus" size={16} />
      <span>{query.trim() ? t('chr.newNamed', { name: query.trim() }) : t('chr.new')}</span>
    </button>
  {/if}

  {#if shown.length}
    <ul>
      {#each shown as c (c.id)}
        {@const isOpen = open === c.id}
        {@const quotes = quotesOf(c)}
        <li class:open={isOpen}>
          <button class="head" aria-expanded={isOpen} onclick={() => toggle(c.id)}>
            <span class="who">
              <strong>{c.name}</strong>
              {#if !isOpen && (c.about || others(c).length)}<span class="line">{c.about || others(c).join(', ')}</span>{/if}
            </span>
            <span class="chev" class:down={isOpen}><Icon name="chevron" size={16} /></span>
          </button>
          {#if isOpen}
            <div class="body" transition:slide={{ duration: settings.animations ? 160 : 0 }}>
              {#if others(c).length}
                <ul class="names">{#each others(c) as n (n)}<li>{n}</li>{/each}</ul>
              {/if}
              {#if c.about}<p class="about">{c.about}</p>{:else if !quotes.length}<p class="empty-about">{t('chr.nothingYet')}</p>{/if}
              {#if quotes.length}
                <ul class="quotes" aria-label={t('chr.quotes')}>
                  {#each quotes as q (q.cfi)}
                    <li>
                      <button disabled={!onJump} onclick={() => onJump?.(q.cfi)} title={onJump ? t('chr.goTo') : undefined}>
                        <span class="quote">{q.text}</span>
                        {#if q.progress != null}<span class="at">{pageOf?.(q.progress) || `${Math.round(q.progress * 100)}%`}</span>{/if}
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
              <div class="actions">
                {#if onEdit}<button onclick={() => onEdit(c)}><Icon name="pencil" size={14} /> Edit</button>{/if}
                {#if onPassage && words.trim()}
                  <button onclick={() => onPassage(c)}><Icon name="notes" size={14} /> {t('chr.addQuote')}</button>
                {/if}
                {#if onAlias && words.trim() && !isPassage(words) && !knownAs(c, words)}
                  <button onclick={() => onAlias(c, words)}><Icon name="plus" size={14} /> “{words.trim()}” is them</button>
                {/if}
                {#if onJump && c.cfi}
                  <button onclick={() => onJump(c.cfi!)}><Icon name="bookmark" size={14} /> First seen {where(c)}</button>
                {/if}
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {:else if characters.length}
    <p class="empty">No character matches “{query.trim()}”.</p>
    <button class="link" onclick={() => ((query = ''), field?.focus())}>Show all {characters.length}</button>
  {:else}
    <EmptyState
      icon="person"
      title={t('chr.none')}
      text={t('chr.noneText')}
      action={onAdd && t('chr.new')}
      onAction={() => onAdd?.('')}
    />
  {/if}
</div>

<style>
  .characters { display: flex; flex-direction: column; gap: 0.5rem; min-height: 0; }
  .field {
    display: flex; align-items: center; gap: 0.5rem; flex-shrink: 0; padding: 0 0.65rem; height: 34px; border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--muted) 35%, transparent); color: var(--muted);
  }
  .field:focus-within { border-color: var(--accent); }
  .field input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--fg); font: inherit; font-size: 0.85rem; }
  .add {
    display: flex; align-items: center; gap: 0.5rem; flex-shrink: 0; width: 100%; padding: 0.55rem 0.7rem; border-radius: 10px;
    border: 1px dashed color-mix(in srgb, var(--muted) 50%, transparent); font-size: 0.85rem; text-align: left;
  }
  .add span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .add:hover { color: var(--accent); border-color: var(--accent); }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.25rem; }
  li { border-radius: 12px; }
  li.open { background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .head {
    display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.55rem 0.6rem 0.55rem 0.7rem; border: none;
    border-radius: 12px; text-align: left; font-size: 0.88rem; color: var(--fg);
  }
  .head:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 6%, transparent); }
  .who { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 0.1rem; }
  .who strong { overflow-wrap: anywhere; }
  /* Who they are, in two lines, readable at a glance without opening them. */
  .line {
    color: color-mix(in srgb, var(--fg) 72%, transparent); font-size: 0.84rem; line-height: 1.4;
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere;
  }
  .chev { display: grid; color: var(--muted); transition: transform 160ms ease; }
  .chev.down { transform: rotate(90deg); }
  .body { padding: 0 0.7rem 0.6rem; font-size: 0.85rem; }
  .names { flex-direction: row; flex-wrap: wrap; gap: 0.3rem; margin-bottom: 0.45rem; }
  .names li { padding: 0.1rem 0.55rem; border-radius: 999px; font-size: 0.78rem; background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .about {
    margin: 0; padding: 0.5rem 0.65rem; border-left: 3px solid var(--accent); border-radius: 0 8px 8px 0;
    font-size: 0.95rem; line-height: 1.55; color: var(--fg); white-space: pre-wrap; overflow-wrap: anywhere;
    background: color-mix(in srgb, var(--fg) 4%, transparent);
  }
  .quotes { margin-top: 0.5rem; gap: 0.3rem; }
  .quotes button {
    display: flex; flex-direction: column; align-items: flex-start; gap: 0.2rem; width: 100%; padding: 0.45rem 0.6rem; border: none;
    border-radius: 8px; text-align: left; color: var(--fg); background: color-mix(in srgb, var(--accent) 9%, transparent);
  }
  .quotes button:not(:disabled):hover { color: var(--fg); background: color-mix(in srgb, var(--accent) 17%, transparent); }
  .quote {
    font-style: italic; line-height: 1.45; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 4; line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden;
  }
  .quote::before { content: '“'; }
  .quote::after { content: '”'; }
  .at { font-size: 0.75rem; color: var(--muted); }
  .empty-about { margin: 0; color: var(--muted); font-size: 0.8rem; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.55rem; }
  .actions button {
    display: flex; align-items: center; gap: 0.3rem; max-width: 100%; padding: 0.25rem 0.7rem; border: none; border-radius: 999px;
    font-size: 0.78rem; background: color-mix(in srgb, var(--fg) 8%, transparent);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .actions button:hover { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .empty { margin: 1rem 0.5rem 0.2rem; text-align: center; color: var(--muted); font-size: 0.85rem; line-height: 1.5; }
  .link { align-self: center; padding: 0; border: none; background: none; color: var(--accent); font-size: 0.85rem; }

  :global(html.mobile) .field { height: 46px; }
  :global(html.mobile) .field input { font-size: 1rem; }
  :global(html.mobile) .add { padding: 0.8rem; font-size: 1rem; }
  :global(html.mobile) .head { padding: 0.75rem 0.6rem 0.75rem 0.8rem; font-size: 1rem; }
  :global(html.mobile) .line { font-size: 0.92rem; }
  :global(html.mobile) .body { font-size: 0.95rem; }
  :global(html.mobile) .about { font-size: 1.02rem; }
  :global(html.mobile) .actions button { min-height: 36px; padding: 0 0.8rem; font-size: 0.88rem; }
  :global(html.mobile) .link { min-height: 0; }
</style>
