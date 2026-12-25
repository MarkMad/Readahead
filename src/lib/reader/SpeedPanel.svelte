<script lang="ts">
  import { t } from '../i18n'
  import { settings, SPEECH_RATE, SPEECH_RATE_PRESETS } from '../settings/settings.svelte'
  import { formatRate } from './AloudPill.svelte'

  // How fast the voice goes, over the player when its speed is pressed: the usual speeds, a slider, and a step slower or
  // faster. It stays open, so a speed can be tried and changed again.
  let {
    onRate,
    wordsAt,
  }: {
    onRate: (rate: number) => void
    /** How many words a minute the voice says at a speed; null until it is known. */
    wordsAt: (rate: number) => number | null
  } = $props()

  /** While the slider is dragged it shows its value; the voice takes it when let go. */
  let draft = $state<number | null>(null)
  const shown = $derived(draft ?? settings.speechRate)
  const words = $derived(wordsAt(shown))

  function set(rate: number) {
    draft = null
    onRate(Math.min(SPEECH_RATE.max, Math.max(SPEECH_RATE.min, Math.round(rate * 100) / 100)))
  }
  const same = (a: number, b: number) => Math.abs(a - b) < 0.001
</script>

<div class="speed" role="group" aria-label={t('aloud.speed')}>
  <div class="row">
    <button class="step" onclick={() => set(settings.speechRate - SPEECH_RATE.step)} disabled={same(settings.speechRate, SPEECH_RATE.min)} title={t('aloud.slower')} aria-label={t('aloud.slower')}>−</button>
    <div class="now" aria-live="polite">
      <strong>{formatRate(shown)}</strong>
      <span class="words">{words === null ? ' ' : t('aloud.wordsMinute', { n: words })}</span>
    </div>
    <button class="step" onclick={() => set(settings.speechRate + SPEECH_RATE.step)} disabled={same(settings.speechRate, SPEECH_RATE.max)} title={t('aloud.faster')} aria-label={t('aloud.faster')}>+</button>
  </div>
  <input type="range" min={SPEECH_RATE.min} max={SPEECH_RATE.max} step={SPEECH_RATE.step} value={settings.speechRate} style:--fill="{((shown - SPEECH_RATE.min) / (SPEECH_RATE.max - SPEECH_RATE.min)) * 100}%"
    oninput={(e) => (draft = +e.currentTarget.value)} onchange={(e) => set(+e.currentTarget.value)} aria-label={t('aloud.speed')} />
  <div class="usual">
    {#each SPEECH_RATE_PRESETS as rate (rate)}
      <button class:on={same(rate, shown)} aria-pressed={same(rate, settings.speechRate)} onclick={() => set(rate)}>{formatRate(rate)}</button>
    {/each}
  </div>
</div>

<style>
  .speed {
    background: var(--surface); border: 1px solid var(--edge);
    width: min(19rem, calc(100vw - 1.5rem)); box-sizing: border-box; padding: 0.7rem 0.8rem; border-radius: 16px;
    display: flex; flex-direction: column; gap: 0.6rem; font-variant-numeric: tabular-nums;
    animation: rise 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes rise { from { opacity: 0; translate: 0 12px; } }
  :global(html.no-motion) .speed { animation: none; }
  .row { display: flex; align-items: center; justify-content: space-between; }
  .now { display: flex; flex-direction: column; align-items: center; line-height: 1.25; }
  .now strong { font-size: 1.25rem; }
  .words { color: var(--muted); font-size: 0.8rem; white-space: pre; }
  button {
    border: none; border-radius: 999px; font: inherit; color: inherit;
    background: color-mix(in srgb, var(--fg) 7%, transparent);
  }
  button:hover:not(:disabled) { background: color-mix(in srgb, var(--fg) 13%, transparent); }
  button:disabled { opacity: 0.4; }
  .step { width: 40px; height: 40px; font-size: 1.3rem; line-height: 1; }
  /* A phone makes every button 44px high, which would make these oval. */
  :global(html.mobile) button { min-height: 0; }
  :global(html.mobile) .speed { width: min(20rem, calc(100vw - 1.5rem)); padding: 0.8rem 0.9rem 0.9rem; border-radius: 24px; font-size: 0.95rem; }
  :global(html.mobile) .usual button { height: 38px; }
  input { width: 100%; margin: 0; accent-color: var(--accent); }
  .usual { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.35rem; }
  .usual button { height: 34px; }
  .usual button.on, .usual button.on:hover { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); font-weight: 600; }
</style>
