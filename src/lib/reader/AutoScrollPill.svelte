<script lang="ts">
  import { t } from '../i18n'
  import { settings, updateSettings } from '../settings/settings.svelte'
  import Icon from '../ui/Icon.svelte'
  import AloudPill from './AloudPill.svelte'
  import { AUTO_PACE, stepPace } from './autoPace'

  // While the book moves by itself: how fast, a pause, and the end of it. In the place of the read aloud player.
  let {
    playing,
    share,
    onToggle,
    onClose,
  }: {
    playing: boolean
    /** How much of this page's time has gone by, 0..1; null while text glides. */
    share: number | null
    onToggle: () => void
    onClose: () => void
  } = $props()

  const step = (by: 1 | -1) => updateSettings({ autoPace: stepPace(settings.autoPace, by) })
</script>

<AloudPill label={t('auto.title')}>
  <button onclick={onClose} title="{t('auto.stop')} (Esc)" aria-label={t('auto.stop')}><Icon name="close" size={18} /></button>
  <button onclick={() => step(-1)} disabled={settings.autoPace <= AUTO_PACE.min} title={t('aloud.slower')} aria-label={t('aloud.slower')}><Icon name="minus" size={18} /></button>
  <span class="pace" aria-live="polite">{t('foot.wordsMinute', { n: settings.autoPace })}</span>
  <button onclick={() => step(1)} disabled={settings.autoPace >= AUTO_PACE.max} title={t('aloud.faster')} aria-label={t('aloud.faster')}><Icon name="plus" size={18} /></button>
  <button class="main" onclick={onToggle} title="{playing ? t('aloud.pause') : t('auto.goOn')} ({t('auto.space')})" aria-label={playing ? t('aloud.pause') : t('auto.goOn')}>
    <Icon name={playing ? 'pause' : 'play'} size={20} />
  </button>
  {#if share !== null}<i class="time" aria-hidden="true"><i style:width="{share * 100}%"></i></i>{/if}
</AloudPill>

<style>
  .pace { min-width: 5rem; text-align: center; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  button:disabled { opacity: 0.35; }
  /* The time left to this page, along the bottom of the pill. */
  .time { position: absolute; left: 24px; right: 60px; bottom: 4px; height: 2px; border-radius: 1px; background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .time i { display: block; height: 100%; border-radius: 1px; background: color-mix(in srgb, var(--accent) 80%, transparent); }
</style>
