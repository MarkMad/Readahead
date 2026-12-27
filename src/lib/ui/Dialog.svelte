<script lang="ts">
  import { t } from '../i18n'
  import { untrack, type Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { fade } from 'svelte/transition'
  import Icon from './Icon.svelte'
  import { bookMenu } from './menuState.svelte'
  import { animDuration, toBody } from './motion'
  import { settings } from '../settings/settings.svelte'
  import { isMobile } from '../platform/platform'

  // A dialog, drawn as the device's own apps draw one.
  // A phone: it fills the screen, with a bar on top: ✕ (or ← for a page inside it), its title, and its main button
  // (Save, Create) at the right. `compact` (a single field) docks it at the bottom instead, over the keyboard.
  // A computer: a card in the middle, its title at the top left, ✕ at the top right, and Cancel and the main button at
  // the bottom right; a `compact` one with a Cancel has no ✕.
  //
  // Escape and a tap outside close it, Ctrl+Enter presses its main button, and the field typed in is kept in sight
  // (the content scrolls; nothing else does, so the bar stays put when the keyboard comes up).
  let {
    title,
    onClose,
    onBack,
    action,
    compact = false,
    width = 440,
    tools,
    children,
  }: {
    title: string
    onClose: () => void
    /** Back from a page inside the dialog: a ← at the left does this (on a phone in place of the ✕). */
    onBack?: () => void
    /** The main button. */
    action?: { label: string; run: () => void; disabled?: boolean }
    /** Icon buttons for less used actions, beside the title. */
    tools?: Snippet
    /** Only a field or two: a small dialog. */
    compact?: boolean
    /** A computer's card is at most this wide, in pixels. */
    width?: number
    children: Snippet
  } = $props()

  const time = animDuration

  // A phone's keyboard covers the bottom of the screen without the page being told by its size: the browser reports
  // the part left in sight (visualViewport). The dialog keeps to that part, so a docked one rides up over the keyboard
  // and a full-screen one ends at its top edge.
  let seen = $state({ top: 0, bottom: 0 })
  $effect(() => {
    const vv = globalThis.visualViewport
    if (!isMobile || !vv) return
    const update = () => {
      const bottom = Math.max(0, innerHeight - vv.height - vv.offsetTop)
      // A keyboard often settles a little shorter than it opened (its row of suggestions comes and goes): a docked
      // dialog stays where it rose to, its colour reaching down to the keyboard, rather than dropping back. It goes
      // down with the keyboard only when that is put away.
      const settling = compact && bottom > 0 && bottom < seen.bottom && bottom > seen.bottom - 80
      seen = { top: Math.max(0, vv.offsetTop), bottom: settling ? seen.bottom : bottom }
    }
    untrack(update)
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  })

  let body: HTMLDivElement | null = null
  const keepInView = (e: FocusEvent) => {
    if (!(e.target as Element).matches('input, textarea, [contenteditable="true"]')) return
    setTimeout(() => {
      if (!body) return // closed meanwhile
      const field = (e.target as HTMLElement).getBoundingClientRect()
      const area = body.getBoundingClientRect()
      if (field.top >= area.top && field.bottom <= area.bottom) return
      const top = body.scrollTop + field.top - area.top - Math.max(0, area.height - field.height) / 2
      body.scrollTo({ top, behavior: settings.animations ? 'smooth' : 'auto' })
    }, 300)
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (bookMenu.id) return // for the menu over it
      e.stopPropagation()
      if (onBack) onBack()
      else onClose()
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && action && !action.disabled) {
      e.preventDefault()
      action.run()
    }
  }

  // A phone's: up from the bottom; a computer's card: grows a little into place.
  const enter = (_node: Element) => ({
    duration: time(isMobile ? 280 : 200),
    easing: cubicOut,
    css: (t: number, u: number) =>
      isMobile ? `translate: 0 ${u * (compact ? 100 : 6)}%; opacity: ${compact ? 1 : t}` : `scale: ${0.96 + 0.04 * t}; opacity: ${t}`,
  })
  // Going, the dialog no longer follows the keyboard, which a phone puts away at once: a docked one would be left
  // hanging where the keyboard's top was. It goes down past that too, and quicker.
  const leave = (_node: Element) => {
    const lift = seen.bottom
    return {
      duration: time(isMobile ? 200 : 150),
      easing: cubicOut,
      css: (t: number, u: number) =>
        isMobile
          ? compact
            ? `translate: 0 calc(${u * 100}% + ${u * lift}px)`
            : `translate: 0 ${u * 6}%; opacity: ${t}`
          : `scale: ${0.96 + 0.04 * t}; opacity: ${t}`,
    }
  }
