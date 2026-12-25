<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../i18n'
  import { SearchBox } from '../ui'
  import Icon from '../ui/Icon.svelte'
  import { nearEnd } from '../ui/nearEnd'
  import { coverUrl, titleHue, type Book } from './library'
  import { visibleBooks } from './libraryView'
  import { ticked, toggle, withThese, type Picked, type Shelf } from './searchScope'
  import { fold } from './searchWords'

  // Which books to search in: all, whole folders, or one by one. The list has a search of its own, which begins with
  // what is written after "for:".
  let {
    books,
    shelves,
    rest,
    picked,
    onPick,
    onDone,
  }: {
    books: Book[]
    shelves: Shelf[]
    /** What is written after "for:". */
    rest: string
    picked: Picked
    onPick: (picked: Picked) => void
    onDone: () => void
  } = $props()

  let query = $derived(rest)
  const q = $derived(fold(query.trim()))
  const everything = $derived(books.map((b) => b.id))
  const allFits = $derived(!q || [t('search.allBooks'), 'all books'].some((name) => fold(name).startsWith(q)))
  const folders = $derived(q ? shelves.filter((s) => fold(s.folder.name).includes(q)) : shelves)
  // Those already picked come first. Picking one more moves nothing.
  const before = untrack(() => picked)
  /** Searched for: the closest name comes first. */
  const near = (b: Book) => (!q ? 0 : fold(b.title) === q ? 0 : fold(b.title).startsWith(q) ? 1 : 2)
  const list = $derived(
    visibleBooks(books, query, 'recent', []).sort((a, b) => near(a) - near(b) || Number(before.has(b.id)) - Number(before.has(a.id))),
  )

  /** Enter: the first in the list. */
  export function pickFirst() {
    const ids = allFits ? everything : (folders[0]?.ids ?? (list[0] && [list[0].id]))
    if (ids) onPick(withThese(picked, ids))
    return !!ids
  }

  let finder: HTMLDivElement
  export const focusSearch = () => finder.querySelector('input')?.focus()
  /** Enter there picks the first, and the next one can be looked for. */
  function onFindKey(e: KeyboardEvent) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    if (!q) onDone()
    else if (pickFirst()) query = ''
  }

  // A long list is made as it is scrolled to.
  const STEP = 60
  let most = $state(STEP)
  $effect(() => {
    void query
    most = STEP
  })
</script>

