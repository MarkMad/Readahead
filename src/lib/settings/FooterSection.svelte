<script lang="ts">
  import { t, locale } from '../i18n'
  import { isMobile } from '../platform/platform'
  import FooterText from '../reader/FooterText.svelte'
  import { FOOTER_ITEMS, FOOTER_LINES, footerText, type FooterFacts, type FooterItem } from '../reader/footerItems'
  import { settings, updateSettings } from './settings.svelte'

  // The lines above and under the page. The controls cover the real ones while the settings are open, so a small page stands
  // in for it here: a place in either line is picked by tapping it, then what it shows from the one list.
  type Side = 'Left' | 'Middle' | 'Right'
  type Place = `${'header' | 'footer'}${Side}`
  const LINES = [
    { line: 'header', label: t('head.title') },
    { line: 'footer', label: t('foot.title') },
  ] as const
  /** A phone's line has room for two. */
  const PLACES: { side: Side; label: string }[] = [
    { side: 'Left', label: t('foot.left') },
    ...(isMobile ? [] : [{ side: 'Middle' as const, label: t('foot.middle') }]),
    { side: 'Right', label: t('foot.right') },
  ]
  let place = $state<Place>('headerLeft')
  const placeLabel = $derived(LINES.flatMap((l) => PLACES.map((p) => ({ id: `${l.line}${p.side}`, label: `${l.label}, ${p.label}` }))).find((p) => p.id === place)?.label)

  /** A page of some book, for the small one to show. */
  const SAMPLE: FooterFacts = {
    page: { current: 86, total: 340 },
    chapter: `${t('foot.line.chapter')} 5`,
    title: t('foot.item.title'),
    chapterPages: 12,
    bookPages: 253,
    chapterMinutes: 18,
    bookMinutes: 380,
    clock: new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
  }
  const SHARE = { off: 0, chapter: 0.4, book: 87 / 340 }
  const itemLabel = (id: FooterItem) => t(`foot.item.${id}`)
</script>

{#snippet places({ line, label }: (typeof LINES)[number])}
  <div class="places" role="group" aria-label={label}>
    {#each PLACES as p (p.side)}
      {@const id = `${line}${p.side}` as const}
      {@const words = footerText(settings[id], SAMPLE)}
      <button
        class="place"
        class:active={place === id}
        class:empty={!words}
        aria-pressed={place === id}
        aria-label="{p.label}: {itemLabel(settings[id])}"
        title={p.label}
        onclick={() => (place = id)}
      >
        {#if words}<span><FooterText text={words} /></span>{:else}+{/if}
      </button>
    {/each}
  </div>
{/snippet}

<section>
  <h3>{t('foot.lines')}</h3>
  <div class="mini">
    {@render places(LINES[0])}
    <div class="text" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
    {@render places(LINES[1])}
    {#if settings.footerLine !== 'off'}<div class="line" aria-hidden="true"><i style:width="{SHARE[settings.footerLine] * 100}%"></i></div>{/if}
  </div>
  <p class="hint">{t('foot.hint')}</p>
  <div class="chips" role="group" aria-label={placeLabel}>
    {#each FOOTER_ITEMS as id (id)}
      <button class="chip" class:active={settings[place] === id} aria-pressed={settings[place] === id} onclick={() => updateSettings({ [place]: id })}>
        {itemLabel(id)}
      </button>
    {/each}
  </div>
  <div class="row">
    <span id="footer-line">{t('foot.line')}</span>
    <div class="chips" role="group" aria-labelledby="footer-line">
      {#each FOOTER_LINES as id (id)}
        <button class="chip" class:active={settings.footerLine === id} aria-pressed={settings.footerLine === id} onclick={() => updateSettings({ footerLine: id })}>
          {t(`foot.line.${id}`)}
        </button>
      {/each}
    </div>
  </div>
  <p class="hint last">{t('foot.note')}</p>
</section>

<style>
  /* A page: its line above, the text, and its line under it. */
  .mini {
    position: relative; overflow: hidden; border-radius: 10px; background: var(--bg);
    border: 1px solid color-mix(in srgb, var(--muted) 28%, transparent); box-shadow: 0 2px 8px rgb(0 0 0 / 0.06);
  }
  .text { display: grid; gap: 8px; padding: 0.55rem 1.1rem 0.6rem; }
  .text i { height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--fg) 16%, transparent); }
  .text i:nth-child(3), .text i:last-child { width: 62%; }
  .places { display: flex; align-items: center; justify-content: space-between; gap: 0.3rem; padding: 0.4rem; }
  /* With a middle, the sides are equal, as on the page. */
  .places:has(> :nth-child(3)) { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); }
  .places > :first-child { justify-self: start; }
  .places > :last-child { justify-self: end; }
  button { font: inherit; cursor: pointer; }
  .place {
    flex: 0 1 auto; min-width: 0; min-height: 26px; padding: 0.2rem 0.5rem; border: 1px solid transparent; border-radius: 8px; background: transparent;
    color: var(--muted); font-size: 0.72rem; line-height: 1.25; font-variant-numeric: tabular-nums;
    transition: border-color 160ms ease, background-color 160ms ease;
  }
  /* Three places are too much for one small line: their words go on to a second. */
  .place span { display: block; text-wrap: balance; }
  .place.empty { min-width: 34px; flex-shrink: 0; border: 1px dashed color-mix(in srgb, var(--muted) 45%, transparent); }
  .place:hover { background: color-mix(in srgb, var(--fg) 6%, transparent); color: var(--muted); }
  .place.active, .place.active:hover { border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 9%, transparent); }
  .line { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .line i { display: block; height: 100%; border-radius: 0 2px 2px 0; background: color-mix(in srgb, var(--accent) 75%, transparent); transition: width 300ms ease; }
  :global(html.no-motion) .line i { transition: none; }

  .hint { margin: 0.55rem 0 0.5rem; color: var(--muted); font-size: 0.78rem; }
  .hint.last { margin: 0.8rem 0 0; }
  .chips { display: flex; flex-wrap: wrap; gap: 0.3rem; }
  .chip {
    padding: 0.38rem 0.7rem; border: 1px solid transparent; border-radius: 999px; font-size: 0.8rem;
    background: color-mix(in srgb, var(--fg) 6%, transparent); color: var(--fg);
    transition: border-color 200ms ease, background-color 200ms ease, color 200ms ease;
  }
  .chip:hover { color: var(--accent); }
  .chip.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.4rem 0.75rem; margin-top: 0.9rem; }

  :global(html.mobile) .hint { font-size: 0.9rem; }
  :global(html.mobile) .place { min-height: 36px; font-size: 0.8rem; }
  :global(html.mobile) .chip { padding: 0.6rem 0.95rem; font-size: 0.95rem; }
</style>
