<script lang="ts">
  import { t } from '../i18n'
  import { timeOf, type Step } from './compute'
  import { briefDay, duration, monthAndYear, number } from './format'

  // Words a minute over time, a point for each day, week or month that had enough reading to tell.
  let { points, step, usual }: { points: { day: string; wpm: number; seconds: number }[]; step: Step; usual: number | null } = $props()

  const values = $derived(points.map((p) => p.wpm))
  /** The scale: whole steps around what there is. */
  const scale = $derived.by(() => {
    const [low, high] = [Math.min(...values), Math.max(...values)]
    const by = high - low > 200 ? 100 : high - low > 80 ? 50 : 20
    const [from, to] = [Math.max(0, Math.floor((low - by / 4) / by) * by), Math.ceil((high + by / 4) / by) * by]
    return { from, to, lines: Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by) }
  })
  const span = $derived(Math.max(1, timeOf(points.at(-1)!.day) - timeOf(points[0]!.day)))
  const x = (day: string) => (points.length < 2 ? 50 : ((timeOf(day) - timeOf(points[0]!.day)) / span) * 100)
  const y = (wpm: number) => 100 - ((wpm - scale.from) / Math.max(1, scale.to - scale.from)) * 100
  const path = $derived(points.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(2)} ${y(p.wpm).toFixed(2)}`).join(''))
  const name = (day: string) => (step === 'month' ? monthAndYear(day) : step === 'week' ? t('stats.weekOf', { day: briefDay(day) }) : briefDay(day))
  /** Each point is found from halfway to the ones beside it. */
  const reach = (i: number) => {
    const at = x(points[i]!.day)
    const left = i ? (at + x(points[i - 1]!.day)) / 2 : 0
    const right = i < points.length - 1 ? (at + x(points[i + 1]!.day)) / 2 : 100
    return { left, width: right - left, at: right > left ? ((at - left) / (right - left)) * 100 : 50 }
  }
</script>

<div class="rh-stats-plot" role="img" aria-label="{t('stats.pace')}: {points.map((p) => `${name(p.day)} ${number(p.wpm)}`).join(', ')}">
  {#each scale.lines as line (line)}
    <div class="rh-stats-gridline" style:top="{y(line)}%"><span class="rh-stats-label">{line}</span></div>
  {/each}
  <div class="rh-stats-plot-area">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path class="rh-stats-area" d="{path}L{x(points.at(-1)!.day)} 100L{x(points[0]!.day)} 100Z" />
      <path class="rh-stats-line" d={path} vector-effect="non-scaling-stroke" />
    </svg>
    {#if usual !== null && points.length > 1}<div class="rh-stats-usual" style:top="{y(usual)}%"></div>{/if}
    {#each points as p, i (p.day)}
      {@const r = reach(i)}
      <div
        class="rh-stats-reach"
        style:left="{r.left}%"
        style:width="{r.width}%"
        style:--rh-stats-x="{r.at}%"
        style:--rh-stats-y="{y(p.wpm)}%"
        data-only={points.length < 2 ? '' : undefined}
        data-tip="{t('foot.wordsMinute', { n: number(p.wpm) })}&#10;{name(p.day)} · {duration(p.seconds)}"
      ></div>
    {/each}
  </div>
</div>
<div class="rh-stats-ends">
  <span class="rh-stats-label">{briefDay(points[0]!.day)}</span>
  {#if points.length > 1}<span class="rh-stats-label">{briefDay(points.at(-1)!.day)}</span>{/if}
</div>
