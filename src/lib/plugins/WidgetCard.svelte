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
    onHide,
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
    onHide: () => void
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
    <span class="bars" aria-hidden="true">
      {#each view.bars as b, i (i)}<span title={b.tip ?? `${b.label} ${b.value}`} class:none={!b.value} style="height: {Math.max(6, (b.value / most) * 100)}%"></span>{/each}
    </span>
  {/if}
  {#if view.weeks}
    <span class="weeks" aria-hidden="true">
      {#each view.weeks as week, i (i)}<span>{#each week as level, d (d)}<i data-level={level}></i>{/each}</span>{/each}
    </span>
  {/if}
  {#each view.stats as s, i (i)}<span class="stat"><strong>{s.value}</strong><span>{s.label}</span></span>{/each}
{/snippet}

<div class="chip" aria-label={name} role="group" style:--hue={hue}>
  {#if click}<button class="open" onclick={click}>{@render inside()}</button>{:else}<div class="open">{@render inside()}</div>{/if}
  {#each view.buttons as b, i (i)}
    <button class="act" title={b.name} aria-label={b.name} disabled={!ready || b.run === null} onclick={() => onRun(b.run!)}>
      <Icon name={hasIcon(b.icon) ? b.icon : 'puzzle'} size={18} />
    </button>
  {/each}
  <button class="close" title={t('lib.hide')} aria-label="{t('lib.hide')}: {name}" onclick={onHide}><Icon name="close" size={14} /></button>
</div>

<style>
  /* As the app's own (library/ContinueChip.svelte). */
  .chip { container-type: inline-size; display: flex; align-items: center; width: 100%; min-width: 0; min-height: 80px; border-radius: 14px; background: color-mix(in srgb, var(--fg) 6%, transparent); }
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
  .eyebrow { font-size: 0.72rem; color: var(--muted); line-height: 1.2; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.95rem; font-weight: 600; line-height: 1.3; }
  .more { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; font-size: 0.8rem; color: var(--muted); line-height: 1.35; }
  .progress { display: flex; align-items: center; gap: 0.55rem; }
  .track { flex: 1; height: 4px; overflow: hidden; border-radius: 2px; background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .done { display: block; height: 100%; border-radius: 2px; background: var(--accent); }
  .pct { flex-shrink: 0; font-size: 0.72rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .bars { flex-shrink: 0; display: flex; align-items: flex-end; gap: 3px; height: 44px; }
  .bars span { width: 6px; border-radius: 3px; background: var(--hue, var(--accent)); }
  .bars .none { background: color-mix(in srgb, var(--fg) 15%, transparent); }
  /* Words with no title over them are what the widget is about. */
  .more.alone { color: inherit; font-size: 0.86rem; }
  .weeks { flex-shrink: 0; display: flex; gap: 2px; }
  .weeks > span { display: flex; flex-direction: column; gap: 2px; }
  .weeks i { width: 7px; height: 7px; border-radius: 2px; background: color-mix(in oklab, var(--fg) 12%, transparent); }
  .weeks i:not([data-level]) { visibility: hidden; }
  .weeks [data-level='1'] { background: color-mix(in oklab, var(--hue) 36%, var(--bg)); }
  .weeks [data-level='2'] { background: color-mix(in oklab, var(--hue) 55%, var(--bg)); }
  .weeks [data-level='3'] { background: color-mix(in oklab, var(--hue) 78%, var(--bg)); }
  .weeks [data-level='4'] { background: var(--hue); }
  /* Fewer weeks, so that the numbers beside them have room. */
  @container (max-width: 420px) { .weeks > span:nth-child(-n + 10) { display: none; } }
  .stat { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; gap: 0.1rem; min-width: 2.6rem; }
  .stat strong { font-size: 1.15rem; line-height: 1.2; font-variant-numeric: tabular-nums; }
  .stat span { font-size: 0.68rem; color: var(--muted); }
  .act {
    flex-shrink: 0; display: grid; place-items: center; width: 38px; height: 38px; margin-left: 0.6rem; padding: 0; border-radius: 50%;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .close { flex-shrink: 0; align-self: stretch; display: grid; place-items: center; width: 34px; padding: 0; border-radius: 14px; color: var(--muted); }
  .close:hover { color: var(--fg); }
  :global(html.mobile) .name { font-size: 1rem; }
  :global(html.mobile) .eyebrow, :global(html.mobile) .pct, :global(html.mobile) .stat span { font-size: 0.78rem; }
  :global(html.mobile) .act { width: 42px; height: 42px; }
  :global(html.mobile) .close { width: 38px; }
</style>
