<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import NoteView from '../notes/NoteView.svelte'
  import { isMobile } from '../platform/platform'
  import { HIGHLIGHT_COLORS, colorValue, type HighlightColor, type HighlightStyle } from './highlights'
  import { iconOf, plugins, type Added } from '../plugins/plugins.svelte'
  import Signs from '../plugins/Signs.svelte'

  let {
    anchor,
    mode,
    style,
    color = null,
    note = '',
    words,
    onSign,
    onNote,
    onStyle,
    onColor,
    onCopy,
    onRead,
    onSearch,
    onTranslate,
    onQuote,
    onCharacter,
    who = null,
    onPlugin,
    onDelete,
  }: {
    /** The selected text's box, in window coordinates. */
    anchor: { left: number; right: number; top: number; bottom: number }
    /** "new" is a fresh selection; "edit" is an existing highlight that was clicked. */
    mode: 'new' | 'edit'
    style: HighlightStyle
    /** The colour of the highlight being edited. */
    color?: HighlightColor | null
    /** What is written on it. */
    note?: string
    /** Where the words are, for what plugins have there. */
    words: { bookId: string; cfi: string }
    /** One of those was opened. */
    onSign: () => void
    onNote: () => void
    onStyle: (s: HighlightStyle) => void
    onColor: (c: HighlightColor) => void
    onCopy?: () => void
    /** Read aloud from here. */
    onRead?: () => void
    onSearch?: () => void
    onTranslate?: () => void
    /** Turn the passage into a shareable quote image. */
    onQuote?: () => void
    /** The selected words name a character. */
    onCharacter?: () => void
    /** The character the selected words name, if they are one. */
    who?: { name: string; about: string } | null
    /** One of the buttons plugins add. */
    onPlugin?: (action: Added) => void
    onDelete?: () => void
  } = $props()

  let width = $state(0)
  let height = $state(0)

  const GAP = 10
  const TOP_LIMIT = 48 // keep clear of the title bar

  // Centered above the text; below it when there is no room above, and never off the bottom of the screen.
  // A phone's screen is narrow: there it is always in the middle of it.
  const left = $derived(
    isMobile
      ? Math.max(8, (window.innerWidth - width) / 2)
      : Math.max(8, Math.min(window.innerWidth - width - 8, (anchor.left + anchor.right) / 2 - width / 2)),
  )
  // What plugins add would crowd a phone's narrow menu, as icons no one knows. There it is behind one button, which opens
  // a list with names under the others, so they stay where they are under the finger.
  let open = $state(false)
  let listHeight = $state(0)
  // Closed again for other words. By where they are, as the same selection may be announced more than once.
  const place = $derived(Object.values(anchor).map(Math.round).join())
  $effect(() => {
    void place
    open = false
  })
  const bar = $derived(open ? height - listHeight - 6 : height)
  const closedTop = $derived(
    anchor.top - bar - GAP >= TOP_LIMIT ? anchor.top - bar - GAP : Math.min(anchor.bottom + GAP, window.innerHeight - bar - 8),
  )
  /** Low on the screen it all moves up, as far as the list needs. */
  const top = $derived(Math.max(8, Math.min(closedTop, window.innerHeight - height - 8)))
  /** The room for the list: down to the end of the screen, and at least four of its rows. */
  const room = $derived(Math.max(184, window.innerHeight - closedTop - bar - 14))
</script>

<!-- Pressing a button must not steal the selection from the page. -->
<div
  class="toolbar"
  role="toolbar"
  aria-label={t('hl.toolbar')}
  tabindex="-1"
  style="left: {left}px; top: {top}px"
  bind:clientWidth={width}
  bind:clientHeight={height}
  onpointerdown={(e) => e.preventDefault()}
