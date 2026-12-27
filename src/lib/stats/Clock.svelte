<script lang="ts">
  import { t } from '../i18n'
  import { levels, type Measure, type Sum } from './compute'
  import { amount, dayName, hourName } from './format'

  // When reading happens: a row for each day of the week, a square for each hour.
  let { grid, measure }: { grid: Sum[][]; measure: Measure } = $props()
  const all = $derived(grid.flat().map((s) => s[measure]))
  const level = $derived(levels(all))
  const most = $derived(Math.max(1, ...all))
</script>

<div class="rh-stats-clock" role="img" aria-label={t('stats.clock')}>
  {#each grid as row, day (day)}
    <span class="rh-stats-label">{dayName(day)}</span>
    {#each row as sum, hour (hour)}
      <div
        class="rh-stats-cell"
        style:--rh-stats-i={day + hour}
        data-weekday={day}
        data-hour={hour}
        data-level={level(sum[measure])}
        data-tip="{amount(sum, measure)}&#10;{dayName(day, true)}, {hourName(hour)}"
        style:--rh-stats-heat={(sum[measure] / most).toFixed(3)}
      ></div>
    {/each}
  {/each}
  <span></span>
  {#each [0, 6, 12, 18] as hour (hour)}<span class="rh-stats-label rh-stats-hour">{hourName(hour)}</span>{/each}
</div>
