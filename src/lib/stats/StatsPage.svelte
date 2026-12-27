<script lang="ts" module>
  import type { Measure } from './compute'
  /** What was chosen last, until the app is closed. */
  const last = { range: 'year', measure: 'seconds' as Measure }
</script>

<script lang="ts">
  import './stats.css'
  import { onMount, untrack } from 'svelte'
  import { listen } from '@tauri-apps/api/event'
  import { t } from '../i18n'
  import type { Key } from '../i18n/en'
  import type { Book } from '../library/library'
  import { saveMarkdown as saveText } from '../library/exportNotes.svelte'
  import { settings } from '../settings/settings.svelte'
  import { sync, syncNow, syncSetUp } from '../sync/sync.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import Menu from '../ui/Menu.svelte'
  import { bookMenu, menuAction, toggleMenuAtButton } from '../ui/menuState.svelte'
  import PillSelect from '../ui/PillSelect.svelte'
  import Calendar from './Calendar.svelte'
  import Clock from './Clock.svelte'
  import Count from './Count.svelte'
  import PaceLine from './PaceLine.svelte'
  import StatsCardDialog from './StatsCardDialog.svelte'
  import type { CardKind } from './statsCard'
  import { fold } from '../ui/motion'
  import { booksOf, daysOf, lengthsOf, LENGTHS, levels, local, overMidnight, paceOver, plusDays, recordsOf, sessionsOn, startDay, streaks, totalsOf, today, weekHours, type Step } from './compute'
  import { toCsv, toJson } from './exportStats'
  import { amount, briefDay, compact, duration, fullDay, hourName, number, percent, timeOfDay } from './format'
  import type { Session } from './session'
  import { CARDS, CHANGED, clearSessions, deleteSessions, hideBook, listSessions, showCard, shownSessions, type Card } from './stats.svelte'

  // Reading statistics. Its class names all begin with `rh-stats` and are not made unique by Svelte, so the reader's own
  // CSS (Settings → Advanced) can restyle any of it: docs/stats.md lists them, and stats.css is all of its look.
  let { books, onView, say }: { books: Book[]; onView: (b: Book) => void; say: (message: string, done?: boolean) => void } = $props()

  let all = $state.raw<Session[] | null>(null)
  let error = $state('')
  const load = () => listSessions().then((s) => (all = s), (e) => (error = String(e)))
  onMount(() => {
    void load()
    const off = listen(CHANGED, load)
    return () => void off.then((f) => f())
  })
  // A sync may have brought some.
  $effect(() => {
    if (sync.changes) untrack(load)
  })

  // ---- What is shown

  let range = $state(last.range)
  let measure = $state<Measure>(last.measure)
  let bookId = $state('')
  $effect(() => void Object.assign(last, { range, measure }))

  const thisDay = today()
  /** The library's name for a book, which may have been corrected since. */
  const titles = $derived(new Map(books.map((b) => [b.id, b])))
  const named = $derived(
    (all ?? []).map((s) => {
      const b = titles.get(s.bookId)
      return b ? { ...s, title: b.title, author: b.author } : s
    }),
  )
  const visible = $derived(shownSessions(named))
  const years = $derived([...new Set(visible.map((s) => startDay(s).slice(0, 4)))].sort().reverse())
  const ranges = $derived([
    { id: 'month', label: t('stats.last30') },
    { id: 'year', label: t('stats.last12') },
    ...years.map((y) => ({ id: y, label: y })),
    { id: 'all', label: t('stats.allTime') },
  ])
  const from = $derived(range === 'month' ? plusDays(thisDay, -29) : range === 'year' ? plusDays(thisDay, -364) : range === 'all' ? '' : `${range}-01-01`)
  const to = $derived(/^\d+$/.test(range) ? `${range}-12-31` : thisDay)
  const allBooks = $derived(booksOf(visible))
  const bookChoices = $derived([{ id: '', label: t('stats.allBooks') }, ...allBooks.map((b) => ({ id: b.id, label: b.title || '?' }))])
  // A book, or a year, that is no longer there.
  $effect(() => {
    if (all && bookId && !allBooks.some((b) => b.id === bookId)) bookId = ''
    if (all && !ranges.some((r) => r.id === range)) range = 'year'
  })
  const measures: { id: Measure; label: string }[] = [
    { id: 'seconds', label: t('stats.byTime') },
    { id: 'words', label: t('stats.byWords') },
    { id: 'pages', label: t('stats.byPages') },
  ]

  const ofBook = $derived(bookId ? visible.filter((s) => s.bookId === bookId) : visible)
  const sessions = $derived(ofBook.filter((s) => (!from || startDay(s) >= from) && startDay(s) <= to))
  /** Streaks and the calendar go beyond the range. */
  const days = $derived(daysOf(ofBook))
  const inRange = $derived(daysOf(sessions))
  const totals = $derived(totalsOf(sessions))
  const streak = $derived(streaks(days, thisDay))
  const records = $derived(recordsOf(sessions))
  const step = $derived<Step>(range === 'month' ? 'day' : range === 'all' && years.length > 2 ? 'month' : 'week')
  const points = $derived(paceOver(sessions, step))
  const lengths = $derived(lengthsOf(sessions))
  const list = $derived(booksOf(sessions))
  /** A calendar of a month would be five columns: it always has a year at least. */
  const calendar = $derived(/^\d+$/.test(range) ? { from: `${range}-01-01`, to } : { from: plusDays(thisDay, -364), to: thisDay })

  const shows = (card: Card) => !settings.statsCardsHidden.includes(card)
  const NAMES: Record<Card, Key> = {
    totals: 'stats.totals', calendar: 'stats.calendar', clock: 'stats.clock', pace: 'stats.pace', books: 'stats.books', lengths: 'stats.lengths',
    records: 'stats.records', log: 'stats.log',
  }

  /** The picture being made of the statistics. */
  let sharing = $state<CardKind | null>(null)
  const isKind = (id: Card): id is CardKind => id === 'calendar' || id === 'clock' || id === 'books'

  /** A card moves when it is first seen, not while it is still below the screen (stats.css). */
  function appear(el: HTMLElement) {
    const eye = new IntersectionObserver(([e]) => {
      if (!e!.isIntersecting) return
      el.dataset.seen = ''
      eye.disconnect()
    }, { threshold: 0.05 })
    eye.observe(el)
    return () => eye.disconnect()
  }

  let picked = $state<string | null>(null)
  const pickedSessions = $derived(picked ? sessionsOn(ofBook, picked) : [])
  const FEW = 8
  let moreBooks = $state(false)
  let logged = $state(FEW)
  const log = $derived([...sessions].reverse())

  const lengthName = (i: number) => (i === LENGTHS.length ? `${LENGTHS.at(-1)}+` : `${i ? LENGTHS[i - 1] : 0}–${LENGTHS[i]}`)
  /** Words in War and Peace, in English. */
  const WAR_AND_PEACE = 587_000
  const clockOf = (time: number, s: Session) => timeOfDay(local(time, s.offset))

  // ---- The numbers under the pointer

  let tip = $state<{ text: string; x: number; y: number; under: boolean } | null>(null)
  function point(e: Event) {
    const at = (e.target as Element).closest?.<HTMLElement>('[data-tip]')
    if (!at) return void (tip = null)
    const r = at.getBoundingClientRect()
    const across = e instanceof PointerEvent && r.width > 60 ? e.clientX : r.left + r.width / 2
    tip = { text: at.dataset.tip!, x: Math.min(innerWidth - 90, Math.max(90, across)), y: r.top < 90 ? r.bottom : r.top, under: r.top < 90 }
  }

  // ---- Deleting and saving

  let options = $state(false)
  let asking = $state<{ title: string; message: string; run: () => Promise<void> } | null>(null)
  const everywhere = () => (syncSetUp() ? ` ${t('stats.onEveryDevice')}` : '')
  function askDelete(title: string, which: Session[], what = t('stats.deleteMsg', { n: which.length })) {
    asking = { title, message: what + everywhere(), run: () => deleteSessions(which.map((s) => s.id)) }
  }
  const askClear = () => (asking = { title: t('stats.clear'), message: t('stats.clearMsg') + everywhere(), run: clearSessions })
  async function go() {
    const { run } = asking!
    asking = null
    try {
      await run()
      say(t('stats.deleted'), true)
      if (syncSetUp()) void syncNow() // take them away elsewhere now rather than at the next sync
    } catch (e) {
      say(String(e))
    }
  }
  async function save(kind: 'json' | 'csv') {
    try {
      const where = await saveText(`${t('stats.fileName', { date: thisDay })}.${kind}`, kind === 'json' ? toJson(visible) : toCsv(visible))
      if (where !== null) say(where ? t('ui.savedTo', { where }) : t('export.saved'), true)
    } catch (e) {
      say(String(e))
    }
  }
  const hiddenBooks = $derived(settings.statsHiddenBooks.map((id) => ({ id, title: titles.get(id)?.title ?? named.find((s) => s.bookId === id)?.title ?? '?' })))
