<script lang="ts">
  import { t } from '../i18n'
  import { isMobile } from '../platform/platform'
  import { phoneFullscreen } from '../platform/fullscreen.svelte'
  import { MIDDLE, TAP_ACTIONS, TAP_PRESETS, presetOf, type TapAction } from '../reader/tapZones'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import { settings, updateSettings } from './settings.svelte'

  // A small page with its nine zones: one is picked by tapping it, then what it does from the list.
  const ICONS: Record<TapAction, IconName | null> = {
    none: null, previous: 'back', next: 'chevron', controls: 'sliders', contents: 'toc', search: 'search', notes: 'notes',
    bookmark: 'bookmark', aloud: 'listen', auto: 'autoScroll', theme: 'palette', fullscreen: 'fullscreen',
  }
  /** The web version on a phone has no full screen to go into. */
  const actions = TAP_ACTIONS.filter((a) => !isMobile || phoneFullscreen || a !== 'fullscreen')
  const zones = $derived(settings.tapZones)
  const preset = $derived(presetOf(zones))
  let picked = $state(5)

  const label = (a: TapAction) => t(`tap.action.${a}`)
  const PLACES = ['topLeft', 'top', 'topRight', 'left', 'middle', 'right', 'bottomLeft', 'bottom', 'bottomRight'] as const
  const choose = (action: TapAction) => updateSettings({ tapZones: zones.map((a, i) => (i === picked ? action : a)) })
</script>

<section>
  <h3>{t('tap.title')}</h3>
  <div class="chips" role="group" aria-label={t('tap.title')}>
    {#each TAP_PRESETS as p (p.id)}
      <button class="chip" class:active={preset === p.id} aria-pressed={preset === p.id} onclick={() => updateSettings({ tapZones: [...p.zones] })}>
        {t(`tap.preset.${p.id}`)}
      </button>
    {/each}
  </div>
  <div class="page" role="group" aria-label={t('tap.zones')}>
    {#each zones as action, i (i)}
      {@const icon = ICONS[action]}
      <button
        class="zone {action}"
        class:active={picked === i}
        disabled={i === MIDDLE}
        aria-pressed={picked === i}
        aria-label="{t(`tap.place.${PLACES[i]!}`)}: {label(action)}"
        onclick={() => (picked = i)}
      >
        {#if icon}<Icon name={icon} size={18} />{/if}
        <span>{label(action)}</span>
      </button>
    {/each}
  </div>
  <p class="hint">{t('tap.hint')}</p>
  <div class="chips" role="group" aria-label={t(`tap.place.${PLACES[picked]!}`)}>
    {#each actions as action (action)}
      <button class="chip" class:active={zones[picked] === action} aria-pressed={zones[picked] === action} onclick={() => choose(action)}>{label(action)}</button>
    {/each}
  </div>
  <p class="hint last">{t('tap.note')}</p>
</section>

<style>
  button { font: inherit; cursor: pointer; }
  .page {
    display: grid; grid-template: repeat(3, 1fr) / 1fr 1.6fr 1fr; gap: 3px; box-sizing: border-box;
    width: min(100%, 270px); height: 230px; margin: 0.8rem auto 0; padding: 5px; border-radius: 12px; background: var(--bg);
    border: 1px solid color-mix(in srgb, var(--muted) 28%, transparent); box-shadow: 0 2px 8px rgb(0 0 0 / 0.06);
  }
  .zone {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-width: 0; min-height: 0; padding: 0 3px;
    border: 1px solid transparent; border-radius: 8px; background: color-mix(in srgb, var(--fg) 5%, transparent);
    color: var(--muted); font-size: 0.68rem; line-height: 1.15; text-align: center; overflow-wrap: anywhere;
    transition: border-color 160ms ease, background-color 160ms ease;
  }
  .zone.previous, .zone.next { color: var(--fg); background: color-mix(in srgb, var(--fg) 9%, transparent); }
  .zone:not(:disabled):hover { background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .zone:disabled { cursor: default; opacity: 0.75; }
  .zone.active, .zone.active:not(:disabled):hover { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }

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

  :global(html.mobile) .page { width: min(100%, 300px); height: 240px; }
  :global(html.mobile) .zone { font-size: 0.75rem; }
  :global(html.mobile) .hint { font-size: 0.9rem; }
  :global(html.mobile) .chip { padding: 0.6rem 0.95rem; font-size: 0.95rem; }
</style>
