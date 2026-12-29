<script lang="ts">
  import { t } from '../i18n'
  import { coverUrl, type Book } from '../library/library'
  import Icon, { hasIcon, type IconName } from '../ui/Icon.svelte'
  import type { AppView } from '../library/appWidgets.svelte'

  // A widget on the library's page, a plugin's or the app's own. A plugin only says what is on it: this draws it, so it
  // looks like the rest of the page and is there at once at the next start.
  let {
    name,
    icon: own,
    view,
    books,
    hue,
    ready,
    onRun,
    onOpen,
    rows,
  }: {
    name: string
    icon: IconName
    view: AppView
    books: Book[]
    /** The color of its icon and bars; the accent if left out. */
    hue?: string
    /** What `onRun` does can be done now. */
    ready: boolean
    /** `at`: what the view gave for the click or the button. */
    onRun: (at: number) => void
    onOpen: (b: Book) => void
    /** How many rows of the grid it takes: with more than one, what it shows is larger. */
    rows: number
  } = $props()

  const book = $derived(view.book ? books.find((b) => b.id === view.book) : undefined)
  const cover = $derived(book && coverUrl(book))
  const click = $derived(view.open !== null ? ready && (() => onRun(view.open!)) : book && (() => onOpen(book)))
  const icon = $derived<IconName>(hasIcon(view.icon) ? view.icon : own)
  const most = $derived(Math.max(1, ...view.bars.map((b) => b.value)))
</script>