</script>

{#snippet card(id: Card, body: import('svelte').Snippet, note = '')}
  <section class="rh-stats-card" data-card={id} {@attach appear}>
    <div class="rh-stats-card-head">
      <h2 class="rh-stats-heading">{t(NAMES[id])}</h2>
      {#if isKind(id) && inRange.size}
        <button class="rh-stats-icon" data-act="share" aria-label="{t('quote.shareAction')}: {t(NAMES[id])}" title={t('quote.shareAction')} onclick={() => (sharing = id)}><Icon name="image" size={17} /></button>
      {/if}
    </div>
    {#if note}<p class="rh-stats-note">{note}</p>{/if}
    {@render body()}
  </section>
{/snippet}

{#snippet tile(name: string, value: number | null, show: (n: number) => string, label: string, sub = '')}
  <div class="rh-stats-tile" data-stat={name}>
    <dd class="rh-stats-value">{#if value === null}–{:else}<Count {value} {show} />{/if}</dd>
    <dt class="rh-stats-label">{label}</dt>
    {#if sub}<dd class="rh-stats-sub">{sub}</dd>{/if}
  </div>
{/snippet}

{#snippet totalsBody()}
  <dl class="rh-stats-tiles">
    {@render tile('time', totals.seconds, duration, t('stats.time'), totals.listened >= 60 ? t('stats.listened', { time: duration(totals.listened) }) : '')}
    {@render tile('streak', streak.now, number, t('stats.streak', { n: streak.now }), t('stats.longest', { n: streak.longest }))}
    {@render tile('words', totals.words, compact, t('stats.words'))}
    {@render tile('pages', totals.pages, compact, t('stats.pages'))}
    {@render tile('pace', totals.wpm || null, number, t('stats.wpm'))}
    {@render tile('days', totals.days, number, t('stats.days', { n: totals.days }), totals.days ? t('stats.aDay', { time: duration(totals.seconds / totals.days) }) : '')}
    {@render tile('books', totals.books, number, t('stats.nBooks', { n: totals.books }))}
  </dl>
{/snippet}

{#snippet scale()}
  <div class="rh-stats-scale" aria-hidden="true">
    <span class="rh-stats-label">{t('stats.less')}</span>
    {#each Array(5) as _, i}<span class="rh-stats-cell" data-level={i}></span>{/each}
    <span class="rh-stats-label">{t('stats.more')}</span>
  </div>
{/snippet}

<!-- `day`: the rows are of that day, so only what began before it needs a date. -->
{#snippet sessionRows(rows: Session[], day = '')}
  <table class="rh-stats-table">
    <thead>
      <tr>
        <th>{t('stats.when')}</th><th>{t('home.book')}</th><th class="rh-stats-num">{t('stats.byTime')}</th>
        <th class="rh-stats-num" data-col="words">{t('stats.byWords')}</th><th class="rh-stats-num" data-col="place">{t('stats.place')}</th><th></th>
      </tr>
    </thead>
    <tbody>
      {#each rows as s (s.id)}
        <tr data-mode={s.mode}>
          <td class="rh-stats-when">{#if startDay(s) !== day}<span>{briefDay(startDay(s))}</span> {/if}<span class="rh-stats-label">{clockOf(s.startedAt, s)}</span></td>
          <td class="rh-stats-title">{s.title}{#if s.mode === 'listen'}<span class="rh-stats-listened" title={t('stats.aloud')}><Icon name="listen" size={14} /></span>{/if}</td>
          <td class="rh-stats-num">{duration(s.seconds)}</td>
          <td class="rh-stats-num" data-col="words">{s.words ? number(s.words) : '–'}</td>
          <td class="rh-stats-num" data-col="place">{percent(s.from)}–{percent(s.to)}</td>
          <td class="rh-stats-num">
            <button class="rh-stats-icon" data-act="delete" aria-label={t('stats.deleteOne')} title={t('stats.deleteOne')} onclick={() => askDelete(t('stats.deleteOne'), [s])}><Icon name="trash" size={16} /></button>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
{/snippet}

{#snippet calendarBody()}
  <Calendar {days} from={calendar.from} to={calendar.to} {measure} bind:picked />
  {@render scale()}
  {#if picked}
    {@const d = days.get(picked)}
    <div class="rh-stats-day" transition:fold>
      <div class="rh-stats-day-head">
        <h3 class="rh-stats-heading">{fullDay(picked)}</h3>
        {#if d}<span class="rh-stats-label">{duration(d.seconds)} · {amount(d, 'words')} · {amount(d, 'pages')}</span>{/if}
        {#if pickedSessions.length}
          <button class="rh-stats-button" data-act="delete" onclick={() => askDelete(t('stats.deleteDay'), pickedSessions, t('stats.deleteMsg', { n: pickedSessions.length }) + (pickedSessions.some(overMidnight) ? ` ${t('stats.overMidnight')}` : ''))}><Icon name="trash" size={15} /> {t('stats.deleteDay')}</button>
        {/if}
      </div>
      {#if pickedSessions.length}{@render sessionRows(pickedSessions, picked)}{:else}<p class="rh-stats-note">{t('stats.nothingThatDay')}</p>{/if}
    </div>
  {/if}
{/snippet}

{#snippet clockBody()}
  <Clock grid={weekHours(sessions)} {measure} />
  {@render scale()}
{/snippet}

{#snippet paceBody()}
  {#if points.length}<PaceLine {points} {step} usual={totals.wpm} />{:else}<p class="rh-stats-note">{t('stats.noPace')}</p>{/if}
{/snippet}

{#snippet booksBody()}
  <ul class="rh-stats-books">
    {#each moreBooks ? list : list.slice(0, FEW) as b (b.id)}
      {@const level = levels(b.strands)}
      {@const most = Math.max(1, ...b.strands)}
      {@const there = titles.get(b.id)}
      <li class="rh-stats-book" data-book={b.id}>
        <div class="rh-stats-book-head">
          <button class="rh-stats-book-title" title={t('stats.onlyThis')} onclick={() => (bookId = bookId === b.id ? '' : b.id)}>{b.title || '?'}</button>
          <span class="rh-stats-label">{b.author}</span>
          <span class="rh-stats-book-acts">
            {#if there}<button class="rh-stats-icon" aria-label={t('stats.openBook')} title={t('stats.openBook')} onclick={() => onView(there)}><Icon name="book" size={16} /></button>{/if}
            <button class="rh-stats-icon" data-act="hide" aria-label={t('stats.hideBook')} title={t('stats.hideBook')} onclick={() => (hideBook(b.id, true), say(t('stats.bookHidden')))}><Icon name="eyeOff" size={16} /></button>
            <button
              class="rh-stats-icon"
              data-act="delete"
              aria-label={t('stats.deleteBook')}
              title={t('stats.deleteBook')}
              onclick={() => askDelete(t('stats.deleteBook'), named.filter((s) => s.bookId === b.id), t('stats.deleteBookMsg', { title: b.title }))}><Icon name="trash" size={16} /></button>
          </span>
        </div>
        <div class="rh-stats-strands" role="img" aria-label="{b.title}: {percent(b.to)}">
          {#each b.strands as seconds, i}
            <i
              class="rh-stats-cell"
              data-level={level(seconds)}
              data-tip="{duration(seconds)}&#10;{percent(i / b.strands.length)}–{percent((i + 1) / b.strands.length)}"
              style:--rh-stats-heat={(seconds / most).toFixed(3)}
            ></i>
          {/each}
        </div>
        <div class="rh-stats-book-sums rh-stats-label">
          <span>{duration(b.seconds)}</span><span>{t('stats.nSessions', { n: b.sessions })}</span>
          {#if b.words}<span>{amount(b, 'words')}</span>{/if}
          {#if b.wpm}<span>{t('foot.wordsMinute', { n: number(b.wpm) })}</span>{/if}
          <span>{t('page.pctRead', { pct: Math.round(b.to * 100) })}</span>
        </div>
      </li>
    {/each}
  </ul>
  {#if list.length > FEW}<button class="rh-stats-button" onclick={() => (moreBooks = !moreBooks)}>{moreBooks ? t('page.showLess') : t('stats.showAll', { n: list.length })}</button>{/if}
{/snippet}

{#snippet lengthsBody()}
  {@const most = Math.max(1, ...lengths)}
  <div class="rh-stats-bars" role="img" aria-label="{t('stats.lengths')}: {lengths.map((n, i) => `${lengthName(i)}: ${n}`).join(', ')}">
    {#each lengths as n, i (i)}
      <div class="rh-stats-bar-slot" style:--rh-stats-i={i} data-tip="{t('stats.nSessions', { n })}&#10;{t('stats.minutes', { n: lengthName(i) })}">
        <div class="rh-stats-bar-room">
          <span class="rh-stats-label">{n || ''}</span>
          <div class="rh-stats-bar" data-empty={n ? undefined : ''} style:--rh-stats-share={(n / most).toFixed(3)}></div>
        </div>
        <span class="rh-stats-label">{lengthName(i)}</span>
      </div>
    {/each}
  </div>
{/snippet}

{#snippet record(name: string, label: string, value: string, sub = '')}
  <div class="rh-stats-record" data-record={name}>
    <dt class="rh-stats-label">{label}</dt>
    <dd><b>{value}</b>{#if sub}<span class="rh-stats-label">{sub}</span>{/if}</dd>
  </div>
{/snippet}

{#snippet recordsBody()}
  {@const r = records}
  <dl class="rh-stats-records">
    {#if r.longest}{@render record('longest', t('stats.longestSession'), duration(r.longest.seconds), `${r.longest.title}, ${briefDay(startDay(r.longest))}`)}{/if}
    {#if r.best}{@render record('best', t('stats.bestDay'), duration(r.best.seconds), briefDay(r.best.day))}{/if}
    {@render record('streak', t('stats.longestStreak'), t('stats.nDays', { n: streak.longest }), streak.until ? t('stats.until', { day: briefDay(streak.until) }) : '')}
    {@render record('median', t('stats.median'), duration(r.median))}
    {#if r.hour !== null}{@render record('hour', t('stats.hour'), hourName(r.hour))}{/if}
    {#if r.latest}{@render record('latest', t('stats.latest'), clockOf(r.latest.endedAt, r.latest), briefDay(startDay(r.latest)))}{/if}
    {#if r.earliest}{@render record('earliest', t('stats.earliest'), clockOf(r.earliest.startedAt, r.earliest), briefDay(startDay(r.earliest)))}{/if}
    {#if totals.words}{@render record('tolstoy', t('stats.warAndPeace'), `× ${(totals.words / WAR_AND_PEACE).toFixed(2)}`)}{/if}
  </dl>
{/snippet}

{#snippet logBody()}
  {@render sessionRows(log.slice(0, logged))}
  {#if log.length > logged}<button class="rh-stats-button" onclick={() => (logged += 25)}>{t('stats.showMore')}</button>{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions (only the numbers under the pointer; they are in the labels too) -->
<div class="rh-stats" data-measure={measure} data-range={range} onpointerover={point} onpointermove={point} onpointerleave={() => (tip = null)} onfocusin={point} onfocusout={() => (tip = null)}>
  <div class="rh-stats-top">
    {#if visible.length}
      <PillSelect bind:value={range} options={ranges} label={t('stats.range')} />
      <PillSelect bind:value={bookId} options={bookChoices} label={t('home.book')} />
      <PillSelect bind:value={measure} options={measures} label={t('stats.measure')} />
    {/if}
    <span class="rh-stats-space"></span>
    {#if visible.length}
      {#if inRange.size}<button class="ghost nav" aria-label={t('quote.shareAction')} title={t('quote.shareAction')} onclick={() => (sharing = 'calendar')}><Icon name="image" /></button>{/if}
      <button class="ghost nav" aria-haspopup="menu" aria-label={t('page.export')} title={t('page.export')} onclick={(e) => toggleMenuAtButton('stats-export', e)}><Icon name="download" /></button>
    {/if}
    <button class="ghost nav" class:on={options} aria-expanded={options} aria-label={t('stats.options')} title={t('stats.options')} onclick={() => (options = !options)}><Icon name="sliders" /></button>
  </div>

  {#if options}
    <section class="rh-stats-card" data-card="options">
      <h2 class="rh-stats-heading">{t('stats.show')}</h2>
      <div class="rh-stats-choices">
        {#each CARDS as c (c)}
          <label class="rh-stats-choice"><input type="checkbox" role="switch" checked={shows(c)} onchange={(e) => showCard(c, e.currentTarget.checked)} /> {t(NAMES[c])}</label>
        {/each}
      </div>
      {#if hiddenBooks.length}
        <h2 class="rh-stats-heading">{t('stats.hiddenBooks')}</h2>
        <div class="rh-stats-hidden">
          {#each hiddenBooks as b (b.id)}<button class="rh-stats-button" title={t('stats.showBook')} onclick={() => hideBook(b.id, false)}><Icon name="eye" size={15} /> {b.title}</button>{/each}
        </div>
      {/if}
      <p class="rh-stats-note">{t('stats.moreInSettings')}</p>
      <button class="rh-stats-button" data-act="delete" disabled={!all?.length} onclick={askClear}><Icon name="trash" size={15} /> {t('stats.clear')}</button>
    </section>
  {/if}

  {#if error}
    <p class="rh-stats-empty">{error}</p>
  {:else if all && !visible.length}
    <div class="rh-stats-empty">
      <Icon name="stats" size={40} />
      <p>{t(settings.stats ? 'stats.empty' : 'stats.off')}</p>
    </div>
  {:else if all}
    <div class="rh-stats-cards">
      {#if shows('totals')}{@render card('totals', totalsBody)}{/if}
      {#if shows('calendar')}{@render card('calendar', calendarBody)}{/if}
      {#if inRange.size}
        {#if shows('clock')}{@render card('clock', clockBody)}{/if}
        {#if shows('pace')}{@render card('pace', paceBody, t('stats.paceNote'))}{/if}
        {#if shows('books')}{@render card('books', booksBody, t('stats.booksNote'))}{/if}
        {#if shows('lengths')}{@render card('lengths', lengthsBody, t('stats.lengthsNote'))}{/if}
        {#if shows('records')}{@render card('records', recordsBody)}{/if}
        {#if shows('log')}{@render card('log', logBody)}{/if}
      {:else}
        <p class="rh-stats-empty">{t('stats.nothingThen')}</p>
      {/if}
    </div>
  {/if}

  {#if tip}<div class="rh-stats-tip" data-under={tip.under ? '' : undefined} style:left="{tip.x}px" style:top="{tip.y}px">{tip.text}</div>{/if}
</div>

{#if bookMenu.id === 'stats-export'}
  <Menu>
    <button role="menuitem" onclick={menuAction(() => save('json'))}><Icon name="code" size={14} /> {t('stats.asJson')}</button>
    <button role="menuitem" onclick={menuAction(() => save('csv'))}><Icon name="grid" size={14} /> {t('stats.asCsv')}</button>
  </Menu>
{/if}

{#if sharing}
  <StatsCardDialog sessions={ofBook} {from} {to} {calendar} {measure} about={bookId ? (list[0]?.title ?? '') : ''} kind={sharing} onClose={() => (sharing = null)} />
{/if}

{#if asking}
  <ConfirmDialog title={asking.title} message={asking.message} onConfirm={go} onCancel={() => (asking = null)} />
{/if}