</script>

<svelte:window onkeydown={keydown} />

<div class="layer" {@attach toBody}>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" onclick={onClose} transition:fade={{ duration: time(180) }}></div>
  <div
    class="dialog"
    class:compact
    style:--width="{width}px"
    style:--seen-top="{seen.top}px"
    style:--seen-bottom="{seen.bottom}px"
    role="dialog" aria-modal="true" aria-label={title} in:enter out:leave>
    <header>
      {#if onBack}
        <button type="button" class="icon" aria-label={t('ui.back')} title="{t('ui.back')} (Esc)" onclick={onBack}><Icon name="back" size={isMobile ? 20 : 17} /></button>
      {:else if isMobile}
        {@render close()}
      {/if}
      <h2>{title}</h2>
      {#if tools}{@render tools()}{/if}
      {#if isMobile}{@render main()}{:else if !(compact && action)}{@render close()}{/if}
    </header>
    <div class="body" bind:this={body} onfocusin={keepInView}>
      {@render children()}
    </div>
    {#if action && !isMobile}
      <footer>
        <button type="button" class="cancel" onclick={onClose}>{t('ui.cancel')}</button>
        {@render main()}
      </footer>
    {/if}
  </div>
</div>

{#snippet close()}
  <button type="button" class="icon" aria-label={t('ui.close')} title={onBack ? t('ui.close') : `${t('ui.close')} (Esc)`} onclick={onClose}>
    <Icon name="close" size={isMobile ? 20 : 17} />
  </button>
{/snippet}

{#snippet main()}
  {#if action}
    <button type="button" class="action" title="{action.label} (Ctrl+Enter)" disabled={action.disabled} onclick={action.run}>{action.label}</button>
  {/if}
{/snippet}

<style>
  .layer { display: contents; }
  .backdrop { position: fixed; inset: 0; z-index: 100; background: rgb(0 0 0 / 0.45); }
  .dialog {
    --fill: color-mix(in srgb, var(--fg) 6%, transparent);
    /* Text fields (.filled): their edge, and what marks the one typed in, before its colour: a ring around it. */
    --mark: inset 0 0 0 1.5px; --edge: inset 0 0 0 1px color-mix(in srgb, var(--fg) 14%, transparent);
    --field-pad: 0.55rem 0.75rem; --field-round: 7px;
    position: fixed; z-index: 101; left: 50%; top: 50%; translate: -50% -50%; width: min(var(--width), calc(100% - 2rem));
    max-height: calc(100% - 3rem); display: flex; flex-direction: column; overflow: clip;
    border-radius: 12px; color: var(--fg); background: color-mix(in srgb, var(--fg) 4%, var(--bg));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--fg) 12%, transparent), 0 24px 70px rgb(0 0 0 / 0.4);
  }

  header { display: flex; align-items: center; gap: 0.25rem; flex-shrink: 0; min-height: 32px; padding: 0.8rem 0.8rem 0.5rem 1.3rem; }
  header:has(> .icon:first-child) { padding-left: 0.8rem; }
  h2 { flex: 1; min-width: 0; margin: 0; font-size: 1.05rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .icon {
    display: grid; place-items: center; flex-shrink: 0; width: 32px; height: 32px; min-height: 0; padding: 0; border: none; border-radius: 7px;
    color: var(--muted); background: none;
  }
  .icon:hover, header :global(.tool:hover) { color: var(--fg); background: var(--fill); }
  header :global(.tool) {
    display: grid; place-items: center; flex-shrink: 0; width: 32px; height: 32px; min-height: 0; padding: 0; border: none; border-radius: 7px;
    color: var(--muted); background: none;
  }
  header :global(.tool:disabled) { opacity: 0.4; }
  footer { display: flex; justify-content: flex-end; gap: 0.5rem; flex-shrink: 0; padding: 0.9rem 1.3rem 1.2rem; }
  .action, .cancel { flex-shrink: 0; min-width: 5.5rem; padding: 0.45rem 1rem; border: none; border-radius: 7px; font-size: 0.9rem; }
  .cancel { color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .cancel:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .action { font-weight: 600; color: #fff; background: var(--accent); }
  .action:hover:not(:disabled) { color: #fff; filter: brightness(1.08); }
  .action:disabled { opacity: 0.45; cursor: default; }

  .body {
    flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0.4rem 1.3rem 1.3rem;
    display: flex; flex-direction: column; gap: 1.1rem;
  }

  .body:has(+ footer) { padding-bottom: 0.4rem; }

  /* Filled text fields, for any dialog. The one typed in is marked in the accent: a ring around it, or on a phone, where
     fields are rounder and have no edge, a line under it. */
  .dialog :global(.filled) {
    display: block; width: 100%; box-sizing: border-box; padding: var(--field-pad); border: none; border-radius: var(--field-round); outline: none;
    font: inherit; font-size: 0.92rem; color: var(--fg); background: var(--fill);
    box-shadow: var(--edge); transition: box-shadow 200ms ease, background 200ms ease;
  }
  .dialog :global(.filled:focus), .dialog :global(.filled:focus-within) {
    box-shadow: var(--mark) var(--accent); background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  .dialog :global(.field-label) { padding-left: 0.2rem; font-size: 0.78rem; font-weight: 600; letter-spacing: 0.02em; color: var(--muted); }

  /* A phone: the whole screen, under the status bar, its bar on top as in its own apps. */
  :global(html.mobile) .dialog {
    --mark: inset 0 -2px 0; --edge: var(--mark) transparent; --field-pad: 0.75rem 0.9rem; --field-round: 14px;
    inset: var(--seen-top) 0 var(--seen-bottom); translate: none; width: auto; max-height: none; border-radius: 0; box-shadow: none;
    padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); background: var(--bg);
  }
  /* …or, for a field or two, docked at the bottom (over the keyboard while it is up). */
  :global(html.mobile) .dialog.compact {
    --sheet: color-mix(in srgb, var(--fg) 7%, var(--bg));
    top: auto; max-height: calc(100% - var(--seen-top) - var(--seen-bottom) - 1rem); padding-top: 0; border-radius: 28px 28px 0 0;
    transition: bottom 120ms ease-out; background: var(--sheet);
    /* The second shadow is its colour carried on below it, down to a keyboard that has settled a little lower. */
    box-shadow: 0 -8px 30px rgb(0 0 0 / 0.22), 0 80px 0 0 var(--sheet);
  }
  :global(html.mobile) .dialog.compact .body { padding-bottom: 1.1rem; }
  :global(html.mobile) header, :global(html.mobile) header:has(> .icon:first-child) { padding: 0.4rem 0.5rem; min-height: 56px; }
  :global(html.mobile) h2 { font-size: 1.15rem; }
  :global(html.mobile) .icon { width: 44px; height: 44px; border-radius: 50%; color: var(--fg); }
  :global(html.mobile) header :global(.tool) { width: 40px; height: 40px; border-radius: 50%; }
  :global(html.mobile) .action {
    min-width: 0; min-height: 40px; padding: 0 1.3rem; border-radius: 999px; font-size: 1rem;
    color: color-mix(in srgb, var(--accent) 85%, var(--fg)); background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  :global(html.mobile) .action:hover:not(:disabled) { color: var(--accent); filter: none; background: color-mix(in srgb, var(--accent) 22%, transparent); }
  :global(html.mobile) .body { padding: 0.8rem 1.1rem 2rem; gap: 1.3rem; }
  :global(html.mobile) .dialog :global(.filled) { font-size: 1.05rem; }
</style>
