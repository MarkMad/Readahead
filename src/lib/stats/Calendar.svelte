<script lang="ts">
  import { t } from '../i18n'
  import { levels, weeksOf, type Day, type Measure } from './compute'
  import { amount, dayName, fullDay, monthName } from './format'

  // `still`: no day can be picked.
  // A square for each day, a column for each week, as dark as the day was full of reading. One can be picked.
  let {
    days,
    from,
    to,
    measure,
    picked = $bindable(null),
    still = false,
  }: { days: Map<string, Day>; from: string; to: string; measure: Measure; picked?: string | null; still?: boolean } = $props()

  const weeks = $derived(weeksOf(from, to))
  const inside = $derived([...days.values()].filter((d) => d.day >= from && d.day <= to))
  const level = $derived(levels(inside.map((d) => d[measure])))
  const most = $derived(Math.max(1, ...inside.map((d) => d[measure])))
  const nothing = { seconds: 0, words: 0, pages: 0 }

  /** The month that begins in a week, for the line above; not in the first when another follows at once. */
  const month = (week: (string | null)[], i: number) => {
    const first = week.find((d) => d?.endsWith('-01')) ?? (i === 0 ? week.find((d) => d) : null)
    if (!first || (i === 0 && weeks.slice(1, 3).some((w) => w.some((d) => d?.endsWith('-01'))))) return ''
    return i > weeks.length - 2 && weeks.length > 6 ? '' : monthName(first)
  }

  let grid: HTMLDivElement
  // The latest weeks are at the right end, which a phone has no room for at first.
  $effect(() => {
    void weeks
    const box = grid.parentElement!.parentElement!
    let width = 0
    const watch = new ResizeObserver(() => {
      if (box.clientWidth !== width) box.scrollLeft = box.scrollWidth
      width = box.clientWidth
    })
    watch.observe(box)
    return () => watch.disconnect()
  })

  /** The one Tab goes to; the arrows go on from there. */
  const stop = $derived(picked && picked >= from && picked <= to ? picked : to)
  function keydown(e: KeyboardEvent) {
    const cells = [...grid.querySelectorAll<HTMLElement>('[data-day]')]
    const at = cells.indexOf(e.target as HTMLElement)
    if (at < 0) return
    const by = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key]
    if (by !== undefined) cells[at + by]?.focus()
    else if (e.key === 'Enter' || e.key === ' ') pick(cells[at]!.dataset.day!)
    else return
    e.preventDefault()
  }
  const pick = (day: string) => still || (picked = picked === day ? null : day)
</script>

<div class="rh-stats-scroll">
  <div class="rh-stats-calendar" style:--rh-stats-weeks={weeks.length}>
    <div class="rh-stats-months" aria-hidden="true">
      {#each weeks as week, i (i)}<span class="rh-stats-label">{month(week, i)}</span>{/each}
    </div>
    <div class="rh-stats-weekdays" aria-hidden="true">
      {#each Array(7) as _, i}<span class="rh-stats-label">{i % 2 ? '' : dayName(i)}</span>{/each}
    </div>
    <!-- svelte-ignore a11y_interactive_supports_focus (its cells take the focus) -->
    <div class="rh-stats-squares" data-still={still ? '' : undefined} role="grid" aria-label={t('stats.calendar')} bind:this={grid} onkeydown={keydown}>
      {#each weeks as week, i (i)}
        <div class="rh-stats-week" role="row" style:--rh-stats-i={i}>
          {#each week as day, j (j)}
            {#if day}
              {@const d = days.get(day)}
              {@const value = d?.[measure] ?? 0}
              <!-- svelte-ignore a11y_click_events_have_key_events (the grid has them) -->
              <div
                class="rh-stats-cell"
                role="gridcell"
                tabindex={day === stop ? 0 : -1}
                aria-selected={day === picked}
                aria-label="{fullDay(day)}: {amount(d ?? nothing, measure)}"
                data-day={day}
                data-level={level(value)}
                data-tip="{amount(d ?? nothing, measure)}&#10;{fullDay(day)}"
                style:--rh-stats-heat={(value / most).toFixed(3)}
                onclick={() => pick(day)}
              ></div>
            {:else}
              <div class="rh-stats-cell" data-outside role="gridcell"></div>
            {/if}
          {/each}
        </div>
      {/each}
    </div>
  </div>
</div>
