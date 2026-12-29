<script lang="ts">
  import type { Snippet } from 'svelte'
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { isMobile } from '../platform/platform'
  import { settings } from '../settings/settings.svelte'
  import FooterText from './FooterText.svelte'
  import { figure, formatMinutes } from './footerItems'
  import { pageLine, type LineAbout } from './pageLine.svelte'

  // The line under the page: what the reader chose for its left, middle and right (Settings → Pages), and at the very
  // bottom a thin line of how far they are. While a voice reads, the middle, right under its player, says how long there
  // is left to listen; the reader's own reading time means nothing then, so it steps aside.
  let {
    page,
    left,
    chapter,
    title,
    faded,
    bare,
    lead,
  }: LineAbout & {
    /** The reading controls are up, over it. */
    faded: boolean
    /** It has nothing to show and no room of its own: the folded footnotes are over the page's corner. */
    bare: boolean
    /** Something before the left place (the folded footnotes). */
    lead?: Snippet
  } = $props()

  const places = $derived([settings.footerLeft, isMobile ? 'none' : settings.footerMiddle, settings.footerRight] as const)
  const line = pageLine(() => places, () => ({ page, left, chapter, title }))
  const listening = $derived(left.listening)
  const perMinute = $derived(listening && left.wordsAt(settings.speechRate))
  const [first, second, third] = $derived(line.words)
  const share = $derived(
    settings.footerLine === 'chapter'
      ? left.chapterShare
      : settings.footerLine === 'book' && page && page.total > 0
        ? (page.current + 1) / page.total
        : null,
  )
</script>

<footer class:faded class:bare class:middle={!!listening || !!second} class:listening={!!listening}>
  <div class="place">
    {@render lead?.()}
    <span class="words side"><FooterText text={first} /></span>
  </div>
  {#if listening}
    <div class="place voice">
      <span class="time">
        <Icon name="listen" size={14} />
        <span class="words"><FooterText text={t('foot.listening', { chapter: figure(formatMinutes(listening.chapter)), book: figure(formatMinutes(listening.book)) })} /></span>
      </span>
      {#if perMinute}<span class="pace"><FooterText text={`·  ${t('foot.wordsMinute', { n: figure(String(perMinute)) })}`} /></span>{/if}
    </div>
  {:else if second}
    <div class="place"><span class="words"><FooterText text={second} /></span></div>
  {/if}
  <div class="place end"><span class="words side"><FooterText text={third} /></span></div>
  {#if share !== null}<div class="line" aria-hidden="true"><i style:scale="{share} 1"></i></div>{/if}
</footer>

<style>
  footer {
    position: relative; container-type: inline-size; display: flex; align-items: center; justify-content: space-between; gap: 1rem;
    height: var(--footer-h); flex-shrink: 0; padding: 0 1rem var(--foot-room, 0px); font-size: 0.8rem; color: var(--muted);
    font-variant-numeric: tabular-nums; user-select: none; -webkit-user-select: none; transition: opacity 150ms ease;
  }
  footer.faded { opacity: 0; }
  footer.bare { padding-bottom: 0; }
  footer.bare .place { position: absolute; bottom: calc(6px + var(--foot-room, 0px)); border-radius: 999px; background: var(--bg); }
  /* With something in the middle, the sides are equal, so it is in the middle of the page. */
  footer.middle { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
  .place { display: flex; align-items: center; gap: 0.5rem; min-width: 0; }
  .end { justify-content: flex-end; }
  .words { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: pre; }
  /* The time left, and how many words a minute that is where there is room: on a second line, it is out of sight. */
  .voice { grid-column: 2; flex-wrap: wrap; justify-content: center; column-gap: 0.4rem; height: 1.4em; line-height: 1.4; overflow: hidden; animation: settle 260ms ease-out; }
  .time { display: flex; align-items: center; gap: 0.4rem; min-width: 0; max-width: 100%; }
  .voice :global(svg) { flex-shrink: 0; color: var(--accent); }
  .pace { flex-shrink: 0; white-space: pre; }
  @keyframes settle { from { opacity: 0; translate: 0 4px; } }
  :global(html.no-motion) .voice { animation: none; }

  .line { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; overflow: hidden; background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .line i {
    display: block; height: 100%; border-radius: 0 2px 2px 0; transform-origin: 0 50%;
    background: color-mix(in srgb, var(--accent) 75%, transparent); transition: scale 300ms ease;
  }
  :global(html.no-motion) .line i { transition: none; }

  /* A phone or a narrow window has no room beside the listening time. */
  @container (max-width: 640px) {
    .listening .side { display: none; }
    .voice { margin: 0 -0.8rem; }
  }
</style>
