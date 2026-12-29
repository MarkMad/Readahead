<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { listen } from '@tauri-apps/api/event'
  import { t } from '../i18n'
  import type { Book } from '../library/library'
  import { isFinished } from '../library/libraryView'
  import { sync } from '../sync/sync.svelte'
  import Icon from '../ui/Icon.svelte'
  import { appear } from './appear'
  import Calendar from './Calendar.svelte'
  import { booksOf, dayOf, daysOf, local, plusDays, startDay, timeLeft, today, totalsOf } from './compute'
  import Count from './Count.svelte'
  import { briefDay, duration, number } from './format'
  import type { Session } from './session'
  import { CHANGED, listSessions, shownSessions } from './stats.svelte'
  import StatsCardDialog from './StatsCardDialog.svelte'
  import Strands from './Strands.svelte'
  import Tips from './Tips.svelte'

  // The statistics of one book, on its page. Nothing until it has been read, or when the reader left it out of them.
  let { book, onMore }: { book: Book; onMore: () => void } = $props()

  let all = $state.raw<Session[]>([])
  const load = () => listSessions().then((s) => (all = s.filter((x) => x.bookId === book.id)), console.error)
  onMount(() => {
    void load()
    const off = listen(CHANGED, load)
    return () => void off.then((f) => f())
  })
  $effect(() => {
    if (sync.changes) untrack(load)
  })

  const sessions = $derived(shownSessions(all).map((s) => ({ ...s, title: book.title, author: book.author })))
  const stat = $derived(booksOf(sessions)[0])
  const totals = $derived(totalsOf(sessions))
  const days = $derived(daysOf(sessions))
  const left = $derived(isFinished(book) ? null : timeLeft(sessions, book.progress))
  const first = $derived(sessions[0] ? startDay(sessions[0]) : '')
  const last = $derived(sessions.length ? dayOf(local(sessions.at(-1)!.endedAt, sessions.at(-1)!.offset)) : '')
  /** The year up to now, or for a book of long ago the year up to when it was put down. */
  const to = $derived(last && last < plusDays(today(), -364) ? last : today())
  const from = $derived(plusDays(to, -364))
  let sharing = $state(false)
</script>

{#snippet tile(name: string, value: number, show: (n: number) => string, label: string, sub = '')}
  <div class="rh-stats-tile" data-stat={name}>
    <dd class="rh-stats-value"><Count {value} {show} /></dd>
    <dt class="rh-stats-label">{label}</dt>
    {#if sub}<dd class="rh-stats-sub">{sub}</dd>{/if}
  </div>
{/snippet}

{#if stat}
  <Tips data-on="book" data-measure="seconds">
    <section class="rh-stats-card" data-card="book" {@attach appear}>
      <div class="rh-stats-card-head">
        <h3 class="rh-stats-heading">{t('stats.title')}</h3>
        <span class="rh-stats-book-acts">
          <button class="rh-stats-icon" data-act="share" aria-label={t('quote.shareAction')} title={t('quote.shareAction')} onclick={() => (sharing = true)}><Icon name="image" size={17} /></button>
          <button class="rh-stats-icon" data-act="more" aria-label={t('stats.allOfBook')} title={t('stats.allOfBook')} onclick={onMore}><Icon name="stats" size={17} /></button>
        </span>
      </div>
      <dl class="rh-stats-tiles">
        {@render tile('time', totals.seconds, duration, t('stats.time'), totals.listened >= 60 ? t('stats.listened', { time: duration(totals.listened) }) : '')}
        {#if left !== null}{@render tile('left', left, duration, t('stats.left'))}{/if}
        {@render tile('days', totals.days, number, t('stats.days', { n: totals.days }), t('stats.nSessions', { n: totals.sessions }))}
        {#if totals.wpm}{@render tile('pace', totals.wpm, number, t('stats.wpm'))}{/if}
      </dl>
      <Strands book={stat} />
      <div class="rh-stats-book-sums rh-stats-label"><span>{first === last ? briefDay(first) : `${briefDay(first)} – ${briefDay(last)}`}</span></div>
      <Calendar {days} {from} {to} measure="seconds" still />
    </section>
  </Tips>
  {#if sharing}
    <StatsCardDialog {sessions} from="" to={today()} calendar={{ from, to }} measure="seconds" about={book.title} kind="books" onClose={() => (sharing = false)} />
  {/if}
{/if}
