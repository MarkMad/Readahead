<script lang="ts">
  import PillSelect from '../ui/PillSelect.svelte'
  import Reveal from '../ui/Reveal.svelte'
  import type { Setting, SettingValue, Values } from './plugins'

  // The settings a plugin declares in its manifest, drawn as the app draws its own.
  let { settings, values, onchange }: { settings: Setting[]; values: Values; onchange: (key: string, value: SettingValue) => void } = $props()

  // Two plugins on one page may have settings with the same key.
  const uid = $props.id()
  const shown = (s: Setting & { type: 'number' }) => {
    const digits = (String(s.step).split('.')[1] ?? '').length
    return Number(values[s.key]).toFixed(digits)
  }
</script>

{#each settings as s (s.key)}
  {@const id = `${uid}-${s.key}`}
  <div class="setting" class:stacked={s.type === 'text' || s.type === 'number'}>
    <label for={id}>
      <span class="name">{s.name}{#if s.type === 'number'}<span class="value">{shown(s)}</span>{/if}</span>
      {#if s.description}<span class="about">{s.description}</span>{/if}
    </label>
    {#if s.type === 'toggle'}
      <input {id} type="checkbox" role="switch" checked={values[s.key] as boolean} onchange={(e) => onchange(s.key, e.currentTarget.checked)} />
    {:else if s.type === 'number'}
      <input {id} type="range" min={s.min} max={s.max} step={s.step} value={values[s.key] as number} oninput={(e) => onchange(s.key, e.currentTarget.valueAsNumber)} />
    {:else if s.type === 'select'}
      <PillSelect value={values[s.key] as string} options={s.options.map((o) => ({ id: o.value, label: o.name }))} label={s.name} onchange={(v) => onchange(s.key, v)} />
    {:else if s.type === 'color'}
      <input {id} type="color" value={values[s.key] as string} onchange={(e) => onchange(s.key, e.currentTarget.value)} />
    {:else if s.secret}
      <Reveal><input {id} type="password" autocomplete="off" spellcheck="false" value={values[s.key] as string} onchange={(e) => onchange(s.key, e.currentTarget.value)} /></Reveal>
    {:else}
      <input {id} type="text" autocomplete="off" spellcheck="false" value={values[s.key] as string} onchange={(e) => onchange(s.key, e.currentTarget.value)} />
    {/if}
  </div>
{/each}

<style>
  .setting { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
  .setting.stacked { flex-direction: column; align-items: stretch; gap: 0.4rem; }
  label { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
  .name { display: flex; justify-content: space-between; gap: 0.75rem; }
  .value { color: var(--muted); font-variant-numeric: tabular-nums; }
  .about { color: var(--muted); font-size: 0.8rem; line-height: 1.4; }
  input:is([type='text'], [type='password']) {
    width: 100%; padding: 0.5rem 0.65rem; border-radius: 10px; font: inherit; color: var(--fg); outline: none;
    background: color-mix(in srgb, var(--fg) 6%, transparent); border: 1px solid transparent;
  }
  input:is([type='text'], [type='password']):focus { border-color: var(--accent); }
  /* As the app's own (settings/SettingsPanel.svelte). */
  input[type='range'] { appearance: none; -webkit-appearance: none; width: 100%; height: 28px; margin: 0; background: transparent; cursor: pointer; }
  input[type='range']::-webkit-slider-runnable-track { height: 5px; border-radius: 3px; background: color-mix(in srgb, var(--fg) 14%, transparent); }
  input[type='range']::-webkit-slider-thumb {
    appearance: none; -webkit-appearance: none; width: 19px; height: 19px; margin-top: -7px; border-radius: 50%;
    background: var(--accent); box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
  }
  input[type='range']::-moz-range-track { height: 5px; border: none; border-radius: 3px; background: color-mix(in srgb, var(--fg) 14%, transparent); }
  input[type='range']::-moz-range-thumb {
    width: 19px; height: 19px; border: none; border-radius: 50%;
    background: var(--accent); box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
  }
  input[type='color'] { flex-shrink: 0; width: 44px; height: 32px; padding: 0; border: none; border-radius: 8px; background: none; cursor: pointer; }
</style>
