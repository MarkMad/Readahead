<script lang="ts" module>
  type Tab = 'theme' | 'text' | 'pages' | 'highlights' | 'lookup' | 'library' | 'voices' | 'sync' | 'screen' | 'plugins' | 'advanced' | 'about'
  /** The tab used last, over a book and on the page, so each opens where you left it. */
  const lastTab: Record<'above' | 'sheet' | 'page', Tab> = { above: 'theme', sheet: 'theme', page: 'theme' }
</script>

<script lang="ts">
  import { tick, untrack, type Snippet } from 'svelte'
  import { fade } from 'svelte/transition'
  import { t, LANGS, chosenLang, deviceLang, setLang, type Lang } from '../i18n'
  import {
    settings,
    updateSettings,
    THEMES,
    HIGHLIGHT_PALETTES,
    FONTS,
    FONT_SIZE_MIN,
    FONT_SIZE_MAX,
    ALIGNS,
    PAGE_TURNS,
    type TurnStyleName,
    KEEP_AWAKE,
    PDF_ACROSS,
    PDF_COVERS,
    pdfAcrossOf,
    PDF_GAP,
    PDF_SIDES,
    LINE_HEIGHT,
    PARAGRAPH_SPACING,
    INDENT,
    MARGIN_MIN,
    MARGIN_MAX,
    BRIGHTNESS,
    currentPalette,
    customPalette,
    type CustomColors,
    type LayoutName,
    type ThemeName,
    DETAILS_TO_FILE,
  } from './settings.svelte'
  import { addFonts, fontOf, ownFonts, removeFont } from './ownFonts.svelte'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import CodeEditor from '../editor/CodeEditor.svelte'
  import { openLink } from '../platform/links'
  import StopSlider from './StopSlider.svelte'
  import PillSelect from '../ui/PillSelect.svelte'
  import { animDuration } from '../ui/motion'
  import { cutPadding } from './tabRow'
  import SyncSection from '../sync/SyncSection.svelte'
  import UpdateSection from '../updates/UpdateSection.svelte'
  import ReminderSection from './ReminderSection.svelte'
  import BackupSection from './BackupSection.svelte'
  import RulesSection from '../rules/RulesSection.svelte'
  import StatsSection from '../stats/StatsSection.svelte'
  import AppIconSection from '../appIcon/AppIconSection.svelte'
  import { appIconsHere } from '../appIcon/appIcon.svelte'
  import FooterSection from './FooterSection.svelte'
  import TapZonesSection from './TapZonesSection.svelte'
  import { AUTO_PACE } from '../reader/autoPace'
  import PdfPreview from './PdfPreview.svelte'
  import { coverAlone, cropMode, foundAlone, foundTrim, handCrop, hasOwn, pdfFor, setCropMode, setOwn, updatePdf, type CropMode } from './pdfSettings.svelte'
  import VoicesSection from './VoicesSection.svelte'
  import { voicesHere } from '../reader/voices.svelte'
  import { hasAndroidEngines } from '../reader/speech'
  import { bridge as reminders } from './reminder'
  import AboutDialog from '../updates/AboutDialog.svelte'
  import { FULLSCREEN_KEYS, fullscreen, phoneFullscreen, toggleFullscreen } from '../platform/fullscreen.svelte'
  import { isIos, isMobile, isWeb } from '../platform/platform'
  import { pluginsHere } from '../plugins/plugins'
  import PluginsSection from '../plugins/PluginsSection.svelte'
  import PluginsInBook from '../plugins/PluginsInBook.svelte'
  import { inBook, plugins } from '../plugins/plugins.svelte'
  import { settingsAt } from './settingsAt.svelte'
  import LayoutPicker from '../tabs/LayoutPicker.svelte'
  import { canOpenWindows } from '../platform/bookWindows'
  import { LANGUAGES, SEARCH_ENGINES, TRANSLATORS, ownLabel, phoneTranslator, textApps, usableAddress } from '../lookup/lookup'

  /** Fixed-layout books (comics) have no text to reflow, so only the theme applies. */
  // "above": a panel over the book, above the reader's controls. "sheet": what is in a phone's sheet over the book. "page": the library's settings, on a page of their own.
  // `pdf`: the id of the open book, if it is a PDF. `onCrop`: draw the areas its pages are cropped to. `onAuto`: let the
  // book move by itself. `onArrange`: go to the library and arrange its widgets.
  let {
    fixedLayout = false,
    pdf = null,
    placement = 'above',
    onCrop,
    onAuto,
    onArrange,
  }: { fixedLayout?: boolean; pdf?: string | null; placement?: 'above' | 'sheet' | 'page'; onCrop?: () => void; onAuto?: () => void; onArrange?: () => void } = $props()

  // The settings are in tabs, each a few groups of them (sections). Over a book: four, in a panel of one fixed
  // height, so the page behind it stays in view while a setting changes. On the library's settings page there is room
  // for more, each with a heading, and for what is about the library rather than one book (sync, the reminder).
  type Section =
    | 'pdf' | 'theme' | 'highlights' | 'css' | 'font' | 'spacing' | 'layout' | 'buttons' | 'margins'
    | 'library' | 'rules' | 'reminder' | 'lookup' | 'sync' | 'brightness' | 'awake' | 'fullscreen' | 'motion' | 'icon' | 'update' | 'about'
    | 'language' | 'voices' | 'footer' | 'plugins' | 'tabs' | 'taps' | 'auto' | 'stats' | 'backup' | 'files'
  interface TabInfo { id: Tab; label: string; icon: IconName; about?: string; sections: Section[] }
  /** Colours offered for the sentence being read aloud; the picker next to them takes any. */
  const ALOUD_COLORS = ['#ffc400', '#4fb866', '#4a95ee', '#ec5f95', '#ff8a3d', '#9a78e8']

  /** Books can be read from where their files are: a phone gives no lasting access to them, and a web page none. */
  const linksHere = !isMobile && !isWeb

  const PANEL_TABS: TabInfo[] = [
    { id: 'theme', label: t('set.tabTheme'), icon: 'palette', sections: ['theme', 'css'] },
    { id: 'text', label: t('set.tabText'), icon: 'font', sections: ['font', 'spacing'] },
    { id: 'pages', label: t('set.tabPages'), icon: 'layoutDouble', sections: ['pdf', 'layout', 'margins', 'footer', 'auto', 'taps', 'buttons'] },
    { id: 'highlights', label: t('set.tabSelection'), icon: 'marker', sections: ['highlights', 'lookup'] },
    { id: 'screen', label: t('set.tabScreen'), icon: 'screen', sections: ['tabs', 'brightness', 'awake', 'fullscreen', 'motion'] },
  ]
  const PAGE_TABS: TabInfo[] = [
    { id: 'theme', label: t('set.tabAppearance'), icon: 'palette', about: t('set.aboutAppearance'), sections: ['language', 'theme', 'highlights', 'icon'] },
    { id: 'text', label: t('set.tabText'), icon: 'font', about: t('set.aboutText'), sections: ['font', 'spacing'] },
    { id: 'pages', label: t('set.tabPages'), icon: 'layoutDouble', about: t('set.aboutPages'), sections: ['layout', 'margins', 'footer', 'auto', 'taps', 'buttons', 'pdf'] },
    { id: 'lookup', label: t('set.tabSelection'), icon: 'search', about: t('set.aboutSelection'), sections: ['lookup'] },
    { id: 'library', label: t('set.tabLibrary'), icon: 'book', about: t('set.aboutLibrary'), sections: ['library', ...(linksHere ? ['files' as const] : []), 'rules', 'stats', 'reminder', 'backup'] },
    ...(voicesHere || hasAndroidEngines
      ? [{ id: 'voices', label: t('set.tabVoices'), icon: 'listen', about: t('set.aboutVoices'), sections: ['voices'] } satisfies TabInfo]
      : []),
    { id: 'sync', label: t('set.tabSync'), icon: 'cloud', about: t('set.aboutSync'), sections: ['sync'] },
    { id: 'screen', label: t('set.tabScreen'), icon: 'screen', about: t('set.aboutScreen'), sections: ['brightness', 'awake', 'fullscreen', 'motion'] },
    ...(pluginsHere ? [{ id: 'plugins', label: t('plug.tab'), icon: 'puzzle', about: t('plug.about'), sections: ['plugins'] } satisfies TabInfo] : []),
    { id: 'advanced', label: t('set.tabAdvanced'), icon: 'code', about: t('set.aboutAdvanced'), sections: ['css'] },
    // A web page is always the latest version: nothing to update.
    { id: 'about', label: t('set.tabAbout'), icon: 'info', sections: isWeb ? ['about'] : ['update', 'about'] },
  ]
  const page = $derived(placement === 'page')
  /** Fixed-layout books (PDFs, comics) have no text to reflow: no Text tab. */
  const tabs = $derived(
    page
      ? PAGE_TABS
      : [
          ...PANEL_TABS.filter((t) => !fixedLayout || t.id !== 'text'),
          ...(inBook().length ? [{ id: 'plugins', label: t('plug.tab'), icon: 'puzzle', sections: ['plugins'] } satisfies TabInfo] : []),
        ],
  )
  // svelte-ignore state_referenced_locally (a panel never changes its placement)
  let tab = $state<Tab>(lastTab[placement])
  let aboutOpen = $state(false)

  let fontPicker = $state<HTMLInputElement>()!
  let badFonts = $state<string[]>([])
  const ownFont = $derived(ownFonts().find((f) => f.id === settings.font))
  async function fontsPicked() {
    const picked = [...(fontPicker.files ?? [])]
    fontPicker.value = ''
    if (picked.length) badFonts = await addFonts(picked)
  }
  const current = $derived(tabs.find((t) => t.id === tab) ?? tabs[0]!)
  const active = $derived(current.id)
  $effect(() => {
    if (placement === 'page' && settingsAt.tab) ((tab = settingsAt.tab), (settingsAt.tab = null))
    lastTab[placement] = tab
  })
  /** Whether a group of settings is on show: only the chosen tab's. */
  const show = (s: Section) => current.sections.includes(s)

  let heading = $state<HTMLElement | null>(null)

  // On a phone's page the tabs are in a row that scrolls sideways, and must look it: most of them are out of sight.
  const [TAB_PADDING, ARROW] = [16, 44]
  let tabRow = $state<HTMLElement | null>(null)
  /** On a phone, whether the row of tabs goes on at either end: there it fades out, with an arrow to go along it. */
  let more = $state({ left: false, right: false })
  /** The room at the sides of a tab's name, in pixels (tabRow.ts). */
  let tabPadding = $state(TAB_PADDING)
  function measureTabs() {
    if (!tabRow) return
    const { scrollLeft, scrollWidth, clientWidth } = tabRow
    more = { left: scrollLeft > 2, right: scrollLeft < scrollWidth - clientWidth - 2 }
  }
  $effect(() => {
    if (!tabRow || !page) return
    const row = tabRow
    const fitTabs = () => {
      if (isMobile) {
        const widths = [...row.children].map((b) => (b as HTMLElement).offsetWidth - 2 * (untrack(() => tabPadding) - TAB_PADDING))
        tabPadding = cutPadding(widths, TAB_PADDING, { start: 16, gap: 6, edge: row.clientWidth - ARROW })
      }
      void tick().then(measureTabs)
    }
    const watch = new ResizeObserver(fitTabs)
    watch.observe(row)
    return () => watch.disconnect()
  })
  const moreTabs = () => tabRow?.scrollBy({ left: tabRow.clientWidth * 0.65, behavior: settings.animations ? 'smooth' : 'auto' })
  /** On the page, a tab chosen far down starts at its top. */
  function choose(t: Tab) {
    tab = t
    // A tab half out of the row comes fully into it.
    if (page) tabRow?.querySelector(`[data-tab="${t}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
    if (page) requestAnimationFrame(() => heading?.scrollIntoView({ block: 'nearest' }))
  }

  /** The app's language: the device's, or one picked here, which starts the app again in it. */
  const languages: { id: Lang | 'device'; label: string }[] = [
    { id: 'device', label: t('set.languageDevice', { name: LANGS.find((l) => l.id === deviceLang())!.name }) },
    ...LANGS.map((l) => ({ id: l.id, label: l.name })),
  ]
  let language = $state<Lang | 'device'>(chosenLang() ?? 'device')
  $effect(() => {
    if (language !== (chosenLang() ?? 'device')) setLang(language === 'device' ? null : language)
  })

  type Own = 'searchOwn' | 'translateOwn'
  const ownChoices = (own: Own) => settings[own].map((e) => ({ id: e.id, label: ownLabel(e) }))
  const searchChoices = $derived([...SEARCH_ENGINES, ...ownChoices('searchOwn')])
  const translatorChoices = $derived([...(phoneTranslator ? [{ id: 'phone', label: t('set.phoneApp') }] : []), ...TRANSLATORS, ...ownChoices('translateOwn')])
  /** The ones in force: a computer has no phone app to use, and one of the reader's own may be gone. */
  const inForce = (id: string, of: { id: string }[]) => (of.some((e) => e.id === id) ? id : 'google')
  const searchEngine = $derived(inForce(settings.searchEngine, searchChoices))
  const translator = $derived(inForce(settings.translator, translatorChoices))
  const pickEngine = (own: Own, id: string) => updateSettings(own === 'searchOwn' ? { searchEngine: id } : { translator: id })
  /** A new one to fill in, or the one still empty. */
  async function addEngine(own: Own, e: MouseEvent) {
    const section = (e.currentTarget as HTMLElement).closest('section')
    const empty = settings[own].find((e) => !e.name && !e.url)
    const id = empty?.id ?? `own-${Date.now().toString(36)}`
    if (!empty) updateSettings({ [own]: [...settings[own], { id, name: '', url: '' }] })
    pickEngine(own, id)
    await tick()
    section?.querySelector<HTMLElement>('.own-name')?.focus()
  }
  const changeEngine = (own: Own, id: string, change: { name?: string; url?: string }) =>
    updateSettings({ [own]: settings[own].map((e) => (e.id === id ? { ...e, ...change } : e)) })
  function removeEngine(own: Own, id: string) {
    updateSettings({ [own]: settings[own].filter((e) => e.id !== id) })
    pickEngine(own, 'google')
  }
  const apps = textApps()

  const keepAt = $derived(Math.max(0, KEEP_AWAKE.findIndex((k) => k.id === settings.keepAwake)))
  /** The margin step in words: only the ends have names. */
  const marginText = (n: number) => (n === MARGIN_MIN ? t('set.marginNone') : n === MARGIN_MAX ? t('set.marginLarge') : String(n))
  const themeName = (id: string) => THEMES.find((th) => th.id === id)?.label ?? id

  /** How a theme's swatch looks: its own colors; "System" is half light, half dark; an unmade custom theme a rainbow. */
  function swatch(id: ThemeName): string {
    const t = THEMES.find((x) => x.id === id)!
    if (id === 'system') return 'background: linear-gradient(135deg, #fbfaf7 50%, #121212 50%); color: #888'
    if (id === 'custom' && !settings.customTheme) return 'background: conic-gradient(#e5484d, #f5a524, #46a758, #3e8fd5, #8e4ec6, #e5484d); color: #fff'
    const p = id === 'custom' ? customPalette(settings.customTheme) : t.palette!
    return `background: ${p.bg}; color: ${p.fg}`
  }

  function pickTheme(id: ThemeName) {
    // The first time, a custom theme starts from the colors on screen, so it is a tweak and not a blank page.
    if (id === 'custom' && !settings.customTheme) {
      const p = currentPalette()
      updateSettings({ theme: id, customTheme: { bg: p.bg, fg: p.fg, accent: p.accent } })
    } else updateSettings({ theme: id })
  }

  const COLORS: { key: keyof CustomColors; label: string }[] = [
    { key: 'bg', label: t('set.colorPage') },
    { key: 'fg', label: t('set.colorText') },
    { key: 'accent', label: t('set.colorAccent') },
  ]

  /** Ready-made CSS to copy, on the website: it goes on to the page in the reader's language. */
  const THEMES_PAGE = 'https://readaheadnow.com/themes.html'

  // CSS is applied while typing, but not on every key: re-laying out the book each time would stutter.
  const cssTimers: Partial<Record<'bookCss' | 'appCss', ReturnType<typeof setTimeout>>> = {}
  function typeCss(key: 'bookCss' | 'appCss', value: string) {
    clearTimeout(cssTimers[key])
    cssTimers[key] = setTimeout(() => updateSettings({ [key]: value }), 500)
  }

  /** For all PDFs, or for the open one if it has its own. */
  const pdfNow = $derived(pdfFor(pdf))
  const pdfScroll = $derived(pdfNow.pdfLayout === 'scroll')
  const pdfAcross = $derived(pdfAcrossOf(pdfNow))
  /** The view and the number of pages together, and what of it today's renderer knows. */
  function setPdfView(scroll: boolean, across: number) {
    updatePdf(pdf, { pdfLayout: scroll ? 'scroll' : across === 1 ? 'single' : 'pages', pdfAcross: across })
  }
  /** The columns a book had when it was last turned page by page. */
  let paged: LayoutName = settings.layout === 'scroll' ? (isMobile ? 'single' : 'double') : settings.layout
  function readBook(scroll: boolean) {
    if (settings.layout !== 'scroll') paged = settings.layout
    updateSettings({ layout: scroll ? 'scroll' : paged })
  }

  /** How a page turns: not at all, or one of the animations. */
  const animation = $derived(settings.pageTurn === 'off' ? 'off' : settings.turnStyle)
  const ANIMATIONS = [
    { id: 'off' as const, label: t('turn.off') },
    { id: 'slide' as const, label: t('anim.slide') },
    { id: 'fade' as const, label: t('anim.fade') },
    { id: 'curl' as const, label: t('anim.curl') },
  ]
  const SPEEDS = PAGE_TURNS.filter((p) => p.id !== 'off')
  function pickAnimation(id: 'off' | TurnStyleName) {
    if (id === 'off') updateSettings({ pageTurn: 'off' })
    else updateSettings({ turnStyle: id, pageTurn: settings.pageTurn === 'off' ? 'normal' : settings.pageTurn })
  }

  /** By hand, areas belong to one PDF: on the library's settings page there is none to draw them on. */
  const CROPS = $derived<{ id: CropMode; label: string }[]>([
    { id: 'off', label: t('crop.off') },
    { id: 'auto', label: t('crop.auto') },
    ...(onCrop ? [{ id: 'hand' as const, label: t('crop.hand') }] : []),
  ])
  const crop = $derived(cropMode(pdf))
  const drawn = $derived(handCrop(pdf))
  function pickCrop(mode: CropMode) {
    if (mode !== 'hand' || drawn) setCropMode(pdf, mode)
    if (mode === 'hand') onCrop?.()
  }

  /** The finer PDF settings, folded away until asked for. */
  let pdfMore = $state(false)
  const spacing = (n: number) => (n === 0 ? t('set.marginNone') : `${n} px`)

  /** A choice clicked gives a small bounce; marking it here, not by its being chosen, keeps the others still. */
  function markPicked(e: MouseEvent) {
    const b = (e.target as Element).closest<HTMLElement>('.palette, .align, .layout, .theme')
    if (!b) return
    b.classList.remove('picked')
    void b.offsetWidth // start the bounce again on a second click
    b.classList.add('picked')
    b.addEventListener('animationend', () => b.classList.remove('picked'), { once: true })
  }
  const DETAILS_CHOICES = DETAILS_TO_FILE.map((id) => ({ id, label: t(`set.detailsToFile.${id}`) }))
</script>

<!-- With tabs, the library opens books in them, not in windows of their own. -->
{#snippet inTabs()}
  {@render toggle(t('set.tabs'), settings.tabs, (tabs) => updateSettings(tabs ? { tabs, bookWindows: false } : { tabs }))}
  <p class="note">{t('set.tabsNote')}</p>
  {#if settings.tabs}
    <p class="choice-label">{t('tab.layouts')}</p>
    <LayoutPicker live={!page} />
  {/if}
{/snippet}
{#snippet toggle(label: string, checked: boolean, onChange: (checked: boolean) => void)}
  <label class="switch">
    <span>{label}</span>
    <input type="checkbox" role="switch" {checked} onchange={(e) => onChange(e.currentTarget.checked)} />
  </label>
{/snippet}

{#snippet choices<T extends string>(
  items: readonly { id: T; label: string }[],
  value: T,
  onPick: (id: T) => void,
  cls = '',
  ariaLabel?: string,
  more?: Snippet,
)}
  <div class="aligns {cls}" role={ariaLabel ? 'group' : undefined} aria-label={ariaLabel}>
    {#each items as item (item.id)}
      <button class="align" class:active={value === item.id} aria-pressed={value === item.id} onclick={() => onPick(item.id)}>
        {item.label}
      </button>
    {/each}
    {@render more?.()}
  </div>
{/snippet}

{#snippet addSearch()}{@render addOwn('searchOwn')}{/snippet}
{#snippet addTranslator()}{@render addOwn('translateOwn')}{/snippet}
{#snippet addOwn(own: Own)}
  <button class="align add" title={t('set.addOwn')} onclick={(e) => addEngine(own, e)}><Icon name="plus" size={14} />{t('set.add')}</button>
{/snippet}

<!-- The name and address of the one picked, if the reader added it. -->
{#snippet ownEngine(own: Own, id: string, label: string, example: string, note: string)}
  {#each settings[own].filter((e) => e.id === id) as e (e.id)}
    <div class="own-engine">
      <input class="address own-name" aria-label={t('set.ownName')} placeholder={t('set.ownName')} maxlength="40" value={e.name} onchange={(x) => changeEngine(own, id, { name: x.currentTarget.value.trim() })} />
      <button class="ghost" title={t('ui.delete')} aria-label="{t('ui.delete')}: {ownLabel(e)}" onclick={() => removeEngine(own, id)}><Icon name="trash" size={17} /></button>
      <input class="address" type="url" aria-label={label} placeholder={example} value={e.url} onchange={(x) => changeEngine(own, id, { url: x.currentTarget.value.trim() })} />
    </div>
    {#if !usableAddress(e.url)}<p class="note">{note}</p>{/if}
  {/each}
{/snippet}

<!-- A slider whose null value means "Book" (leave the book's own spacing alone). -->
{#snippet slider(
  label: string,
  value: number | null,
  r: { min: number; max: number; step: number; start: number },
  fmt: (n: number) => string,
  set: (v: number | null) => void,
)}
  <div class="row">
    <div class="row-head">
      <span>{label}</span>
      <span class="val">{value === null ? t('set.book') : fmt(value)}</span>
      <button class="reset" disabled={value === null} onclick={() => set(null)} aria-label={t('set.resetLabel', { label })}>{t('set.reset')}</button>
    </div>
    <input
      type="range"
      min={r.min}
      max={r.max}
      step={r.step}
      value={value ?? r.start}
      aria-label={label}
      oninput={(e) => set(+e.currentTarget.value)}
    />
  </div>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events (only marks the button clicked, for its bounce) -->
<div class="panel" class:page class:in-sheet={placement === 'sheet'} role={placement === 'above' ? 'dialog' : 'region'} aria-label={t('set.title')} onclick={markPicked}>
  <div class="tabbar">
    <div class="tabs" class:left={page && isMobile && more.left} class:right={page && isMobile && more.right} style:--tab-padding="{tabPadding}px" role="tablist" aria-orientation="horizontal" data-grip bind:this={tabRow} onscroll={measureTabs}>
      {#each tabs as tb (tb.id)}
        <button role="tab" data-tab={tb.id} aria-selected={active === tb.id} class:active={active === tb.id} onclick={() => choose(tb.id)}>
          <span class="ic"><Icon name={tb.icon} size={18} /></span><span>{tb.label}</span>
        </button>
      {/each}
    </div>
    <!-- For a finger only: with a keyboard or a screen reader, the tabs themselves are gone through. -->
    {#if page && isMobile && more.right}
      <button class="more-tabs" tabindex="-1" aria-hidden="true" transition:fade={{ duration: animDuration(160) }} onclick={moreTabs}><Icon name="chevron" size={20} /></button>
    {/if}
  </div>
  <div class="body">
  {#snippet pdfRange(label: string, value: number, r: { min: number; max: number; step: number }, fmt: (n: number) => string, set: (n: number) => void)}
    <div class="row">
      <div class="row-head"><span>{label}</span><span class="val">{fmt(value)}</span></div>
      <input type="range" min={r.min} max={r.max} step={r.step} {value} aria-label={label} oninput={(e) => set(+e.currentTarget.value)} />
    </div>
  {/snippet}
  {#snippet reading(scroll: boolean, pick: (scroll: boolean) => void)}
    <div class="layouts" role="group" aria-label={t('set.reading')}>
      {#each [false, true] as id (id)}
        <button class="layout" class:active={scroll === id} aria-pressed={scroll === id} onclick={() => pick(id)}>
          <Icon name={id ? 'layoutScroll' : 'layoutDouble'} size={22} />
          <span>{t(id ? 'view.scroll' : 'view.turn')}</span>
        </button>
      {/each}
    </div>
  {/snippet}
  {#snippet counts(label: string, items: readonly number[], value: number, pick: (n: number) => void)}
    <p class="choice-label">{label}</p>
    <div class="aligns across" role="group" aria-label={label}>
      {#each items as n (n)}
        <button class="align" class:active={value === n} aria-pressed={value === n} onclick={() => pick(n)}>{n}</button>
      {/each}
    </div>
  {/snippet}
  {#snippet turning()}
    <p class="choice-label">{t('set.turnAnimation')}</p>
    {#if !settings.animations}<p class="note">{t('set.animationsOff')}</p>{/if}
    {@render choices(ANIMATIONS, animation, pickAnimation, '', t('set.turnAnimation'))}
    {#if animation !== 'off'}
      <p class="choice-label">{t('set.turnSpeed')}</p>
      {@render choices(SPEEDS, settings.pageTurn, (pageTurn) => updateSettings({ pageTurn }), '', t('set.turnSpeed'))}
    {/if}
  {/snippet}
  {#snippet pdfPages()}
    <section>
      <h3>PDF, DjVu</h3>
      {#if pdf}
        <div class="own">
          {@render toggle(t('set.pdfOwn'), hasOwn(pdf), (on) => setOwn(pdf, on))}
          {#if hasOwn(pdf)}<p class="note">{t('set.pdfOwnOn')}</p>{/if}
        </div>
      {/if}
      {@render reading(pdfScroll, (scroll) => setPdfView(scroll, pdfAcross))}
      <p class="choice-label">{t(pdfScroll ? 'set.pdfInRow' : 'set.pdfOnScreen')}</p>
      <div class="aligns across tabbed" role="group" aria-label={t(pdfScroll ? 'set.pdfInRow' : 'set.pdfOnScreen')}>
        {#each PDF_ACROSS.filter((n) => n <= 2) as n (n)}
          <button class="align" class:active={pdfAcross === n} aria-pressed={pdfAcross === n} onclick={() => setPdfView(pdfScroll, n)}>{n}</button>
        {/each}
        <!-- The third button holds the bigger counts and the finer settings, in a drawer joined to it. -->
        <button class="align morebtn" class:active={pdfAcross > 2} class:open={pdfMore} aria-expanded={pdfMore} onclick={() => (pdfMore = !pdfMore)}>
          {pdfAcross > 2 && !pdfMore ? pdfAcross : t('set.more')}
          <i><Icon name="chevron" size={14} /></i>
        </button>
      </div>
      {#if pdfMore}
      <div class="drawer">
        <div class="aligns across" role="group" aria-label={t('set.more')}>
          {#each PDF_ACROSS.filter((n) => n > 2) as n (n)}
            <button class="align" class:active={pdfAcross === n} aria-pressed={pdfAcross === n} onclick={() => setPdfView(pdfScroll, n)}>{n}</button>
          {/each}
        </div>
        {#if pdfAcross > 1}
          <p class="choice-label">{t('set.pdfCover')}</p>
          {@render choices(PDF_COVERS, pdfNow.pdfCover, (pdfCover) => updatePdf(pdf, { pdfCover }), '', t('set.pdfCover'))}
          {#if pdfNow.pdfCover === 'auto'}
            {@const found = foundAlone(pdf)}
            <p class="note">{t(found === undefined ? 'set.pdfCoverNote' : found ? 'set.pdfCoverFound.alone' : 'set.pdfCoverFound.paired')}</p>
          {/if}
        {/if}
        <p class="choice-label spacing-label">{t('set.pdfSpacing')}</p>
        {#if pdfAcross > 1}
          {@render pdfRange(t('set.pdfGap'), pdfNow.pdfGap, PDF_GAP, spacing, (pdfGap) => updatePdf(pdf, { pdfGap }))}
        {/if}
        {#if pdfScroll || pdfAcross > 2}
          {@render pdfRange(t('set.pdfRowGap'), pdfNow.pdfRowGap, PDF_GAP, spacing, (pdfRowGap) => updatePdf(pdf, { pdfRowGap }))}
        {/if}
        {@render pdfRange(t('set.pdfSides'), pdfNow.pdfSides, PDF_SIDES, (n) => (n === 0 ? t('set.marginNone') : `${n}%`), (pdfSides) => updatePdf(pdf, { pdfSides }))}
        <PdfPreview
          scroll={pdfScroll}
          across={pdfAcross}
          cover={coverAlone(pdf)}
          gap={pdfNow.pdfGap}
          rowGap={pdfNow.pdfRowGap}
          sides={pdfNow.pdfSides}
          tall={isMobile}
        />
      </div>
      {/if}
      <p class="choice-label">{t('crop.margins')}</p>
      {@render choices(CROPS, crop, pickCrop, '', t('crop.margins'))}
      {#if crop === 'auto'}
        <p class="note">{t(pdf && foundTrim(pdf) === undefined ? 'crop.looking' : 'crop.autoNote')}</p>
      {:else if crop === 'hand'}
        <p class="note crop-note">
          <span>{t(drawn?.areas.length === 2 ? 'crop.twoNote' : 'crop.oneNote')}</span>
          <button onclick={onCrop}>{t('crop.change')}</button>
        </p>
      {/if}
      {#if !pdfScroll}{@render turning()}{/if}
      {@render toggle(t('set.pdfInvert'), pdfNow.pdfInvert, (pdfInvert) => updatePdf(pdf, { pdfInvert }))}
    </section>
  {/snippet}
  {#snippet cssFields()}
      <p class="note">{#each t('set.cssNote').split('{important}') as part, i}{#if i}<code>!important</code>{/if}{part}{/each}</p>
      <button class="themes-link" title={THEMES_PAGE} onclick={() => openLink(THEMES_PAGE)}>{t('set.cssThemes')}</button>
      {@render cssBox('bookCss', t('set.cssBook'), 'p { letter-spacing: 0.02em !important; }')}
      {@render cssBox('appCss', t('set.cssApp'), '.panel { border-radius: 4px; }')}
  {/snippet}
  {#snippet cssBox(key: 'bookCss' | 'appCss', label: string, placeholder: string)}
    <div class="css-field">
      <span>{label}</span>
      <div class="code-box"><CodeEditor text={settings[key]} lang="css" onChange={(css) => typeCss(key, css)} field={{ label, placeholder }} /></div>
    </div>
  {/snippet}
  {#snippet customCss()}
    <details class="css">
      <summary>{t('set.customCss')}</summary>
      {@render cssFields()}
    </details>
  {/snippet}

  {#key active}
  {#if page}
    <header class="heading" bind:this={heading}>
      <h2>{current.label}</h2>
      {#if current.about}<p>{current.about}</p>{/if}
    </header>
  {/if}

  {#if !page && pdf && show('pdf')}{@render pdfPages()}{/if}
  {#if show('language')}
  <section>
    <h3>{t('set.language')}</h3>
    <div class="pick">
      <span>{t('set.languageApp')}</span>
      <PillSelect bind:value={language} options={languages} label={t('set.languageApp')} />
    </div>
    <p class="note">{t('set.languageNote')}</p>
  </section>
  {/if}
  {#if show('theme')}
  <section>
    <h3>{t('set.theme')}</h3>
    <div class="themes">
      {#each THEMES as th}
        <button
          class="theme"
          class:active={settings.theme === th.id}
          class:paired={settings.theme !== th.id && (settings.lightTheme === th.id || settings.darkTheme === th.id)}
          onclick={() => pickTheme(th.id)}
          aria-pressed={settings.theme === th.id}
        >
          <span class="swatch" style={swatch(th.id)}>Aa</span>
          <span class="name">{th.label}</span>
        </button>
      {/each}
    </div>
    <p class="note">
      {t('set.themeCorner', { light: themeName(settings.lightTheme), dark: themeName(settings.darkTheme) })}
    </p>

    {#if settings.theme === 'custom' && settings.customTheme}
      <div class="colors">
        {#each COLORS as c}
          <label>
            <input
              type="color"
              value={settings.customTheme[c.key]}
              oninput={(e) => updateSettings({ customTheme: { ...settings.customTheme!, [c.key]: e.currentTarget.value } })}
            />
            <span>{c.label}</span>
          </label>
        {/each}
      </div>
    {/if}

    {#if !page && show('css')}{@render customCss()}{/if}
  </section>
  {/if}
  {#if show('icon') && appIconsHere}<AppIconSection />{/if}
  {#if show('highlights')}
    <section>
      <h3>{t('set.highlightColours')}</h3>
      <div class="palettes">
        {#each HIGHLIGHT_PALETTES as p}
          {@const chosen = p.colors.join() === settings.highlightColors.join()}
          <button class="palette" class:active={chosen} aria-pressed={chosen} onclick={() => updateSettings({ highlightColors: [...p.colors] })}>
            <span class="dots">{#each p.colors as c}<i style="background: {c}"></i>{/each}</span>
            <span>{p.name}</span>
          </button>
        {/each}
      </div>
      <p class="note">{t('set.tapColour')}</p>
      <div class="shades">
        {#each settings.highlightColors as c, i}
          <input
            type="color"
            aria-label={t('set.highlightColour', { n: i + 1 })}
            value={c}
            oninput={(e) => updateSettings({ highlightColors: settings.highlightColors.map((old, j) => (j === i ? e.currentTarget.value : old)) })}
          />
        {/each}
      </div>
      <h3 class="sub">{t('set.aloudColour')}</h3>
      <div class="shades aloud">
        {#each ALOUD_COLORS as c}
          <button class="dot" class:active={settings.aloudColor.toLowerCase() === c} style="background: {c}" aria-label={c} aria-pressed={settings.aloudColor.toLowerCase() === c} onclick={() => updateSettings({ aloudColor: c })}></button>
        {/each}
        <input type="color" aria-label={t('set.aloudColour')} value={settings.aloudColor} oninput={(e) => updateSettings({ aloudColor: e.currentTarget.value })} />
      </div>
      <p class="note">{t('set.aloudNote')}</p>
    </section>
  {/if}

  {#if show('lookup')}
    <section>
      <h3>{t('set.search')}</h3>
      {@render choices(searchChoices, searchEngine, (searchEngine) => updateSettings({ searchEngine }), '', undefined, addSearch)}
      {@render ownEngine('searchOwn', searchEngine, t('set.searchAddress'), 'https://example.com/?q=%s', t('set.searchAddressNote'))}
      {@render toggle(t('set.wikiPreview'), settings.searchPreview, (searchPreview) => updateSettings({ searchPreview }))}
    </section>
    <section>
      <h3>{t('set.translate')}</h3>
      {@render choices(translatorChoices, translator, (id) => updateSettings({ translator: id }), '', undefined, addTranslator)}
      {#if translator === 'phone'}
        <label class="pick">
          <span>{t('set.app')}</span>
          <select value={settings.translateApp} onchange={(e) => updateSettings({ translateApp: e.currentTarget.value })}>
            <option value="">{t('set.automatic')}</option>
            {#each apps as a (a.id)}<option value={a.id}>{a.name}</option>{/each}
          </select>
        </label>
      {:else}
        {@render ownEngine('translateOwn', translator, t('set.translatorAddress'), 'https://example.com/?to=%l&text=%s', t('set.translatorNote'))}
        <label class="pick">
          <span>{t('set.translateInto')}</span>
          <select value={settings.translateTo} onchange={(e) => updateSettings({ translateTo: e.currentTarget.value })}>
            <option value="">{t('set.deviceLanguage')}</option>
            {#each LANGUAGES as [code, name] (code)}<option value={code}>{name}</option>{/each}
          </select>
        </label>
      {/if}
    </section>
    <section>
      <h3>{t('set.characters')}</h3>
      {@render toggle(t('set.trackCharacters'), settings.characters, (characters) => updateSettings({ characters }))}
      <p class="note">{t('set.charactersNote')}</p>
    </section>
  {/if}

  {#if !fixedLayout}
    {#if show('font')}
    <section>
      <h3>{t('set.font')}</h3>
      <div class="fonts">
        {#each [...FONTS, ...ownFonts()] as f (f.id)}
          <button
            class="font"
            class:active={settings.font === f.id}
            style={f.stack ? `font-family: ${f.stack}` : ''}
            onclick={() => updateSettings({ font: f.id })}
            aria-pressed={settings.font === f.id}
          >
            {f.label}
          </button>
        {/each}
        <button class="font add" title={t('font.addAbout')} onclick={() => fontPicker.click()}><Icon name="plus" size={14} />{t('font.add')}</button>
      </div>
      <!-- A phone's file list hides files whose kind it does not know, so there it shows them all. -->
      <input bind:this={fontPicker} type="file" multiple accept={isMobile ? undefined : '.ttf,.otf,.woff,.woff2'} onchange={fontsPicked} hidden />
      {#each badFonts as bad}<p class="note bad" role="alert">{bad}</p>{/each}
      {#if ownFont}
        <p class="note own">
          {#if !ownFont.whole}{t('font.imitated')}{/if}
          <button onclick={() => removeFont(ownFont.id)}>{t('font.remove', { name: ownFont.label })}</button>
        </p>
      {/if}

      <div class="size">
        <button
          aria-label={t('set.smaller')}
          disabled={settings.fontSize <= FONT_SIZE_MIN}
          onclick={() => updateSettings({ fontSize: settings.fontSize - 1 })}
        >
          <Icon name="minus" size={16} />
        </button>
        <input
          type="range"
          min={FONT_SIZE_MIN}
          max={FONT_SIZE_MAX}
          step="1"
          value={settings.fontSize}
          aria-label={t('set.textSize')}
          oninput={(e) => updateSettings({ fontSize: +e.currentTarget.value })}
        />
        <button
          aria-label={t('set.larger')}
          disabled={settings.fontSize >= FONT_SIZE_MAX}
          onclick={() => updateSettings({ fontSize: settings.fontSize + 1 })}
        >
          <Icon name="plus" size={16} />
        </button>
        <span class="px">{settings.fontSize} px</span>
      </div>
    </section>
    {/if}
    {#if show('spacing')}
    <section>
      <h3>{t('set.spacing')}</h3>
      {@render slider(t('set.lineSpacing'), settings.lineHeight, LINE_HEIGHT, (n) => n.toFixed(2), (v) => updateSettings({ lineHeight: v }))}
      {@render slider(t('set.paragraphSpacing'), settings.paragraphSpacing, PARAGRAPH_SPACING, (n) => `${n.toFixed(1)} em`, (v) => updateSettings({ paragraphSpacing: v }))}
      {@render slider(t('set.indent'), settings.indent, INDENT, (n) => `${n} em`, (v) => updateSettings({ indent: v }))}
      <div class="row">
        <div class="row-head"><span>{t('set.alignment')}</span></div>
        {@render choices(ALIGNS, settings.align, (align) => updateSettings({ align }))}
      </div>
    </section>
    {/if}
    {#if show('layout')}
    <section>
      <h3>{t('set.view')}</h3>
      {@render reading(settings.layout === 'scroll', readBook)}
      {#if settings.layout !== 'scroll'}
        {#if !isMobile}
          {@render counts(t('set.columns'), [1, 2], settings.layout === 'double' ? 2 : 1, (n) => updateSettings({ layout: n === 2 ? 'double' : 'single' }))}
        {/if}
        {@render turning()}
      {/if}
    </section>
    {/if}
    {#if show('margins')}
    <section>
      <h3>{t('set.margins')}</h3>
      <StopSlider
        label={t('set.pageMargins')}
        text={marginText(settings.margins)}
        count={MARGIN_MAX - MARGIN_MIN + 1}
        at={settings.margins - MARGIN_MIN}
        onPick={(i) => updateSettings({ margins: MARGIN_MIN + i })}
      />
    </section>
    {/if}
  {/if}
  {#if show('footer')}
    <FooterSection />
  {/if}
  {#if show('auto')}
    <section>
      <h3>{t('auto.title')}</h3>
      <div class="row">
        <div class="row-head">
          <span>{t('aloud.speed')}</span>
          <span class="val">{t('foot.wordsMinute', { n: settings.autoPace })}</span>
        </div>
        <input
          type="range"
          min={AUTO_PACE.min}
          max={AUTO_PACE.max}
          step={AUTO_PACE.step}
          value={settings.autoPace}
          aria-label={t('aloud.speed')}
          oninput={(e) => updateSettings({ autoPace: +e.currentTarget.value })}
        />
      </div>
      {#if onAuto}<div class="aligns"><button class="align" onclick={onAuto}>{t('auto.start')}</button></div>{/if}
      <p class="note">{t('auto.note')}</p>
    </section>
  {/if}
  {#if show('taps')}<TapZonesSection />{/if}
  {#if !fixedLayout && show('buttons') && isMobile}
    <section>
      <h3>{t('set.buttons')}</h3>
      {@render toggle(t('set.volumeKeys'), settings.volumeKeys, (volumeKeys) => updateSettings({ volumeKeys }))}
    </section>
  {/if}
  {#if page && show('pdf')}{@render pdfPages()}{/if}

  {#if show('library')}
    <section>
      <h3>{t('set.library')}</h3>
      {#if onArrange}
        <button class="fs" onclick={onArrange}>
          <Icon name="widgets" size={16} />
          {t('arrange.title')}
        </button>
      {/if}
      {@render inTabs()}
      {#if canOpenWindows}
        {@render toggle(t('set.ownWindow'), settings.bookWindows, (bookWindows) => updateSettings(bookWindows ? { bookWindows, tabs: false } : { bookWindows }))}
        <p class="note">{t('set.ownWindowNote')}</p>
      {/if}
      {@render toggle(t('set.tagArticles'), settings.tagArticles, (tagArticles) => updateSettings({ tagArticles }))}
      <p class="note">{t('set.tagArticlesNote')}</p>
      <p class="choice-label">{t('set.detailsToFile')}</p>
      {@render choices(DETAILS_CHOICES, settings.detailsToFile, (detailsToFile) => updateSettings({ detailsToFile }), '', t('set.detailsToFile'))}
      <p class="note">{t('set.detailsToFileNote')}</p>
    </section>
  {/if}
  {#if show('files')}
    <section>
      <h3>{t('set.files')}</h3>
      {@render toggle(t('set.linkFiles'), settings.linkFiles, (linkFiles) => updateSettings({ linkFiles }))}
      <p class="note">{t('set.linkFilesNote')}</p>
    </section>
  {/if}
  {#if show('rules')}<RulesSection />{/if}
  {#if show('stats')}<StatsSection />{/if}
  {#if show('reminder') && reminders}<ReminderSection />{/if}
  {#if show('backup')}<BackupSection />{/if}
  {#if show('voices')}<VoicesSection />{/if}
  {#if show('sync')}<SyncSection />{/if}
  {#if show('plugins')}{#if page}<PluginsSection />{:else}<PluginsInBook />{/if}{/if}

  {#if show('tabs')}<section><h3>{t('set.tabsTitle')}</h3>{@render inTabs()}</section>{/if}
  {#if show('brightness')}
  <section>
    <h3>{t('set.brightness')}</h3>
    <div class="row">
      <div class="row-head">
        <span>{t('set.whileReading')}</span>
        <span class="px">{settings.brightness === null ? t('set.system') : `${Math.round(settings.brightness * 100)}%`}</span>
      </div>
      <input
        type="range"
        min={BRIGHTNESS.min}
        max={BRIGHTNESS.max}
        step={BRIGHTNESS.step}
        value={settings.brightness ?? 1}
        aria-label={t('set.brightness')}
        oninput={(e) => updateSettings({ brightness: +e.currentTarget.value })}
      />
    </div>
    {@render toggle(t('set.followSystem'), settings.brightness === null, (on) => updateSettings({ brightness: on ? null : 0.6 }))}
    <p class="note">{isMobile ? t('set.brightnessPhone') : t('set.brightnessPc')}</p>
  </section>
  {/if}
  {#if show('awake')}
  <section>
    <h3>{t('set.keepOn')}</h3>
    <StopSlider
      label={t('set.offAfter')}
      text={KEEP_AWAKE[keepAt]!.label}
      count={KEEP_AWAKE.length}
      at={keepAt}
      onPick={(i) => updateSettings({ keepAwake: KEEP_AWAKE[i]!.id })}
    />
    <p class="note">
      {t('set.whileYouRead')} {settings.keepAwake === 'system'
        ? t('set.awakeSystem')
        : settings.keepAwake === 'always'
          ? t('set.awakeAlways')
          : t('set.awakeMinutes', { n: Number(settings.keepAwake) })}
    </p>
  </section>
  {/if}
  {#if show('fullscreen')}
  <section>
    <h3>{t('set.fullScreen')}</h3>
    {#if !isMobile}
      <button class="fs" onclick={toggleFullscreen}>
        <Icon name={fullscreen.on ? 'exitFullscreen' : 'fullscreen'} size={16} />
        {fullscreen.on ? t('set.exitFull') : t('set.enterFull')}
        <kbd>{FULLSCREEN_KEYS}</kbd>
      </button>
    {/if}
    {#if phoneFullscreen}{@render toggle(t(isIos ? 'set.statusBarHidden' : 'set.fullWhileReading'), settings.phoneFullscreen, (phoneFullscreen) => updateSettings({ phoneFullscreen }))}{/if}
    {@render toggle(t('set.timeBattery'), settings.fullscreenInfo, (fullscreenInfo) => updateSettings({ fullscreenInfo }))}
  </section>
  {/if}
  {#if show('motion')}
  <section>
    <h3>{t('set.motion')}</h3>
    {@render toggle(t('set.animations'), settings.animations, (animations) => updateSettings({ animations }))}
  </section>
  {/if}

  {#if page && show('css')}
    <section class="css">
      <h3>{t('set.customCss')}</h3>
      {@render cssFields()}
    </section>
  {/if}

  {#if show('update')}<UpdateSection />{/if}
  {#if show('about')}
  <section>
    <h3>{t('set.about')}</h3>
    <button class="fs" onclick={() => (aboutOpen = true)}>
      <Icon name="info" size={16} />
      {t('set.aboutReadahead')}
    </button>
  </section>
  {/if}
  {/key}
  </div>
</div>

{#if aboutOpen}<AboutDialog onClose={() => (aboutOpen = false)} />{/if}

<style>
  .switch { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; cursor: pointer; }
  /* A panel of one fixed height (it does not grow or shrink from tab to tab) with tabs along its top, an icon over
     each name; only the chosen tab's settings scroll inside it, each group on a card of its own. */
  .panel {
    /* Clear of the bar and the book's tabs, except in a book so low that little would be left. */
    --room: calc(var(--stage-height, 100dvh) - 60px);
    --most: max(calc(var(--room) - var(--bar-room, 0px)), min(var(--room), 180px));
    position: absolute; right: 0.75rem; bottom: calc(100% + 0.5rem); width: min(352px, calc(100% - 1.5rem)); height: min(64dvh, 500px, var(--most));
    overflow: hidden; display: flex; flex-direction: column;
    border-radius: 14px; background: var(--bg);
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 14px 40px rgb(0 0 0 / 0.22);
    color: var(--fg); font-size: 0.85rem; text-align: left;
  }
  .body { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; gap: 0.6rem; padding: 0.7rem 0.7rem 0.9rem; }

  .palettes { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 0.4rem; }
  .palette {
    display: flex; flex-direction: column; align-items: center; gap: 0.35rem; padding: 0.5rem 0.3rem; border-radius: 10px;
    font-size: 0.75rem; background: color-mix(in srgb, var(--fg) 5%, transparent);
  }
  .palette.active { border-color: var(--accent); color: var(--accent); }
  .palettes + .note { margin-top: 0.9rem; }
  .dots { display: flex; gap: 3px; }
  .dots i { width: 13px; height: 13px; border-radius: 50%; }
  .shades { display: flex; justify-content: space-between; gap: 0.4rem; }
  h3.sub { margin-top: 1.1rem; }
  .shades.aloud { align-items: center; justify-content: flex-start; gap: 0.6rem; }
  .shades.aloud input { flex: 0 0 44px; }
  /* A phone gives every button 44px of height, which would make the circles oval. */
  .dot { width: 30px; height: 30px; min-height: 0; flex: none; border-radius: 50%; border: 2px solid transparent; outline: 2px solid transparent; outline-offset: 2px; cursor: pointer; padding: 0; }
  .dot.active { outline-color: var(--accent); }
  :global(html.mobile) .dot { width: 32px; height: 32px; }
  .shades input { flex: 1; min-width: 0; height: 36px; padding: 2px; border: none; border-radius: 8px; background: transparent; cursor: pointer; }

  .tabbar { display: contents; }
  .tabs {
    display: flex; flex-shrink: 0; gap: 2px; padding: 0.45rem 0.4rem 0.4rem;
    border-bottom: 1px solid color-mix(in srgb, var(--muted) 18%, transparent);
  }
  .tabs button {
    flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 3px;
    padding: 0.2rem 0 0.15rem; border: none; border-radius: 10px; background: transparent;
    color: var(--muted); font-size: 0.7rem; font-weight: 600; transition: color 200ms ease;
  }
  .tabs button > span:last-child { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tabs .ic { display: grid; place-items: center; width: 44px; height: 26px; border-radius: 13px; transition: background 220ms ease, color 220ms ease; }
  .tabs button:hover { color: var(--fg); }
  .tabs button:hover .ic { background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .tabs button.active { color: var(--fg); }
  .tabs button.active .ic { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
  .panel .body :global(section) { padding: 0.8rem 0.85rem; border-radius: 12px; background: color-mix(in srgb, var(--fg) 4.5%, transparent); }
  .panel .font:not(.active), .panel .align:not(.active), .panel .layout:not(.active), .panel .palette:not(.active) {
    background: color-mix(in srgb, var(--fg) 7%, transparent);
  }
  /* A tab's settings ease in as it is chosen. */
  .body > :global(*) { animation: tab-in 200ms ease-out; }
  @keyframes tab-in { from { opacity: 0; translate: 0 6px; } }
  /* Fonts as wrapping chips and smaller swatches, so a tab shows more at once. */
  .panel .fonts { flex-direction: row; flex-wrap: wrap; gap: 0.35rem; }
  .panel .font, :global(html.mobile) .panel .font {
    padding: 0.45rem 0.8rem; border-radius: 999px; font-size: 0.95rem; background: color-mix(in srgb, var(--fg) 6%, transparent);
  }
  .panel .font.active, :global(html.mobile) .panel .font.active { background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .panel .swatch, :global(html.mobile) .panel .swatch { height: 40px; font-size: 1.05rem; }
  .panel .theme, :global(html.mobile) .panel .theme { font-size: 0.78rem; }
  .fs {
    display: flex; align-items: center; gap: 0.5rem; width: 100%; margin-bottom: 0.6rem; padding: 0.5rem 0.7rem;
    border-radius: 8px; font-size: 0.85rem; color: var(--fg);
    background: color-mix(in srgb, var(--fg) 6%, transparent);
  }
  .fs:hover { background: color-mix(in srgb, var(--fg) 11%, transparent); color: var(--fg); }
  .fs kbd { margin-left: auto; font: inherit; font-size: 0.72rem; color: var(--muted); }
  .note { margin: 0; color: var(--muted); font-size: 0.78rem; }
  /* One style for every group's heading, the ones drawn by other components (updates, reminder) included. */
  .panel .body :global(section h3) {
    margin: 0 0 0.75rem; font-size: 0.85rem; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--muted);
  }
  button { border: 1px solid transparent; }
  /* Choosing: the ring and the tint fade in, the choice gives a small bounce, and a press sinks it a little. */
  .palette, .align, .layout, .font, .theme, .swatch {
    transition: border-color 200ms ease, background-color 200ms ease, color 200ms ease, outline-color 200ms ease,
      outline-offset 200ms ease, transform 120ms ease;
  }
  /* Only the one just clicked: a tab or the panel opening shows the choices as they are. */
  .palette:global(.picked), .align:global(.picked), .layout:global(.picked), .theme:global(.picked) .swatch { animation: pick 260ms ease-out; }
  @keyframes pick { 0% { transform: scale(0.94); } 60% { transform: scale(1.03); } 100% { transform: none; } }
  .palette:active, .align:active, .layout:active, .theme:active .swatch { transform: scale(0.96); }

  .themes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.4rem; }
  .colors { display: flex; gap: 0.6rem; margin-top: 0.6rem; }
  .colors label { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 0.3rem; font-size: 0.75rem; color: var(--muted); }
  .colors input[type='color'] {
    width: 100%; height: 34px; padding: 0; border: 1px solid color-mix(in srgb, var(--muted) 40%, transparent);
    border-radius: 8px; background: transparent; cursor: pointer;
  }
  .css { margin-top: 0.7rem; interpolate-size: allow-keywords; }
  .css summary { cursor: pointer; font-size: 0.85rem; padding: 0.2rem 0; user-select: none; -webkit-user-select: none; }
  /* Opening grows the section to its height and fades it in; closing shrinks it back. */
  .css::details-content {
    block-size: 0; overflow: hidden; opacity: 0;
    transition: block-size 240ms ease, opacity 240ms ease, content-visibility 240ms allow-discrete;
  }
  .css[open]::details-content { block-size: auto; opacity: 1; }
  :global(html.no-motion) .css::details-content { transition: none; }
  .css .note { margin: 0.4rem 0; }
  .themes-link { min-height: 0; padding: 0; border: none; background: none; font-size: 0.8rem; color: var(--accent); }
  .themes-link:hover { text-decoration: underline; }
  .css-field { display: flex; flex-direction: column; gap: 0.25rem; margin-top: 0.5rem; font-size: 0.75rem; color: var(--muted); }
  .code-box {
    height: 7rem; min-height: 3.5rem; resize: vertical; overflow: hidden; border-radius: 8px; color: var(--fg); background: transparent;
    border: 1px solid color-mix(in srgb, var(--muted) 40%, transparent); font-size: 0.78rem;
  }
  .code-box:focus-within { border-color: var(--accent); }
  .theme { display: flex; flex-direction: column; align-items: center; gap: 0.3rem; padding: 0.35rem; border-radius: 12px; background: transparent; font-size: 0.72rem; }
  .swatch {
    display: grid; place-items: center; width: 100%; height: 38px; border-radius: 8px; font-family: Georgia, serif; font-size: 1rem;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--muted) 35%, transparent);
  }
  /* The chosen theme: a ring around its colour, clear of it, and its name in the accent. */
  .theme.active { color: var(--accent); }
  /* The other of your light and dark themes, which the page's corner switches to: a faint tint. */
  .theme.paired { background: color-mix(in srgb, var(--accent) 14%, transparent); }
  /* The ring closes in on the colour as it is chosen. */
  .theme .swatch { outline: 2px solid transparent; outline-offset: 7px; }
  .theme.active .swatch { outline-color: var(--accent); outline-offset: 2px; }
  .theme:hover { color: var(--accent); }

  .fonts { display: flex; flex-direction: column; gap: 0.1rem; margin-bottom: 0.7rem; }
  .font {
    display: flex; align-items: center; justify-content: space-between;
    padding: 0.45rem 0.6rem; border-radius: 8px; text-align: left; font-size: 0.9rem;
  }
  .font:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
  .font.active { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
  .panel .font.add { gap: 0.35rem; color: var(--muted); background: transparent; border: 1px dashed color-mix(in srgb, var(--muted) 45%, transparent); }
  .note.own, .note.bad { margin: 0 0 0.7rem; }
  .note.bad { color: var(--danger); }
  .note.own button { padding: 0; border: none; background: none; font-size: inherit; color: var(--accent); }

  .size { display: flex; align-items: center; gap: 0.5rem; }
  .size button { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border-radius: 8px; flex-shrink: 0; }
  .size button:hover:not(:disabled) { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); }
  .size button:disabled { opacity: 0.35; cursor: default; }
  .size input { flex: 1; min-width: 0; accent-color: var(--accent); }
  .px { width: 3.2em; text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }


  .row { display: flex; flex-direction: column; gap: 0.25rem; margin-bottom: 0.7rem; }
  .row:last-child { margin-bottom: 0; }
  .row-head { display: flex; align-items: center; gap: 0.5rem; }
  .row-head > span:first-child { flex: 1; }
  .val { color: var(--muted); font-variant-numeric: tabular-nums; }
  .reset { padding: 0.1rem 0.4rem; border-radius: 6px; font-size: 0.72rem; color: var(--muted); }
  .reset:hover:not(:disabled) { background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--accent); }
  .reset:disabled { visibility: hidden; }
  .row input[type='range'] { width: 100%; accent-color: var(--accent); }
  .aligns { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.3rem; }
  .address, .pick select {
    box-sizing: border-box; min-width: 0; height: 34px; padding: 0 0.6rem; border-radius: 8px; font: inherit; font-size: 0.85rem; color: var(--fg);
    background: var(--bg); border: 1px solid color-mix(in srgb, var(--muted) 40%, transparent);
  }
  .address { width: 100%; }
  .own-engine { display: grid; grid-template-columns: 1fr auto; gap: 0.4rem; margin: 0.4rem 0; }
  .own-engine [type='url'] { grid-column: 1 / -1; }
  .own-engine ~ .switch { margin-top: 0.7rem; }
  .pick { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 0.75rem; margin-top: 0.6rem; }
  .pick select { max-width: 60%; }
  .aligns + .switch { margin-top: 0.7rem; }
  .layouts + .switch { margin-top: 0.7rem; }
  .own { margin-bottom: 0.8rem; }
  .choice-label { margin: 0.9rem 0 0.45rem; font-size: 0.9rem; }
  :global(html.mobile) .choice-label { font-size: 1rem; }
  .aligns + .note { margin-top: 0.4rem; }
  .aligns + .note + .switch { margin-top: 0.8rem; }
  .crop-note { display: flex; align-items: center; justify-content: space-between; gap: 0.8rem; }
  .crop-note button { flex: none; padding: 0.35rem 0.8rem; border: none; border-radius: 999px; font-size: 0.8rem; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
  .switch + .switch { margin-top: 0.7rem; }
  .switch + .note { margin-top: 0.3rem; }
  :global(html.mobile) .address, :global(html.mobile) .pick select { height: 46px; font-size: 1rem; }
  .aligns.across { grid-auto-flow: column; grid-auto-columns: 1fr; grid-template-columns: none; }
  .across + .switch { margin-top: 0.7rem; }
  .switch + .choice-label + .row, .across + .choice-label + .row { margin-top: 0; }
  .row + .switch { margin-top: 0.7rem; }
  .spacing-label { margin-top: 1.1rem; }
  .align { min-width: 0; overflow-wrap: anywhere; padding: 0.4rem 0; border-radius: 8px; font-size: 0.8rem; background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .align:hover { color: var(--accent); }
  .align.add { display: flex; align-items: center; justify-content: center; gap: 0.35rem; color: var(--muted); background: transparent; border: 1px dashed color-mix(in srgb, var(--muted) 45%, transparent); }
  .align.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .aligns.tabbed { --drawer: color-mix(in srgb, var(--fg) 7%, transparent); align-items: start; }
  .morebtn { display: flex; align-items: center; justify-content: center; gap: 0.25rem; }
  .morebtn i { display: flex; transform: rotate(90deg); }
  /* Open, the button reaches down into the drawer and the two read as one shape. It keeps its size, so its words stay in
     line with the others, and the parts that join it begin outside its border (1px), or they would show as lines. */
  .align.morebtn.open { position: relative; border-color: transparent; border-radius: 10px 10px 0 0; background: var(--drawer); animation: none; }
  .morebtn.open i { transform: rotate(-90deg); }
  .morebtn.open::before, .morebtn.open::after { content: ''; position: absolute; }
  .morebtn.open::after { top: calc(100% + 1px); left: -1px; right: -1px; height: 6px; background: var(--drawer); }
  .morebtn.open::before {
    top: calc(100% - 3px); right: calc(100% + 1px); width: 10px; height: 10px;
    background: radial-gradient(circle at 0 0, transparent 10px, var(--drawer) 10.5px);
  }
  .drawer {
    margin-top: 6px; padding: 0.6rem; border-radius: 12px 0 12px 12px;
    background: color-mix(in srgb, var(--fg) 7%, transparent);
  }

  .layouts { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 0.4rem; }
  .layout {
    display: flex; flex-direction: column; align-items: center; gap: 0.3rem; padding: 0.55rem 0.2rem;
    border-radius: 10px; font-size: 0.75rem; background: color-mix(in srgb, var(--fg) 5%, transparent);
  }
  .layout:hover { color: var(--accent); }
  .layout.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }

  /* Phones: in a sheet (ui/Sheet.svelte), which has the shape and the height. Also where a theme that someone pasted gives
     every panel a box: here it would be one in another. */
  :global(html.mobile) .panel { font-size: 1rem; }
  :global(html.mobile) .panel.in-sheet {
    position: static; flex: 1; width: auto; min-height: 0; height: auto;
    border: none !important; border-radius: 0 !important; box-shadow: none !important; background: none !important; backdrop-filter: none !important;
  }
  .in-sheet .tabs { padding-top: 0; }
  .in-sheet .body { overscroll-behavior: contain; }
  :global(html.mobile) .panel .body :global(section h3) { font-size: 0.95rem; }
  :global(html.mobile) .note { font-size: 0.9rem; }
  :global(html.mobile) .themes { gap: 0.6rem; }
  :global(html.mobile) .theme { font-size: 0.9rem; gap: 0.4rem; }
  :global(html.mobile) .swatch { height: 56px; font-size: 1.3rem; }
  :global(html.mobile) .colors input[type='color'] { height: 48px; }
  :global(html.mobile) .css summary { padding: 0.5rem 0; font-size: 1rem; }
  :global(html.mobile) .code-box { font-size: 0.9rem; }
  :global(html.mobile) .themes-link { padding: 0.4rem 0; font-size: 0.95rem; }
  :global(html.mobile) .font { padding: 0.8rem 0.8rem; font-size: 1.05rem; }
  :global(html.mobile) .size { gap: 0.6rem; }
  :global(html.mobile) .size button { width: 52px; height: 52px; font-size: 1.1rem; }
  :global(html.mobile) .px { width: 3.6em; font-size: 1rem; }
  :global(html.mobile) .row { margin-bottom: 1rem; gap: 0.4rem; }
  :global(html.mobile) .reset { padding: 0.45rem 0.8rem; font-size: 0.9rem; }
  :global(html.mobile) .align { padding: 0.8rem 0; font-size: 1rem; }
  :global(html.mobile) .layout { padding: 0.8rem 0.2rem; font-size: 0.95rem; }
  :global(html.mobile) .tabs button { padding: 0.3rem 0 0.2rem; font-size: 0.78rem; }
  :global(html.mobile) .tabs .ic { width: 52px; height: 30px; border-radius: 15px; }
  :global(html.mobile) .panel .body { gap: 0.7rem; padding: 0.8rem 0.8rem 1.1rem; }

  /* As a page: no box, and the page scrolls rather than something inside it. Last, to win over the rules above. */
  .panel.page, :global(html.mobile) .panel.page {
    position: static; width: auto; height: auto; max-height: none; overflow: visible;
    border: none; border-radius: 0; box-shadow: none; background: transparent;
    display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; align-items: start; font-size: 0.9rem;
  }
  /* The tabs in a row at the top, just under the title bar, staying there while the settings scroll. */
  .panel.page .tabbar {
    /* Up into the page's top padding, so they rest and stay right against the title bar and never move. */
    display: block; position: sticky; top: -1.5rem; z-index: 2; margin-top: -1.5rem; padding-bottom: 0.3rem; background: var(--bg);
  }
  .panel.page .tabs {
    flex-direction: row; gap: 0.35rem; margin: 0; padding: 0.5rem 0 0.4rem; border: none; overflow-x: auto; scrollbar-width: none;
  }
  .panel.page .tabs::-webkit-scrollbar { display: none; }
  /* Scrolled to on a tab switch: clear of the tabs stuck above it. */
  .panel.page .heading { scroll-margin-top: 4rem; }
  .panel.page .tabs button {
    flex: none; display: flex; flex-direction: row; justify-content: flex-start; align-items: center; gap: 0.5rem; white-space: nowrap;
    padding: 0.5rem 0.9rem; border-radius: 999px;
    font-size: 0.92rem; font-weight: 500; text-align: left; color: var(--muted);
    transition: background 160ms ease, color 160ms ease;
  }
  .panel.page .tabs button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .panel.page .tabs button.active { color: var(--fg); font-weight: 600; background: color-mix(in srgb, var(--accent) 12%, transparent); }
  .panel.page .tabs button > span:last-child { overflow: visible; }
  .panel.page .tabs .ic, .panel.page .tabs button:hover .ic, .panel.page .tabs button.active .ic { width: auto; height: auto; background: none; }
  .panel.page .tabs button :global(svg) { flex-shrink: 0; opacity: 0.8; }
  .panel.page .tabs button.active :global(svg) { color: var(--accent); opacity: 1; }

  .panel.page .body, :global(html.mobile) .panel.page .body { gap: 0.9rem; overflow: visible; padding: 0; }
  .heading { margin: 0.2rem 0 0.4rem; scroll-margin-top: 1rem; }
  .heading h2 { margin: 0; font-size: 1.5rem; font-weight: 700; letter-spacing: -0.01em; }
  .heading p { margin: 0.3rem 0 0; color: var(--muted); font-size: 0.92rem; }
  /* Every group of settings is a card. */
  .panel.page .body :global(section) { padding: 1.15rem 1.2rem; border-radius: 16px; background: color-mix(in srgb, var(--fg) 4.5%, transparent); }
  .panel.page .body :global(section h3) { margin: 0 0 0.85rem; font-size: 0.98rem; font-weight: 600; color: var(--fg); letter-spacing: 0; text-transform: none; }
  .panel.page .css h3 { margin-bottom: 0.3rem; }
  .panel.page .code-box { height: 10rem; }
  .panel.page .fs { margin: 0 0 0.6rem; padding: 0.7rem 0.85rem; border: none; border-radius: 12px; font-size: 0.95rem; background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .panel.page .fs:last-child { margin-bottom: 0; }
  /* Six palettes in one row when there is room for them. */
  @media (min-width: 761px) { .panel.page .palettes { grid-template-columns: repeat(6, minmax(0, 1fr)); } }

  /* Narrow windows and phones: the tabs become a row along the top that scrolls sideways. */
  :global(html.mobile) .panel.page { grid-template-columns: minmax(0, 1fr); gap: 0.8rem; margin: 0 -1.25rem; }
  /* Where the row goes on it fades out, the last tab in sight cut by it, and an arrow goes along. A chosen tab stays clear of both. */
  :global(html.mobile) .panel.page .tabs {
    --l: 0px; --r: 0px; --under: 0px; gap: 6px; padding: 0.4rem 16px; scroll-padding-inline: 34px 58px;
    mask-image: linear-gradient(to right, transparent, #000 var(--l), #000 calc(100% - var(--under) - var(--r)), transparent calc(100% - var(--under)));
  }
  :global(html.mobile) .panel.page .tabs.left { --l: 34px; }
  :global(html.mobile) .panel.page .tabs.right { --r: 34px; --under: 30px; }
  .more-tabs { position: absolute; top: 0; right: 0; bottom: 0.3rem; display: grid; place-items: center; width: 44px; padding: 0 0 0 6px; border: none; border-radius: 0; color: var(--fg); background: none; }
  :global(html.mobile) .panel.page .tabs button { padding: 0.6rem var(--tab-padding); border-radius: 999px; white-space: nowrap; font-size: 0.98rem; }
  :global(html.mobile) .panel.page .heading { padding: 0 1.25rem; }
  :global(html.mobile) .panel.page .heading h2 { font-size: 1.4rem; }

  /* A computer: no row to scroll sideways, which a mouse wheel cannot do. A narrow window wraps the tabs onto more
     lines; a wide one lists them down the left, staying there while the settings beside them scroll. */
  :global(html:not(.mobile)) .panel.page .tabs { flex-wrap: wrap; overflow: visible; }
  @media (min-width: 760px) {
    :global(html:not(.mobile)) .panel.page { grid-template-columns: 190px minmax(0, 1fr); gap: 2rem; }
    :global(html:not(.mobile)) .panel.page .tabbar { top: 0; margin-top: 0; padding: 0; }
    :global(html:not(.mobile)) .panel.page .tabs { flex-direction: column; flex-wrap: nowrap; gap: 2px; padding: 0.2rem 0 0; }
    :global(html:not(.mobile)) .panel.page .tabs button { width: 100%; padding: 0.55rem 0.8rem; border-radius: 10px; gap: 0.65rem; }
    :global(html:not(.mobile)) .panel.page .heading { scroll-margin-top: 1rem; }
  }

  /* Sliders: a thin rounded track with a round handle, the same over a book and on the page. */
  .panel input[type='range'] { appearance: none; -webkit-appearance: none; height: 28px; margin: 0; background: transparent; cursor: pointer; }
  .panel input[type='range']::-webkit-slider-runnable-track { height: 5px; border-radius: 3px; background: color-mix(in srgb, var(--fg) 14%, transparent); }
  .panel input[type='range']::-webkit-slider-thumb {
    appearance: none; -webkit-appearance: none; width: 19px; height: 19px; margin-top: -7px; border-radius: 50%;
    background: var(--accent); box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
  }
  .panel input[type='range']::-moz-range-track { height: 5px; border: none; border-radius: 3px; background: color-mix(in srgb, var(--fg) 14%, transparent); }
  .panel input[type='range']::-moz-range-thumb {
    width: 19px; height: 19px; border: none; border-radius: 50%;
    background: var(--accent); box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
  }
</style>
