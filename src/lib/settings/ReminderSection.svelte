<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'
  import { bridge, loadReminder, saveReminder, type Reminder } from './reminder'

  let reminder = $state(loadReminder())
  let allowed = $state(bridge!.allowed())

  // Android asks for the permission in its own dialog, and notifications can be switched off in its settings:
  // neither tells the page, so look again every second while this is on screen.
  onMount(() => {
    const look = setInterval(() => (allowed = bridge!.allowed()), 1000)
    return () => clearInterval(look)
  })

  function change(next: Partial<Reminder>) {
    reminder = { ...reminder, ...next }
    saveReminder(reminder)
    if (next.on && !bridge!.allowed()) bridge!.ask()
  }
</script>

<section>
  <h3>{t('rem.title')}</h3>
  <label class="line">
    <span>{t('rem.remind')}</span>
    <input type="checkbox" role="switch" checked={reminder.on} onchange={(e) => change({ on: e.currentTarget.checked })} />
  </label>
  {#if reminder.on}
    <label class="line">
      <span>{t('rem.every')}</span>
      <input type="time" value={reminder.time} onchange={(e) => e.currentTarget.value && change({ time: e.currentTarget.value })} />
    </label>
  {/if}
  {#if !allowed && reminder.on}
    <p class="note" role="alert">{t('rem.blocked')}</p>
    <button onclick={() => bridge!.openSettings()}>{t('rem.openSettings')}</button>
  {/if}
</section>

<style>
  h3 { margin: 0 0 0.7rem; font-size: 0.8rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 2.4rem; cursor: pointer; }
  input[type='time'] {
    padding: 0.35rem 0.6rem; border-radius: 8px; font: inherit; color: var(--fg); background: transparent;
    border: 1px solid color-mix(in srgb, var(--muted) 40%, transparent);
  }
  button {
    display: block; width: 100%; margin-top: 0.6rem; padding: 0.6rem 0.7rem; border: none; border-radius: 8px;
    font-size: 0.9rem; text-align: left; color: var(--fg); background: color-mix(in srgb, var(--fg) 6%, transparent);
  }
  .note { margin: 0.5rem 0 0; color: var(--muted); font-size: 0.85rem; }
</style>