{#snippet tick(state: 'all' | 'some' | 'none')}
  <span class="tick" class:on={state !== 'none'}>{#if state !== 'none'}<Icon name={state === 'all' ? 'check' : 'minus'} size={14} />{/if}</span>
{/snippet}
{#snippet row(ids: string[], name: string, about: string, icon: 'book' | 'folder' | null, book: Book | null, depth: number)}
  {@const state = ticked(picked, ids)}
  <button class="hit" role="checkbox" aria-checked={state === 'some' ? 'mixed' : state === 'all'} style:--depth={depth} onclick={() => onPick(toggle(picked, ids))}>
    {#if icon}<span class="sign"><Icon name={icon} size={20} /></span>
    {:else if book && coverUrl(book)}<img src={coverUrl(book)} alt="" loading="lazy" />
    {:else}<i class="blank" style:background="hsl({titleHue(name)} 35% 45%)"></i>{/if}
    <span class="lines"><span class="one">{name}</span>{#if about}<small class="one">{about}</small>{/if}</span>
    {@render tick(state)}
  </button>
{/snippet}

<div class="top">
  <div class="line">
  <span class="name">{t('search.which')}{#if picked.size}<span class="n">{t('lib.books', { n: picked.size })}</span>{/if}</span>
  <button class="done" onclick={onDone}>{t('edit.done')}</button>
  </div>
  <!-- svelte-ignore a11y_no_static_element_interactions (Enter in its field) -->
  <div class="finder" bind:this={finder} onkeydown={onFindKey} oninput={(e) => e.stopPropagation()}><SearchBox bind:query placeholder={t('search.findBook')} /></div>
</div>
{#if allFits}{@render row(everything, t('search.allBooks'), t('lib.books', { n: books.length }), 'book', null, 0)}{/if}
{#if folders.length}
  <h4>{t('search.folders')}</h4>
  {#each folders as s (s.folder.id)}{@render row(s.ids, s.folder.name, t('lib.books', { n: s.ids.length }), 'folder', null, q ? 0 : s.depth - 1)}{/each}
{/if}
{#if list.length}
  {@const ids = list.map((b) => b.id)}
  <h4>
    {t('search.books')}
    {#if q && list.length > 1}<button class="these" onclick={() => onPick(toggle(picked, ids))}>{ticked(picked, ids) === 'all' ? t('search.none') : t('search.all', { n: list.length })}</button>{/if}
  </h4>
  {#each list.slice(0, most) as b (b.id)}{@render row([b.id], b.title, b.author, null, b, 0)}{/each}
  {#if most < list.length}{#key most}<span {@attach nearEnd(() => (most += STEP))}></span>{/key}{/if}
{/if}
{#if !allFits && !folders.length && !list.length}<p>{t('lib.noMatch')}</p>{/if}

<style>
  button { border: none; background: none; color: var(--fg); font: inherit; }
  /* It stays while the list goes by under it. */
  .top {
    position: sticky; top: calc(-1 * var(--pad)); z-index: 1; margin-top: calc(-1 * var(--pad)); padding: var(--pad) var(--side) 0.45rem; background: var(--surface);
  }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  .finder { display: flex; margin-top: 0.5rem; }
  .finder :global(.search) { max-width: none; }
  .name { display: flex; align-items: baseline; gap: 0.6rem; min-width: 0; font-size: 0.9rem; font-weight: 600; }
  .n { font-size: 0.8rem; font-weight: 400; color: var(--muted); }
  .done { padding: 0.35rem 0.9rem; border-radius: 999px; font-size: 0.85rem; font-weight: 600; color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
  h4 { display: flex; align-items: baseline; justify-content: space-between; margin: 0; padding: 0.7rem var(--side) 0.25rem; font-size: 0.78rem; font-weight: 600; color: var(--muted); }
  .these { padding: 0; font-size: inherit; font-weight: 600; color: var(--accent); }
  .hit { display: flex; align-items: center; gap: 0.75rem; width: 100%; padding: 0.4rem var(--side) 0.4rem calc(var(--side) + var(--depth) * 1.3rem); border-radius: 0; text-align: left; }
  .hit:focus-visible { outline: none; background: color-mix(in srgb, var(--accent) 14%, transparent); }
  @media (hover: hover) { .hit:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 7%, transparent); } }
  @media (hover: none) { .hit:active { background: color-mix(in srgb, var(--fg) 9%, transparent); } }
  img, .blank { flex-shrink: 0; width: 26px; height: 37px; border-radius: 4px; object-fit: cover; }
  .sign { display: grid; flex-shrink: 0; place-items: center; width: 26px; height: 30px; color: var(--muted); }
  .lines { display: flex; flex: 1; flex-direction: column; min-width: 0; font-size: 0.9rem; line-height: 1.35; }
  .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { font-size: 0.78rem; color: var(--muted); }
  .tick {
    display: grid; flex-shrink: 0; place-items: center; box-sizing: border-box; width: 20px; height: 20px; border-radius: 6px;
    border: 2px solid color-mix(in srgb, var(--fg) 34%, transparent); color: var(--bg); transition: background 120ms ease, border-color 120ms ease;
  }
  .tick.on { border-color: var(--accent); background: var(--accent); }
  .tick :global(svg) { stroke-width: 3; }
  p { margin: 0; padding: 0.7rem var(--side); font-size: 0.88rem; color: var(--muted); }

  :global(html.mobile) h4 { font-size: 0.84rem; }
  :global(html.mobile) .name { font-size: 1rem; }
  :global(html.mobile) .done { min-height: 36px; padding: 0 1rem; font-size: 0.92rem; }
  :global(html.mobile) .these { min-height: 0; }
  :global(html.mobile) .hit { min-height: 54px; }
  :global(html.mobile) .lines { font-size: 1rem; }
  :global(html.mobile) small { font-size: 0.85rem; }
  :global(html.mobile) .tick { width: 22px; height: 22px; }
</style>
