<script lang="ts" generics="T extends string">
  import { tick } from 'svelte'
  import Icon from './Icon.svelte'
  import { pop } from './motion'

  // A choice that reads as a line of text (the sort order, how notes are grouped), with a list of our own that opens
  // under it: the system's looks different on every device.
  // `group`: options with one start under a heading. `up`: the list opens above (a panel at the bottom of the
  // screen). `wide`: it takes the width it is given, and a long choice ends in "…". `row`: a line of a menu, with its
  // name before it: the choice is at the line's right end, and pressing anywhere on the line opens the list (the line is
  // positioned, and says how far in its words are with `--inset`).
  let {
    value = $bindable(),
    options,
    label,
    up = false,
    wide = false,
    row = false,
    onchange,
  }: {
    value: T
    options: readonly { id: T; label: string; group?: string }[]
    label: string
    up?: boolean
    wide?: boolean
    row?: boolean
    onchange?: (id: T) => void
  } = $props()

  let open = $state(false)
  /** The list lines up with the button's right edge where it would run off the screen. */
  let fromRight = $state(false)
  let button: HTMLButtonElement
  let list = $state<HTMLElement>()
  /** Where the list starts, from the button's left edge, when lined up with the button it would run off the screen. */
  let shifted = $state<number | null>(null)
  /** The least space between the list and the screen's edges. */
  const EDGE = 8
  const current = $derived(options.find((o) => o.id === value)?.label ?? '')

  const items = () => [...(list?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])]

  async function toggle() {
    if (open) return close()
    fromRight = button.getBoundingClientRect().left + 220 > innerWidth
    shifted = null
    open = true
    await tick()
    if (list && !wide && !row) {
      const b = button.getBoundingClientRect()
      const width = list.offsetWidth
      const left = fromRight ? b.right - width : b.left
      const fits = Math.max(EDGE, Math.min(left, innerWidth - EDGE - width))
      if (fits !== left) shifted = fits - b.left
    }
    items()[options.findIndex((o) => o.id === value)]?.focus({ preventScroll: true })
  }

  function close() {
    open = false
    button.focus({ preventScroll: true })
  }

  function pick(id: T) {
    value = id
    close()
    onchange?.(id)
  }

  const outside = (e: Event) => !list?.contains(e.target as Node) && !button.contains(e.target as Node)

  function keydown(e: KeyboardEvent) {
    if (!open) return
    const all = items()
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key]
    if (to !== undefined) all[(to + all.length) % all.length]?.focus()
    else if (e.key === 'Escape' || e.key === 'Tab') close()
    else return
    // The page's own keys (Escape goes back) wait until the list is closed.
    if (e.key !== 'Tab') {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }

  /** Whether a long list goes on above or below what is in sight: its choices fade out there. */
  let more = $state({ above: false, below: false })
  function measure(el: HTMLElement) {
    more = { above: el.scrollTop > 2, below: el.scrollTop < el.scrollHeight - el.clientHeight - 2 }
  }
  /** A long list ends within a choice, which shows that it goes on: between two of them it would look complete. */
  function cutShort(el: HTMLElement) {
    if (el.scrollHeight <= el.clientHeight + 1) return
    const ends = items().map((o) => o.offsetTop + o.offsetHeight * 0.75)
    const end = ends.filter((y) => y <= el.clientHeight).at(-1)
    if (end) el.style.maxHeight = `${Math.round(end) + el.offsetHeight - el.clientHeight}px`
  }
  function watch(el: HTMLElement) {
    cutShort(el)
    const observer = new ResizeObserver(() => measure(el))
    observer.observe(el)
    return () => observer.disconnect()
  }

  const popIn = pop(0.9, 150)
</script>

<svelte:window
  onkeydowncapture={keydown}
  onpointerdowncapture={(e) => open && outside(e) && (open = false)}
  onscrollcapture={(e) => open && outside(e) && (open = false)}
  onblur={() => (open = false)}
/>