>
  <div class="row">
  <div class="styles" role="group" aria-label={t('hl.style')}>
    <button
      class:active={style === 'highlight'}
      aria-pressed={style === 'highlight'}
      title={t('hl.highlight')}
      aria-label={t('hl.highlight')}
      onclick={() => onStyle('highlight')}
    >
      <Icon name="marker" size={17} />
    </button>
    <button
      class:active={style === 'underline'}
      aria-pressed={style === 'underline'}
      title={t('hl.underline')}
      aria-label={t('hl.underline')}
      onclick={() => onStyle('underline')}
    >
      <Icon name="underline" size={17} />
    </button>
    <button
      class:active={style === 'squiggly'}
      aria-pressed={style === 'squiggly'}
      title={t('hl.squiggly')}
      aria-label={t('hl.squiggly')}
      onclick={() => onStyle('squiggly')}
    >
      <Icon name="squiggly" size={17} />
    </button>
  </div>

  <span class="divider"></span>

  <div class="colors" role="group" aria-label={t('hl.colour')}>
    {#each HIGHLIGHT_COLORS as c}
      <button
        class="color"
        class:current={color === c.id}
        style="--c: {colorValue(c.id)}"
        title={c.label}
        aria-label={c.label}
        onclick={() => onColor(c.id)}
      >
        {#if color === c.id}<Icon name="check" size={13} />{/if}
      </button>
    {/each}
  </div>

  </div>
  {#snippet lookUp()}
    {#if onQuote}
      <button class="tool" title={t('quote.shareAction')} aria-label={t('quote.shareAction')} onclick={onQuote}><Icon name="share" size={16} /></button>
    {/if}
    {#if onCharacter}
      <button class="tool" title={t('hl.characters')} aria-label={t('hl.characters')} onclick={onCharacter}><Icon name="person" size={16} /></button>
    {/if}
    {#if onSearch}<button class="tool" title={t('hl.search')} aria-label={t('hl.search')} onclick={onSearch}><Icon name="search" size={16} /></button>{/if}
    {#if onTranslate}<button class="tool" title={t('hl.translate')} aria-label={t('hl.translate')} onclick={onTranslate}><Icon name="translate" size={16} /></button>{/if}
    {#if !isMobile}
      {#each plugins.actions as a (`${a.plugin}/${a.id}`)}
        <button class="tool" title={a.name === a.from ? a.name : `${a.name} (${a.from})`} aria-label={a.name} onclick={() => onPlugin?.(a)}><Icon name={iconOf(a)} size={16} /></button>
      {/each}
    {:else if plugins.actions.length}
      <button class="tool more" class:open aria-expanded={open} aria-label={t('plug.tab')} onclick={() => (open = !open)}>
        <Icon name="puzzle" size={16} /><span class="arrow"><Icon name="chevron" size={13} /></span>
      </button>
    {/if}
  {/snippet}
  <div class="actions">
    <button class="tool" title={note ? t('note.edit') : t('note.add')} aria-label={note ? t('note.edit') : t('note.add')} onclick={onNote}>
      <Icon name="pencil" size={16} />
    </button>
    {#if mode === 'new' && onCopy}
      <button class="tool" title={t('hl.copy')} aria-label={t('hl.copy')} onclick={onCopy}><Icon name="copy" size={16} /></button>
      {#if onRead}
        <button class="tool" title={t('hl.readFrom')} aria-label={t('hl.readFrom')} onclick={onRead}><Icon name="listen" size={16} /></button>
      {/if}
      {@render lookUp()}
    {:else if mode === 'edit' && onDelete}
      {@render lookUp()}
      <button class="tool danger" title={t('hl.remove')} aria-label={t('hl.remove')} onclick={onDelete}><Icon name="trash" size={16} /></button>
    {/if}
  </div>
  {#if who && onCharacter}
    <button class="who" onclick={onCharacter}>
      <Icon name="person" size={14} />
      <span><strong>{who.name}</strong>{#if who.about}{' · '}{who.about}{/if}</span>
    </button>
  {/if}
  {#if note}<button class="written" onclick={onNote}><NoteView text={note} /></button>{/if}
  <Signs {...words} onOpen={onSign} --room="2px" />
  {#if open}
    <div class="list" role="group" aria-label={t('plug.tab')} style="max-height: {room}px" bind:clientHeight={listHeight}>
      {#each plugins.actions as a (`${a.plugin}/${a.id}`)}
        <button onclick={() => onPlugin?.(a)}>
          <Icon name={iconOf(a)} size={19} />
          <span>{a.name}</span>
          {#if a.name !== a.from}<small>{a.from}</small>{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .toolbar {
    position: fixed; z-index: 40; display: flex; flex-direction: column; gap: 5px; padding: 5px;
    /* As wide as its buttons wherever it is put, and never wider than the screen. */
    width: max-content; max-width: calc(100vw - 16px);
    border-radius: 18px; background: var(--bg); color: var(--fg);
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 8px 28px rgb(0 0 0 / 0.25);
    animation: pop 110ms ease-out;
  }
  @keyframes pop { from { opacity: 0; transform: translateY(4px) scale(0.97); } }
  .divider { width: 1px; align-self: stretch; margin: 5px 2px; background: color-mix(in srgb, var(--muted) 30%, transparent); }
  button { border: none; padding: 0; }

  .row { display: flex; align-items: center; justify-content: center; gap: 0.2rem; padding-right: 3px; }
  /* A bubble for each thing to do with the words, sharing the width of the colours above. */
  .actions { display: flex; gap: 4px; }
  .tool {
    display: grid; flex: 1; place-items: center; min-width: 34px; height: 28px; border-radius: 999px;
    background: color-mix(in srgb, var(--fg) 7%, transparent);
  }
  .more { display: flex; align-items: center; justify-content: center; gap: 2px; }
  /* Points to where the list opens, and back once it has. */
  .arrow { display: grid; transform: rotate(90deg); transition: transform 150ms ease; }
  .more.open .arrow { transform: rotate(-90deg); }
  .more.open { color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .list {
    display: flex; flex-direction: column; flex-shrink: 0; overflow-y: auto; overscroll-behavior: contain;
    border-top: 1px solid color-mix(in srgb, var(--muted) 25%, transparent);
  }
  .list button {
    display: flex; align-items: center; gap: 0.7rem; flex-shrink: 0; height: 46px; padding: 0 0.8rem; border-radius: 13px;
    background: transparent; color: var(--fg); font-size: 1rem; text-align: left;
  }
  .list button:active { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .list :global(svg) { flex-shrink: 0; color: var(--accent); }
  .list span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .list small { flex-shrink: 0; max-width: 45%; color: var(--muted); font-size: 0.8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* The note is no wider than the buttons above it. */
  .written {
    width: 0; min-width: 100%; max-height: 7.5em; overflow-y: auto; padding: 0.4rem 0.3rem 0.2rem; margin-top: 4px; text-align: left;
    font-size: 0.85rem; line-height: 1.4; overflow-wrap: anywhere; background: transparent; color: var(--fg);
    border-radius: 0; border-top: 1px solid color-mix(in srgb, var(--muted) 25%, transparent);
  }
  /* Who the selected name is, as wide as the buttons above. */
  .who {
    display: flex; align-items: center; gap: 0.4rem; width: 0; min-width: 100%; padding: 0.35rem 0.5rem; border-radius: 10px;
    font-size: 0.88rem; text-align: left; color: var(--fg); background: color-mix(in srgb, var(--accent) 12%, transparent);
  }
  .who :global(svg) { flex-shrink: 0; color: var(--accent); }
  .who span {
    overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .who:hover { color: var(--fg); background: color-mix(in srgb, var(--accent) 20%, transparent); }
  .styles { display: flex; gap: 2px; }
  .styles button { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; }
  .styles button:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
  .styles button.active { background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }
  .tool:hover { background: color-mix(in srgb, var(--fg) 14%, transparent); color: var(--fg); }
  .tool.danger:hover { background: color-mix(in srgb, var(--danger) 16%, transparent); color: var(--danger); }

  .colors { display: flex; gap: 5px; padding: 0 2px; }
  .color {
    display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%;
    background: var(--c); color: #fff;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.15);
    transition: transform 100ms ease;
  }
  .color:hover { transform: scale(1.18); color: #fff; }
  .color.current { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--c); }

  /* A phone gives every button 44px of height, which would make the colours pill-shaped. */
  :global(html.mobile) button { min-height: 0; }
  :global(html.mobile) .styles button { width: 30px; height: 30px; }
  :global(html.mobile) .color { width: 23px; height: 23px; }
  :global(html.mobile) .colors { gap: 6px; }
  /* They give way to each other where the screen is very narrow. */
  :global(html.mobile) .tool { flex: 1 1 auto; width: 34px; min-width: 26px; height: 32px; }
  :global(html.mobile) .more { width: 48px; min-width: 40px; }
  :global(html.mobile) .written { font-size: 0.95rem; }
  :global(html.mobile) .who { padding: 0.55rem 0.65rem; font-size: 0.98rem; }
</style>