{#snippet inside()}
  <span class="cover" class:icon={!book}>
    {#if cover}<img src={cover} alt="" draggable="false" />{:else}<Icon name={book ? 'book' : icon} size={book ? 18 : 20} />{/if}
  </span>
  <span class="text">
    <span class="eyebrow">{view.label || name}</span>
    {#if view.title}<span class="name">{view.title}</span>{/if}
    {#if view.text}<span class="more" class:alone={!view.title}>{view.text}</span>{/if}
    {#if view.progress !== null}
      <span class="progress">
        <span class="track"><span class="done" style="width: {view.progress * 100}%"></span></span>
        <span class="pct">{Math.round(view.progress * 100)}%</span>
      </span>
    {/if}
  </span>
  {#if view.bars.length}
    <span class="bars" class:named={view.bars.length <= 12} aria-hidden="true">
      {#each view.bars as b, i (i)}
        <span title={b.tip ?? `${b.label} ${b.value}`}><span class="room"><i class:none={!b.value} style="height: {Math.max(6, (b.value / most) * 100)}%"></i></span><small>{b.label}</small></span>
      {/each}
    </span>
  {/if}
  {#if view.weeks}
    <span class="weeks" aria-hidden="true">
      <span class="fit">{#each view.weeks as week, i (i)}<span>{#each week as level, d (d)}<i data-level={level}></i>{/each}</span>{/each}</span>
    </span>
  {/if}
  {#if view.stats.length}
    <span class="stats">{#each view.stats as s, i (i)}<span class="stat"><strong>{s.value}</strong><span>{s.label}</span></span>{/each}</span>
  {/if}
{/snippet}

<!-- `data-book`: opening the book grows its cover from here (reader/openBook.ts). -->
<div
  class="chip"
  class:tall={rows > 1}
  class:pictured={!!book}
  class:charted={view.bars.length || view.weeks || view.stats.length}
  aria-label={name}
  role="group"
  data-book={view.open === null && book ? book.id : undefined}
  style:--hue={hue}
  style:--rows={rows}
>
  {#if click}<button class="open" onclick={click}>{@render inside()}</button>{:else}<div class="open">{@render inside()}</div>{/if}
  {#each view.buttons as b, i (i)}
    <button class="act" title={b.name} aria-label={b.name} disabled={!ready || b.run === null} onclick={() => onRun(b.run!)}>
      <Icon name={hasIcon(b.icon) ? b.icon : 'puzzle'} size={18} filled={b.icon === 'play'} />
    </button>
  {/each}
</div>

<style>
  .chip {
    container-type: inline-size; display: flex; align-items: center; box-sizing: border-box; width: 100%; height: 100%; min-width: 0; padding-right: 0.85rem; overflow: hidden; border-radius: 14px;
    background: color-mix(in srgb, var(--fg) 6%, transparent); -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  .chip:has(button.open):hover { background: color-mix(in srgb, var(--fg) 9%, transparent); }
  button { min-height: 0; border: none; background: transparent; color: inherit; }
  .open { flex: 1; align-self: stretch; min-width: 0; display: flex; align-items: center; gap: 0.85rem; padding: 0.6rem 0 0.6rem 0.6rem; border-radius: 14px; text-align: left; }
  .cover {
    flex-shrink: 0; display: grid; place-items: center; width: 42px; height: 60px; overflow: hidden; border-radius: 6px; color: var(--muted);
    background: color-mix(in srgb, var(--fg) 8%, transparent); box-shadow: 0 2px 6px rgb(0 0 0 / 0.25);
  }
  .cover.icon { height: 42px; border-radius: 12px; box-shadow: none; color: var(--hue, var(--accent)); background: color-mix(in srgb, var(--hue, var(--accent)) 14%, transparent); }
  .cover img { width: 100%; height: 100%; object-fit: cover; }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.22rem; }
  .eyebrow { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.72rem; color: var(--muted); line-height: 1.2; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.95rem; font-weight: 600; line-height: 1.3; }
  .more { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; font-size: 0.8rem; color: var(--muted); line-height: 1.35; }
  /* Words with no title over them are what the widget is about. */
  .more.alone { color: inherit; font-size: 0.86rem; }
  .progress { display: flex; align-items: center; gap: 0.55rem; }
  .track { flex: 1; height: 4px; overflow: hidden; border-radius: 2px; background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .done { display: block; height: 100%; border-radius: 2px; background: var(--accent); }
  .pct { flex-shrink: 0; font-size: 0.72rem; color: var(--muted); font-variant-numeric: tabular-nums; }

  .bars { flex-shrink: 0; display: flex; gap: 3px; height: 44px; }
  .bars > span { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
  .room { flex: 1; min-height: 0; display: flex; align-items: flex-end; justify-content: center; }
  .bars i { width: 6px; border-radius: 3px; background: var(--hue, var(--accent)); }
  .bars i.none { background: color-mix(in srgb, var(--fg) 15%, transparent); }
  .bars small { display: none; overflow: hidden; text-align: center; white-space: nowrap; font-size: 0.68rem; color: var(--muted); }

  /* As many of the last weeks as there is room for: the others are cut off at the left. */
  .weeks { flex: 0 1 178px; min-width: 0; --cell: 7px; }
  .fit { display: flex; justify-content: flex-end; gap: 2px; overflow: hidden; }
  .fit > span { flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; }
  .weeks i { width: var(--cell); height: var(--cell); border-radius: 2px; background: color-mix(in oklab, var(--fg) 12%, transparent); }
  .weeks i:not([data-level]) { visibility: hidden; }
  .weeks [data-level='1'] { background: color-mix(in oklab, var(--hue) 36%, var(--bg)); }
  .weeks [data-level='2'] { background: color-mix(in oklab, var(--hue) 55%, var(--bg)); }
  .weeks [data-level='3'] { background: color-mix(in oklab, var(--hue) 78%, var(--bg)); }
  .weeks [data-level='4'] { background: var(--hue); }

  .stats { flex-shrink: 0; display: flex; gap: 0.85rem; }
  .stat { display: flex; flex-direction: column; align-items: center; gap: 0.1rem; min-width: 2.6rem; }
  .stat strong { font-size: 1.15rem; line-height: 1.2; font-variant-numeric: tabular-nums; }
  .stat span { font-size: 0.68rem; color: var(--muted); }
  .act {
    flex-shrink: 0; display: grid; place-items: center; width: 38px; height: 38px; margin-left: 0.6rem; padding: 0; border-radius: 50%;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent);
  }

  /* Wide: more of the year. */
  @container (min-width: 620px) { .weeks { flex-basis: 45%; } }
  /* Narrow: the words come first. */
  @container (max-width: 420px) { .weeks { flex-basis: 88px; } }
  @container (max-width: 290px) {
    :not(.tall) > .open .name + .more { -webkit-line-clamp: 1; line-clamp: 1; }
    .open { gap: 0.65rem; }
    .open > .bars, .open > .weeks, .open > .stats, .act { display: none; }
  }

  /* More than one row: a larger cover, longer text, and the chart under the words with the room that is left. */
  /* From one row to more and back, while it grows. */
  .cover { transition: width 280ms cubic-bezier(0.3, 0.9, 0.2, 1), height 280ms cubic-bezier(0.3, 0.9, 0.2, 1); }
  .tall .open > .bars, .tall .open > .weeks, .tall .open > .stats { animation: rise 320ms cubic-bezier(0.3, 0.9, 0.2, 1) backwards; }
  .tall .bars i { transform-origin: bottom; animation: grow 420ms cubic-bezier(0.3, 1.3, 0.45, 1) backwards; }
  @keyframes rise { from { opacity: 0; transform: translateY(10px); } }
  @keyframes grow { from { transform: scaleY(0.2); } }
  .tall { align-items: flex-start; }
  .tall .open { display: grid; grid-template: auto minmax(0, 1fr) / auto minmax(0, 1fr); align-items: center; gap: 0.7rem 0.85rem; padding: 0.8rem 0 0.8rem 0.8rem; }
  .tall.pictured .cover { grid-row: 1 / -1; align-self: center; --tall: calc(var(--rows) * 93px - 13px - 1.6rem); height: min(var(--tall), 66cqw); width: calc(min(var(--tall), 66cqw) * 2 / 3); }
  .tall.pictured:not(.charted) .text { grid-row: 1 / -1; gap: 0.4rem; }
  .tall .name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; white-space: normal; font-size: 1.1rem; }
  .tall .more { -webkit-line-clamp: calc(var(--rows) * 4 - 2); line-clamp: calc(var(--rows) * 4 - 2); }
  .tall .more.alone { font-size: 0.95rem; line-height: 1.4; }
  .tall .open > .bars, .tall .open > .weeks, .tall .open > .stats { display: flex; grid-column: 1 / -1; grid-row: 2; align-self: stretch; height: auto; }
  .tall.pictured .open > .bars, .tall.pictured .open > .weeks, .tall.pictured .open > .stats { grid-column: 2; }
  .tall .open > .stats { align-items: center; justify-content: space-around; }
  .tall .stat strong { font-size: 1.5rem; }
  .tall .bars { gap: 6px; }
  .tall .bars > span { flex: 1; }
  .tall .bars i { width: 100%; max-width: 44px; border-radius: 5px; }
  .tall .bars.named small { display: block; }
  .tall .weeks { container-type: size; }
  .tall .fit { width: 100%; --cell: calc((100cqh - 12px) / 7); }
  .tall .act { margin-top: 0.8rem; align-self: flex-start; }

  :global(html.mobile) .name { font-size: 1rem; }
  :global(html.mobile) .eyebrow, :global(html.mobile) .pct, :global(html.mobile) .stat span { font-size: 0.78rem; }
  :global(html.mobile) .act { width: 42px; height: 42px; }
</style>