<span class="select" class:wide class:row>
  <button
    bind:this={button}
    class="value"
    class:open
    onclick={toggle}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label="{label}: {current}"
    title={label}
  >
    <span class="current">{current}</span>
    <Icon name="chevron" size={14} />
  </button>
  {#if open}
    <div class="list" class:above={more.above} class:below={more.below} {@attach watch} onscroll={(e) => measure(e.currentTarget)} class:from-right={fromRight} class:up style:left={shifted === null ? null : `${shifted}px`} style:right={shifted === null ? null : 'auto'} role="listbox" aria-label={label} bind:this={list} transition:popIn>
      {#each options as o, i (o.id)}
        {#if o.group && o.group !== options[i - 1]?.group}<span class="group" role="presentation">{o.group}</span>{/if}
        <button role="option" aria-selected={o.id === value} onclick={() => pick(o.id)}>
          {o.label}
          {#if o.id === value}<Icon name="check" size={16} />{/if}
        </button>
      {/each}
    </div>
  {/if}
</span>

<style>
  .select { position: relative; display: flex; min-width: 0; }
  button { border: none; background: transparent; color: var(--fg); font: inherit; cursor: pointer; }
  .value {
    display: flex; align-items: center; gap: 0.45rem; height: 34px; padding: 0 0.6rem 0 0.7rem; border-radius: 999px;
    font-size: 0.85rem; font-weight: 550; white-space: nowrap; min-width: 0; max-width: 100%;
  }
  .value:hover, .value.open { background: color-mix(in srgb, var(--fg) 7%, transparent); color: var(--fg); }
  .value :global(svg) { flex-shrink: 0; rotate: 90deg; color: var(--muted); transition: rotate 150ms ease; }
  .value.open :global(svg) { rotate: -90deg; }
  .list {
    --pad: 5px; --surface: var(--menu, var(--bg));
    position: absolute; top: calc(100% + 4px); left: 0; z-index: 50; display: flex; flex-direction: column; min-width: 190px;
    width: max-content; max-width: calc(100vw - 16px); box-sizing: border-box;
    max-height: min(60dvh, 360px); overflow-y: auto; padding: var(--pad); border-radius: 14px; transform-origin: top left;
    background: var(--surface); border: 1px solid color-mix(in srgb, var(--muted) 28%, transparent);
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.25);
  }
  /* Over the choices, not a mask: the list's own edge and shadow stay whole. */
  .list::before, .list::after {
    content: ''; position: sticky; flex-shrink: 0; height: 40px; pointer-events: none; opacity: 0; transition: opacity 160ms ease;
  }
  .list::before { top: calc(-1 * var(--pad)); margin-bottom: -40px; background: linear-gradient(color-mix(in srgb, var(--surface) 90%, transparent), transparent); }
  .list::after { bottom: calc(-1 * var(--pad)); margin-top: -40px; background: linear-gradient(transparent, color-mix(in srgb, var(--surface) 90%, transparent)); }
  .list.above::before, .list.below::after { opacity: 1; }
  .list.from-right { left: auto; right: 0; transform-origin: top right; }
  .list.up { top: auto; bottom: calc(100% + 4px); transform-origin: bottom left; }
  .list.up.from-right { transform-origin: bottom right; }
  .wide { flex: 1; min-width: 0; }
  .wide .value { width: 100%; justify-content: space-between; }
  .wide .list { right: 0; width: auto; }
  .row { position: static; flex: 1; }
  .row .value { width: 100%; justify-content: flex-end; padding: 0; font-weight: 400; color: var(--muted); }
  .row .value, .row .value:hover, .row .value.open { background: transparent; }
  .row .value::after { content: ''; position: absolute; inset: 0; }
  .row .value:hover::after { background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .row .value:active::after, .row .value.open::after { background: color-mix(in srgb, var(--fg) 9%, transparent); }
  .row .list { left: auto; right: var(--inset, 0); max-width: calc(100% - 2 * var(--inset, 0)); transform-origin: top right; }
  .row .list.up { transform-origin: bottom right; }
  .current { overflow: hidden; text-overflow: ellipsis; }
  .group {
    padding: 0.55rem 0.7rem 0.25rem; color: var(--muted); font-size: 0.75rem; font-weight: 600;
    position: sticky; top: calc(-1 * var(--pad)); z-index: 1; background: var(--surface);
  }
  .list button {
    display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-shrink: 0; padding: 0.5rem 0.7rem;
    border-radius: 10px; text-align: left; font-size: 0.88rem;
  }
  .list button:hover, .list button:focus-visible { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); outline: none; }
  .list button[aria-selected='true'] { color: var(--accent); font-weight: 600; }
  /* A phone: the words start at the left edge of the page. */
  :global(html.mobile) .value { height: 40px; min-height: 0; padding: 0 0.4rem 0 0.15rem; font-size: 0.98rem; }
  :global(html.mobile) .value:hover, :global(html.mobile) .value.open { background: transparent; }
  :global(html.mobile) .row .value { height: 42px; padding: 0; font-size: inherit; }
  /* As a phone's menus (Menu.svelte). */
  :global(html.mobile) .list {
    --pad: 8px; --surface: var(--menu, color-mix(in srgb, var(--fg) 10%, var(--bg)));
    padding: var(--pad) 0; border: none; border-radius: 20px; background: var(--surface); box-shadow: 0 2px 6px rgb(0 0 0 / 0.2), 0 10px 32px rgb(0 0 0 / 0.3);
  }
  :global(html.mobile) .list button { min-height: 48px; padding: 0.4rem 1.15rem; border-radius: 0; font-size: 1rem; }
  :global(html.mobile) .group { padding: 0.55rem 1.15rem 0.3rem; font-size: 0.82rem; }
</style>
