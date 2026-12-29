<script lang="ts">
  import { isMobile } from '../platform/platform'
  import { settings } from '../settings/settings.svelte'
  import FooterText from './FooterText.svelte'
  import { pageLine, type LineAbout } from './pageLine.svelte'

  // The line above the page: the chapter's name, or what the reader chose for its left, middle and right (Settings → Pages).
  let {
    page,
    left,
    chapter,
    title,
    named,
    besideClock,
    padLeft,
    padRight,
    onpointerdown,
    onclick,
  }: LineAbout & {
    /** Two books are side by side: say which one this is. */
    named: boolean
    /** The full screen clock is in its corner. */
    besideClock: boolean
    /** Room for the camera, where it is in the line. */
    padLeft?: string
    padRight?: string
    onpointerdown: () => void
    onclick: () => void
  } = $props()

  const places = $derived([settings.headerLeft, isMobile ? 'none' : settings.headerMiddle, settings.headerRight] as const)
  const line = pageLine(() => places, () => ({ page, left, chapter, title }))
  const [first, second, third] = $derived(line.words)
  const name = $derived(named && !places.includes('title') ? title : '')
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (keys have their own) -->
<header class:middle={!!second} class:beside-clock={besideClock} style:padding-left={padLeft} style:padding-right={padRight} {onpointerdown} {onclick}>
  <span class="words">{#if name}<b>{name}</b>{first ? ' · ' : ''}{/if}<FooterText text={first} /></span>
  {#if second}<span class="words"><FooterText text={second} /></span>{/if}
  {#if second || third}<span class="words end"><FooterText text={third} /></span>{/if}
</header>

<style>
  /* Padded clear of the bookmark ribbon in the corner, and of the full screen clock when that is shown. */
  header {
    display: flex; align-items: center; justify-content: space-between; gap: 1rem;
    height: var(--head-h); flex-shrink: 0; overflow: hidden; padding: 0 2.75rem 0 1rem;
    font-size: 0.8rem; color: var(--muted); font-variant-numeric: tabular-nums;
    user-select: none; -webkit-user-select: none; /* holding it must not select the chapter's name */
  }
  header.beside-clock { padding-right: 9.5rem; }
  /* With something in the middle, the sides are equal. */
  header.middle { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
  .words { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: pre; }
  .end { text-align: right; }
  b { font-weight: 600; color: var(--fg); }
</style>
