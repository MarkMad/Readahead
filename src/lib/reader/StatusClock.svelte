<script lang="ts">
  import { locale } from '../i18n'
  import { onMount } from 'svelte'

  // The Battery Status API is there in WebView2 (Windows) but not in the macOS
  // and Linux webviews; where it is missing, only the time shows.
  interface BatteryManager extends EventTarget {
    level: number
    charging: boolean
  }

  let time = $state('')
  let battery = $state<{ level: number; charging: boolean } | null>(null)

  const tick = () => (time = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }))

  onMount(() => {
    tick()
    const clock = setInterval(tick, 10_000)

    let manager: BatteryManager | null = null
    const read = () => manager && (battery = { level: manager.level, charging: manager.charging })
    ;(navigator as Navigator & { getBattery?: () => Promise<BatteryManager> })
      .getBattery?.()
      .then((m) => {
        manager = m
        read()
        for (const ev of ['levelchange', 'chargingchange']) m.addEventListener(ev, read)
      })
      .catch(() => {})

    return () => {
      clearInterval(clock)
      for (const ev of ['levelchange', 'chargingchange']) manager?.removeEventListener(ev, read)
    }
  })

  const pct = $derived(battery ? Math.round(battery.level * 100) : 0)
</script>

<div class="status" aria-hidden="true">
  <span class="time">{time}</span>
  {#if battery}
    <span class="battery" class:low={pct <= 20 && !battery.charging}>
      <svg width="22" height="12" viewBox="0 0 22 12" fill="none" stroke="currentColor" stroke-width="1.3">
        <rect x="0.65" y="0.65" width="18" height="10.7" rx="2.5" />
        <path d="M20.5 4v4" stroke-linecap="round" />
        <rect x="2.4" y="2.4" width={(pct / 100) * 14.6} height="7.2" rx="1.2" fill="currentColor" stroke="none" />
      </svg>
      {pct}%
      <!-- Drawn, as the character for it is a yellow picture on a phone. -->
      {#if battery.charging}<svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor"><path d="M5 0 0 7h3.2L2.6 12 8 4.8H4.6z" /></svg>{/if}
    </span>
  {/if}
</div>

<style>
  .status {
    position: absolute; top: calc((var(--head-h, 28px) - 16px) / 2); right: var(--clock-right, 14px); z-index: 5; display: flex; align-items: center; gap: 0.7rem;
    font-size: 0.75rem; color: var(--muted); font-variant-numeric: tabular-nums;
    pointer-events: none; user-select: none; opacity: 0.85;
  }
  .battery { display: inline-flex; align-items: center; gap: 0.3rem; }
  .battery.low { color: var(--danger); }
</style>
