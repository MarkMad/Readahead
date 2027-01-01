<script lang="ts">
  // A tag to tap on or off: over the books (TagFilter), and among those to give a book (TagsDialog).
  let {
    name,
    on,
    onclick,
    oncontextmenu,
  }: { name: string; on: boolean; onclick: (e: MouseEvent) => void; oncontextmenu?: (e: MouseEvent) => void } = $props()
</script>

<button type="button" class="tag" class:on aria-pressed={on} {onclick} {oncontextmenu}>{name}</button>

<style>
  button {
    flex-shrink: 0; height: 22px; min-height: 0; padding: 0 0.6rem; font-size: 0.75rem; white-space: nowrap; border: none; border-radius: 999px;
    background: color-mix(in srgb, var(--fg) 6%, transparent); color: var(--fg);
    -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 12%, transparent); }
  button.on, button.on:hover { background: var(--fg); color: var(--bg); }
  /* A finger needs more than what is seen: as much as `--reach` above and below. */
  :global(html.mobile) button { position: relative; height: 32px; min-height: 0; padding-inline: 0.8rem; font-size: 0.82rem; }
  :global(html.mobile) button::after { content: ''; position: absolute; inset: var(--reach, -3px) 0; }
</style>
