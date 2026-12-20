<script lang="ts">
  import { t } from '../i18n'
  import { onDestroy } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { isMobile } from '../platform/platform'

  // The page's top corner: the ribbon of a bookmarked page, and the menu to bookmark the page, or to rename or remove
  // its bookmark. A mouse resting there opens the menu; so do holding it and a click.
  let {
    bookmarked,
    name,
    open = $bindable(false),
    onAdd,
    onAddNamed,
    onTap,
    onRename,
    onRemove,
  }: {
    bookmarked: boolean
    name: string
    open?: boolean
    onAdd: () => void
    /** Bookmark the page and name it. */
    onAddNamed: () => void
    /** A short tap on a phone while there is no ribbon: an ordinary tap on the top of the page. */
    onTap: () => void
    onRename: () => void
    onRemove: () => void
  } = $props()

  const DWELL_MS = 450
  const HOLD_MS = 450
  /** Time to get from the ribbon to the menu, or to come back, before it closes. */
  const LINGER_MS = 350
  /** A finger wobbling less than this is still holding. */
  const WOBBLE_PX = 12
  let timer: ReturnType<typeof setTimeout> | undefined
  let pressedAt = 0
  let from = { x: 0, y: 0 }
  onDestroy(() => clearTimeout(timer))

  function enter(e: PointerEvent) {
    if (e.pointerType !== 'mouse') return
    clearTimeout(timer)
    if (!open) timer = setTimeout(() => (open = true), DWELL_MS)
  }

  function leave(e: PointerEvent) {
    if (e.pointerType !== 'mouse') return
    clearTimeout(timer)
    if (open) timer = setTimeout(() => (open = false), LINGER_MS)
  }

  function down(e: PointerEvent) {
    pressedAt = performance.now()
    if (e.pointerType === 'mouse') return
    from = { x: e.clientX, y: e.clientY }
    clearTimeout(timer)
    timer = setTimeout(() => (open = true), HOLD_MS)
  }

  function move(e: PointerEvent) {
    if (e.pointerType !== 'mouse' && Math.hypot(e.clientX - from.x, e.clientY - from.y) > WOBBLE_PX) clearTimeout(timer)
  }

  function lift(e: PointerEvent) {
    if (e.pointerType !== 'mouse') clearTimeout(timer)
  }

  function show(e: Event) {
    e.preventDefault()
    clearTimeout(timer)
    open = true
  }

  function click(e: MouseEvent) {
    const tap = performance.now() - pressedAt < HOLD_MS
    if (isMobile && !bookmarked && tap && !open) onTap()
    else show(e)
  }
</script>

<!-- A tap anywhere else closes the menu, without also turning the page. -->
{#if open}<div class="away" role="presentation" onclick={() => (open = false)}></div>{/if}

<div class="corner" class:open role="presentation" onpointerenter={enter} onpointerleave={leave}>
  <button
    class="hit"
    aria-label={bookmarked ? t('mark.bookmarked') : t('mark.corner')}
    aria-haspopup="menu"
    aria-expanded={open}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={lift}
    onpointercancel={lift}
    onclick={click}
    oncontextmenu={show}
  >
    <span class="ribbon" class:empty={!bookmarked}></span>
  </button>
  {#if open && bookmarked}
    <div class="menu" role="menu">
      <span class="name">{name}</span>
      <button role="menuitem" onclick={onRename}><Icon name="pencil" size={16} /> {t('mark.rename')}</button>
      <button role="menuitem" class="danger" onclick={onRemove}><Icon name="trash" size={16} /> {t('mark.remove')}</button>
    </div>
  {:else if open}
    <div class="menu row" role="menu">
      <button role="menuitem" class="grow" onclick={onAddNamed}>{t('mark.name')}</button>
      <button role="menuitem" class="icon" aria-label={t('mark.dont')} title={t('ui.cancel')} onclick={() => (open = false)}><Icon name="close" size={18} /></button>
      <button role="menuitem" class="icon keep" aria-label={t('mark.this')} title={t('mark.bookmark')} onclick={onAdd}><Icon name="check" size={18} /></button>
    </div>
  {/if}
</div>

<style>
  .away { position: absolute; inset: 0; z-index: 8; }
  .corner { position: absolute; top: 0; right: 0; z-index: 9; }
  .hit {
    display: block; width: 52px; height: 40px; padding: 0; border: none; background: transparent;
    -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; touch-action: none;
  }
  .hit:hover { background: transparent; }
  .ribbon {
    position: absolute; top: 0; right: 18px; width: 14px; height: 24px; background: var(--accent);
    clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%);
  }
  /* No bookmark: only a faint ribbon, and only while the mouse or the menu is there. */
  .ribbon.empty { opacity: 0; transition: opacity 150ms ease; }
  .open .ribbon.empty { opacity: 0.4; }
  @media (hover: hover) { .hit:hover .ribbon.empty { opacity: 0.4; } }
  .menu {
    position: absolute; top: 32px; right: 10px; width: max-content; min-width: 200px; max-width: min(78vw, 280px);
    display: flex; flex-direction: column; padding: 4px; border-radius: 10px;
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.22);
    transform-origin: top right; animation: pop 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes pop { from { opacity: 0; transform: scale(0.85); } }
  .name {
    padding: 0.4rem 0.6rem 0.3rem; font-size: 0.75rem; color: var(--muted);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .menu button {
    display: flex; align-items: center; gap: 0.55rem; padding: 0.5rem 0.6rem;
    border: none; border-radius: 7px; text-align: left; font-size: 0.85rem; color: var(--fg); background: transparent;
  }
  .menu button:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
  .menu .danger, .menu .danger:hover { color: var(--danger); }
  .menu.row { flex-direction: row; align-items: stretch; gap: 2px; }
  .menu.row button + button { border-left: 1px solid color-mix(in srgb, var(--muted) 30%, transparent); border-radius: 0 7px 7px 0; }
  .menu .grow, .menu .grow:hover, .menu .grow:focus { flex: 1; white-space: nowrap; color: var(--muted); border-color: transparent; outline: none; }
  .menu .icon { justify-content: center; min-width: 40px; }
  .menu .keep, .menu .keep:hover { color: var(--accent); }
  :global(html.mobile) .menu { min-width: 230px; }
  :global(html.mobile) .menu .icon { min-width: 52px; }
  :global(html.mobile) .menu button { min-height: 48px; font-size: 1rem; }
  :global(html.mobile) .name { font-size: 0.85rem; }
</style>
