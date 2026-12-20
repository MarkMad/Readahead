<script lang="ts" module>
  type Tab = 'theme' | 'text' | 'pages' | 'highlights' | 'lookup' | 'library' | 'voices' | 'sync' | 'screen' | 'advanced' | 'about'
  /** The tab used last, over a book and on the page, so each opens where you left it. */
  const lastTab: Record<'above' | 'page', Tab> = { above: 'theme', page: 'theme' }
</script>

<script lang="ts">
  import { t, LANGS, chosenLang, deviceLang, setLang, type Lang } from '../i18n'
  import {
    settings,
    updateSettings,
    THEMES,
    HIGHLIGHT_PALETTES,
    FONTS,
    LAYOUTS,
    FONT_SIZE_MIN,
    FONT_SIZE_MAX,
    ALIGNS,
    PAGE_TURNS,
    KEEP_AWAKE,
    PDF_LAYOUTS,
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
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import StopSlider from './StopSlider.svelte'
  import PillSelect from '../ui/PillSelect.svelte'
  import SyncSection from '../sync/SyncSection.svelte'
  import UpdateSection from '../updates/UpdateSection.svelte'
  import ReminderSection from './ReminderSection.svelte'
  import VoicesSection from './VoicesSection.svelte'
  import { voicesHere } from '../reader/voices.svelte'
  import { hasAndroidEngines } from '../reader/speech'
  import { bridge as reminders } from './reminder'
  import AboutDialog from '../updates/AboutDialog.svelte'
  import { fullscreen, toggleFullscreen } from '../platform/fullscreen.svelte'
  import { isMobile, isWeb } from '../platform/platform'
  import { canOpenWindows } from '../platform/bookWindows'
  import { LANGUAGES, SEARCH_ENGINES, TRANSLATORS, phoneTranslator, textApps, usableAddress } from '../lookup/lookup'

  /** Fixed-layout books (comics) have no text to reflow, so only the theme applies. */
  // "above": a panel over the book, above the reader's controls. "page": the library's settings, on a page of their own.
  let { fixedLayout = false, pdf = false, placement = 'above' }: { fixedLayout?: boolean; pdf?: boolean; placement?: 'above' | 'page' } = $props()

  // The settings are in tabs, each a few groups of them (sections). Over a book: four, in a panel of one fixed
  // height, so the page behind it stays in view while a setting changes. On the library's settings page there is room
  // for more, each with a heading, and for what is about the library rather than one book (sync, the reminder).
  type Section =
    | 'pdf' | 'theme' | 'highlights' | 'css' | 'font' | 'spacing' | 'layout' | 'buttons' | 'turn' | 'margins'
    | 'library' | 'reminder' | 'lookup' | 'sync' | 'brightness' | 'awake' | 'fullscreen' | 'motion' | 'update' | 'about'
    | 'language' | 'voices'
  interface TabInfo { id: Tab; label: string; icon: IconName; about?: string; sections: Section[] }
  /** Colours offered for the sentence being read aloud; the picker next to them takes any. */
  const ALOUD_COLORS = ['#ffc400', '#4fb866', '#4a95ee', '#ec5f95', '#ff8a3d', '#9a78e8']

  const PANEL_TABS: TabInfo[] = [
    { id: 'theme', label: t('set.tabTheme'), icon: 'palette', sections: ['theme', 'css'] },
    { id: 'text', label: t('set.tabText'), icon: 'font', sections: ['font', 'spacing'] },
    { id: 'pages', label: t('set.tabPages'), icon: 'layoutDouble', sections: ['pdf', 'layout', 'turn', 'margins', 'buttons'] },
    { id: 'highlights', label: t('set.tabSelection'), icon: 'marker', sections: ['highlights', 'lookup'] },
    { id: 'screen', label: t('set.tabScreen'), icon: 'screen', sections: ['brightness', 'awake', 'fullscreen', 'motion'] },
  ]
  const PAGE_TABS: TabInfo[] = [
    { id: 'theme', label: t('set.tabAppearance'), icon: 'palette', about: t('set.aboutAppearance'), sections: ['language', 'theme', 'highlights'] },
    { id: 'text', label: t('set.tabText'), icon: 'font', about: t('set.aboutText'), sections: ['font', 'spacing'] },
    { id: 'pages', label: t('set.tabPages'), icon: 'layoutDouble', about: t('set.aboutPages'), sections: ['layout', 'turn', 'margins', 'buttons', 'pdf'] },
    { id: 'lookup', label: t('set.tabSelection'), icon: 'search', about: t('set.aboutSelection'), sections: ['lookup'] },
    { id: 'library', label: t('set.tabLibrary'), icon: 'book', about: t('set.aboutLibrary'), sections: ['library', 'reminder'] },
    ...(voicesHere || hasAndroidEngines
      ? [{ id: 'voices', label: t('set.tabVoices'), icon: 'listen', about: t('set.aboutVoices'), sections: ['voices'] } satisfies TabInfo]
      : []),
    { id: 'sync', label: t('set.tabSync'), icon: 'cloud', about: t('set.aboutSync'), sections: ['sync'] },
    { id: 'screen', label: t('set.tabScreen'), icon: 'screen', about: t('set.aboutScreen'), sections: ['brightness', 'awake', 'fullscreen', 'motion'] },
    { id: 'advanced', label: t('set.tabAdvanced'), icon: 'code', about: t('set.aboutAdvanced'), sections: ['css'] },
    // A web page is always the latest version: nothing to update.
    { id: 'about', label: t('set.tabAbout'), icon: 'info', sections: isWeb ? ['about'] : ['update', 'about'] },
  ]
  const page = $derived(placement === 'page')
  /** Fixed-layout books (PDFs, comics) have no text to reflow: no Text tab, and Pages only for a PDF's own choices. */
  const tabs = $derived(
    page ? PAGE_TABS : PANEL_TABS.filter((t) => !fixedLayout || (t.id === 'pages' ? pdf : t.id !== 'text')),
  )
  // svelte-ignore state_referenced_locally (a panel never changes its placement)
  let tab = $state<Tab>(lastTab[placement])
  let aboutOpen = $state(false)
  const current = $derived(tabs.find((t) => t.id === tab) ?? tabs[0]!)
  const active = $derived(current.id)
  $effect(() => {
    lastTab[placement] = tab
  })
  /** Whether a group of settings is on show: only the chosen tab's. */
  const show = (s: Section) => current.sections.includes(s)

  let heading = $state<HTMLElement | null>(null)

  // On the page, a thin line under the tabs shows where in the row you are, so it reads as one that scrolls sideways.
  let tabRow = $state<HTMLElement | null>(null)
  let rail = $state({ at: 0, size: 1 })
  function measureTabs() {
    if (!tabRow) return
    const { scrollLeft, scrollWidth, clientWidth } = tabRow
    rail = scrollWidth > clientWidth + 1 ? { at: scrollLeft / scrollWidth, size: clientWidth / scrollWidth } : { at: 0, size: 1 }
  }
  $effect(() => {
    if (!tabRow || !page) return
    measureTabs()
    const watch = new ResizeObserver(measureTabs)
    watch.observe(tabRow)
    return () => watch.disconnect()
  })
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

  const searchChoices = [...SEARCH_ENGINES, { id: 'custom', label: t('set.myOwn') }]
  const translatorChoices = [...(phoneTranslator ? [{ id: 'phone', label: t('set.phoneApp') }] : []), ...TRANSLATORS, { id: 'custom', label: t('set.myOwn') }]
  /** The translator in force: a computer has no phone app to use. */
  const translator = $derived(settings.translator === 'phone' && !phoneTranslator ? 'google' : settings.translator)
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

  // CSS is applied while typing, but not on every key: re-laying out the book each time would stutter.
  let cssTimer: ReturnType<typeof setTimeout> | undefined
  function typeCss(key: 'bookCss' | 'appCss', value: string) {
    clearTimeout(cssTimer)
    cssTimer = setTimeout(() => updateSettings({ [key]: value }), 500)
  }

  const layoutIcon: Record<LayoutName, IconName> = {
    scroll: 'layoutScroll',
    single: 'layoutSingle',
    double: 'layoutDouble',
  }

  /** A choice clicked gives a small bounce; marking it here, not by its being chosen, keeps the others still. */
  function markPicked(e: MouseEvent) {
    const b = (e.target as Element).closest<HTMLElement>('.palette, .align, .layout, .theme')
    if (!b) return
    b.classList.remove('picked')
    void b.offsetWidth // start the bounce again on a second click
    b.classList.add('picked')
    b.addEventListener('animationend', () => b.classList.remove('picked'), { once: true })
  }
</script>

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
<div class="panel" class:page role={page ? 'region' : 'dialog'} aria-label={t('set.title')} onclick={markPicked}>
  <div class="tabbar">
    <div class="tabs" role="tablist" aria-orientation="horizontal" bind:this={tabRow} onscroll={measureTabs}>
      {#each tabs as tb (tb.id)}
        <button role="tab" data-tab={tb.id} aria-selected={active === tb.id} class:active={active === tb.id} onclick={() => choose(tb.id)}>
          <span class="ic"><Icon name={tb.icon} size={18} /></span><span>{tb.label}</span>
        </button>
      {/each}
    </div>
    {#if page && rail.size < 1}
      <div class="rail" aria-hidden="true"><i style:left="{rail.at * 100}%" style:width="{rail.size * 100}%"></i></div>
    {/if}
  </div>
  <div class="body">
  {#snippet pdfPages()}
    <section>
      <h3>PDF</h3>
      <div class="row">
        <div class="row-head"><span>{t('set.pdfPages')}</span></div>
        <div class="aligns pdf-layouts">
          {#each PDF_LAYOUTS as l}
            <button
              class="align"
              class:active={settings.pdfLayout === l.id}
              onclick={() => updateSettings({ pdfLayout: l.id })}
              aria-pressed={settings.pdfLayout === l.id}
            >
              {l.label}
            </button>
          {/each}
        </div>
      </div>
      <label class="switch">
        <span>{t('set.pdfInvert')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={settings.pdfInvert}
          onchange={(e) => updateSettings({ pdfInvert: e.currentTarget.checked })}
        />
      </label>
    </section>
  {/snippet}
  {#snippet cssFields()}
      <p class="note">{#each t('set.cssNote').split('{important}') as part, i}{#if i}<code>!important</code>{/if}{part}{/each}</p>
      <label>
        <span>{t('set.cssBook')}</span>
        <textarea
          rows="5"
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
          placeholder="p {'{'} letter-spacing: 0.02em !important; {'}'}"
          value={settings.bookCss}
          oninput={(e) => typeCss('bookCss', e.currentTarget.value)}
        ></textarea>
      </label>
      <label>
        <span>{t('set.cssApp')}</span>
        <textarea
          rows="5"
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
          placeholder={'.panel { border-radius: 4px; }'}
          value={settings.appCss}
          oninput={(e) => typeCss('appCss', e.currentTarget.value)}
        ></textarea>
      </label>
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
      <div class="aligns">
        {#each searchChoices as e (e.id)}
          <button class="align" class:active={settings.searchEngine === e.id} aria-pressed={settings.searchEngine === e.id} onclick={() => updateSettings({ searchEngine: e.id })}>{e.label}</button>
        {/each}
      </div>
      {#if settings.searchEngine === 'custom'}
        <input class="address" type="url" aria-label={t('set.searchAddress')} placeholder="https://example.com/?q=%s" value={settings.searchCustom} onchange={(e) => updateSettings({ searchCustom: e.currentTarget.value.trim() })} />
        {#if !usableAddress(settings.searchCustom)}<p class="note">{t('set.searchAddressNote')}</p>{/if}
      {/if}
      <label class="switch">
        <span>{t('set.wikiPreview')}</span>
        <input type="checkbox" role="switch" checked={settings.searchPreview} onchange={(e) => updateSettings({ searchPreview: e.currentTarget.checked })} />
      </label>
    </section>
    <section>
      <h3>{t('set.translate')}</h3>
      <div class="aligns">
        {#each translatorChoices as tc (tc.id)}
          <button class="align" class:active={translator === tc.id} aria-pressed={translator === tc.id} onclick={() => updateSettings({ translator: tc.id })}>{tc.label}</button>
        {/each}
      </div>
      {#if translator === 'phone'}
        <label class="pick">
          <span>{t('set.app')}</span>
          <select value={settings.translateApp} onchange={(e) => updateSettings({ translateApp: e.currentTarget.value })}>
            <option value="">{t('set.automatic')}</option>
            {#each apps as a (a.id)}<option value={a.id}>{a.name}</option>{/each}
          </select>
        </label>
      {:else}
        {#if translator === 'custom'}
          <input class="address" type="url" aria-label={t('set.translatorAddress')} placeholder="https://example.com/?to=%l&text=%s" value={settings.translateCustom} onchange={(e) => updateSettings({ translateCustom: e.currentTarget.value.trim() })} />
          {#if !usableAddress(settings.translateCustom)}<p class="note">{t('set.translatorNote')}</p>{/if}
        {/if}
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
      <label class="switch">
        <span>{t('set.trackCharacters')}</span>
        <input type="checkbox" role="switch" checked={settings.characters} onchange={(e) => updateSettings({ characters: e.currentTarget.checked })} />
      </label>
      <p class="note">{t('set.charactersNote')}</p>
    </section>
  {/if}

  {#if !fixedLayout}
    {#if show('font')}
    <section>
      <h3>{t('set.font')}</h3>
      <div class="fonts">
        {#each FONTS as f}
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
      </div>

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
        <div class="aligns">
          {#each ALIGNS as a}
            <button
              class="align"
              class:active={settings.align === a.id}
              onclick={() => updateSettings({ align: a.id })}
              aria-pressed={settings.align === a.id}
            >
              {a.label}
            </button>
          {/each}
        </div>
      </div>
    </section>
    {/if}
    {#if show('layout')}
    <section>
      <h3>{t('set.layout')}</h3>
      <div class="layouts">
        {#each LAYOUTS as l}
          <button
            class="layout"
            class:active={settings.layout === l.id}
            onclick={() => updateSettings({ layout: l.id })}
            aria-pressed={settings.layout === l.id}
          >
            <Icon name={layoutIcon[l.id]} size={22} />
            <span>{l.label}</span>
          </button>
        {/each}
      </div>
    </section>
    {/if}
    {#if show('turn')}
    <section>
      <h3>{t('set.pageTurn')}</h3>
      {#if !settings.animations}<p class="note">{t('set.animationsOff')}</p>{/if}
      <div class="aligns turns">
        {#each PAGE_TURNS as p}
          <button
            class="align"
            class:active={settings.pageTurn === p.id}
            onclick={() => updateSettings({ pageTurn: p.id })}
            aria-pressed={settings.pageTurn === p.id}
          >
            {p.label}
          </button>
        {/each}
      </div>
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
    {#if show('buttons') && isMobile}
      <section>
        <h3>{t('set.buttons')}</h3>
        <label class="switch">
          <span>{t('set.volumeKeys')}</span>
          <input
            type="checkbox"
            role="switch"
            checked={settings.volumeKeys}
            onchange={(e) => updateSettings({ volumeKeys: e.currentTarget.checked })}
          />
        </label>
      </section>
    {/if}
  {/if}
  {#if page && show('pdf')}{@render pdfPages()}{/if}

  {#if show('library')}
    <section>
      <h3>{t('set.library')}</h3>
      <label class="switch">
        <span>{t('set.showContinue')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={settings.showContinue}
          onchange={(e) => updateSettings({ showContinue: e.currentTarget.checked })}
        />
      </label>
      {#if canOpenWindows}
        <label class="switch">
          <span>{t('set.ownWindow')}</span>
          <input
            type="checkbox"
            role="switch"
            checked={settings.bookWindows}
            onchange={(e) => updateSettings({ bookWindows: e.currentTarget.checked })}
          />
        </label>
        <p class="note">{t('set.ownWindowNote')}</p>
      {/if}
      <p class="choice-label">{t('set.detailsToFile')}</p>
      <div class="aligns" role="group" aria-label={t('set.detailsToFile')}>
        {#each DETAILS_TO_FILE as choice (choice)}
          <button class="align" class:active={settings.detailsToFile === choice} aria-pressed={settings.detailsToFile === choice} onclick={() => updateSettings({ detailsToFile: choice })}>
            {t(`set.detailsToFile.${choice}`)}
          </button>
        {/each}
      </div>
      <p class="note">{t('set.detailsToFileNote')}</p>
    </section>
  {/if}
  {#if show('reminder') && reminders}<ReminderSection />{/if}
  {#if show('voices')}<VoicesSection />{/if}
  {#if show('sync')}<SyncSection />{/if}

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
    <label class="switch">
      <span>{t('set.followSystem')}</span>
      <input
        type="checkbox"
        role="switch"
        checked={settings.brightness === null}
        onchange={(e) => updateSettings({ brightness: e.currentTarget.checked ? null : 0.6 })}
      />
    </label>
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
        <kbd>F11</kbd>
      </button>
    {/if}
    <label class="switch">
      <span>{t('set.timeBattery')}</span>
      <input
        type="checkbox"
        role="switch"
        checked={settings.fullscreenInfo}
        onchange={(e) => updateSettings({ fullscreenInfo: e.currentTarget.checked })}
      />
    </label>
  </section>
  {/if}
  {#if show('motion')}
  <section>
    <h3>{t('set.motion')}</h3>
    <label class="switch">
      <span>{t('set.animations')}</span>
      <input
        type="checkbox"
        role="switch"
        checked={settings.animations}
        onchange={(e) => updateSettings({ animations: e.currentTarget.checked })}
      />
    </label>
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
  .panel {
    position: absolute; right: 0.75rem; bottom: calc(100% + 0.5rem); width: 300px;
    max-height: calc(100vh - 140px); overflow-y: auto;
    display: flex; flex-direction: column; gap: 1rem; padding: 0.9rem;
    border-radius: 14px; background: var(--bg);
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
    box-shadow: 0 14px 40px rgb(0 0 0 / 0.22);
    color: var(--fg); font-size: 0.85rem; text-align: left;
  }
  .body { display: flex; flex-direction: column; gap: 1rem; }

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
  .dot { width: 30px; height: 30px; flex: none; border-radius: 50%; border: 2px solid transparent; outline: 2px solid transparent; outline-offset: 2px; cursor: pointer; padding: 0; }
  .dot.active { outline-color: var(--accent); }
  .shades input { flex: 1; min-width: 0; height: 36px; padding: 2px; border: none; border-radius: 8px; background: transparent; cursor: pointer; }

  /* A panel of one fixed height (it does not grow or shrink from tab to tab) with tabs along its top, an icon over
     each name; only the chosen tab's settings scroll inside it, each group on a card of its own. */
  .panel { width: 352px; overflow: hidden; padding: 0; gap: 0; height: min(64dvh, 500px); max-height: none; }
  .panel .body { flex: 1; min-height: 0; overflow-y: auto; gap: 0.6rem; padding: 0.7rem 0.7rem 0.9rem; }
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
  .css label { display: flex; flex-direction: column; gap: 0.25rem; margin-top: 0.5rem; font-size: 0.75rem; color: var(--muted); }
  .css textarea {
    width: 100%; resize: vertical; padding: 0.5rem; border-radius: 8px; color: var(--fg); background: transparent;
    border: 1px solid color-mix(in srgb, var(--muted) 40%, transparent);
    font: 0.78rem/1.4 'Cascadia Mono', Consolas, Menlo, monospace;
  }
  .css textarea:focus { outline: none; border-color: var(--accent); }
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
  .address { width: 100%; margin-top: 0.4rem; }
  .pick { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 0.75rem; margin-top: 0.6rem; }
  .pick select { max-width: 60%; }
  .aligns + .switch { margin-top: 0.7rem; }
  .choice-label { margin: 0.9rem 0 0.45rem; font-size: 0.9rem; }
  :global(html.mobile) .choice-label { font-size: 1rem; }
  .aligns + .note { margin-top: 0.4rem; }
  .switch + .switch { margin-top: 0.7rem; }
  .switch + .note { margin-top: 0.3rem; }
  :global(html.mobile) .address, :global(html.mobile) .pick select { height: 46px; font-size: 1rem; }
  .aligns.turns { grid-template-columns: repeat(4, 1fr); }
  .aligns.pdf-layouts { grid-template-columns: repeat(3, 1fr); }
  .align { padding: 0.4rem 0; border-radius: 8px; font-size: 0.8rem; background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .align:hover { color: var(--accent); }
  .align.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }

  .layouts { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 0.4rem; }
  .layout {
    display: flex; flex-direction: column; align-items: center; gap: 0.3rem; padding: 0.55rem 0.2rem;
    border-radius: 10px; font-size: 0.75rem; background: color-mix(in srgb, var(--fg) 5%, transparent);
  }
  .layout:hover { color: var(--accent); }
  .layout.active { border-color: var(--accent); color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }

  /* Phones: a sheet across the whole width above the bar, with room for fingers. */
  :global(html.mobile) .panel {
    left: 0; right: 0; width: auto; bottom: 100%; gap: 1.3rem; padding: 1rem 1rem 1.2rem;
    max-height: 68dvh; border-radius: 18px 18px 0 0; border-width: 1px 0 0; font-size: 1.05rem;
  }
  :global(html.mobile) .panel .body :global(section h3) { font-size: 0.95rem; }
  :global(html.mobile) .note { font-size: 0.9rem; }
  :global(html.mobile) .themes { gap: 0.6rem; }
  :global(html.mobile) .theme { font-size: 0.9rem; gap: 0.4rem; }
  :global(html.mobile) .swatch { height: 56px; font-size: 1.3rem; }
  :global(html.mobile) .colors input[type='color'] { height: 48px; }
  :global(html.mobile) .css summary { padding: 0.5rem 0; font-size: 1rem; }
  :global(html.mobile) .css textarea { font-size: 0.9rem; }
  :global(html.mobile) .font { padding: 0.8rem 0.8rem; font-size: 1.05rem; }
  :global(html.mobile) .size { gap: 0.6rem; }
  :global(html.mobile) .size button { width: 52px; height: 52px; font-size: 1.1rem; }
  :global(html.mobile) .px { width: 3.6em; font-size: 1rem; }
  :global(html.mobile) .row { margin-bottom: 1rem; gap: 0.4rem; }
  :global(html.mobile) .reset { padding: 0.45rem 0.8rem; font-size: 0.9rem; }
  :global(html.mobile) .align { padding: 0.8rem 0; font-size: 1rem; }
  :global(html.mobile) .layout { padding: 0.8rem 0.2rem; font-size: 0.95rem; }
  /* Phones: shorter than the full sheet, so the page above it can be seen. */
  :global(html.mobile) .panel { padding: 0; gap: 0; height: min(46dvh, 380px); max-height: none; font-size: 1rem; }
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
  /* Where in the row of tabs you are. */
  .panel.page .rail { position: relative; height: 3px; border-radius: 2px; background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .panel.page .rail i { position: absolute; top: 0; bottom: 0; border-radius: 2px; background: color-mix(in srgb, var(--fg) 35%, transparent); }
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
  .panel.page .css textarea { min-height: 8rem; }
  /* On a card the chips and choices need a touch more colour to stand out from it. */
  .panel.page .font:not(.active), :global(html.mobile) .panel.page .font:not(.active),
  .panel.page .align:not(.active), .panel.page .layout:not(.active), .panel.page .palette:not(.active) {
    background: color-mix(in srgb, var(--fg) 7%, transparent);
  }
  .panel.page .fs { margin: 0 0 0.6rem; padding: 0.7rem 0.85rem; border: none; border-radius: 12px; font-size: 0.95rem; background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .panel.page .fs:last-child { margin-bottom: 0; }
  /* Six palettes in one row when there is room for them. */
  @media (min-width: 761px) { .panel.page .palettes { grid-template-columns: repeat(6, minmax(0, 1fr)); } }

  /* Narrow windows and phones: the tabs become a row along the top that scrolls sideways. */
  :global(html.mobile) .panel.page { grid-template-columns: minmax(0, 1fr); gap: 0.8rem; margin: 0 -1.25rem; }
  :global(html.mobile) .panel.page .tabs { gap: 0.4rem; padding: 0.4rem 1rem; }
  :global(html.mobile) .panel.page .rail { margin: 0 1rem; }
  :global(html.mobile) .panel.page .tabs button { padding: 0.6rem 1rem; border-radius: 999px; white-space: nowrap; font-size: 0.98rem; }
  :global(html.mobile) .panel.page .heading { padding: 0 1.25rem; }
  :global(html.mobile) .panel.page .heading h2 { font-size: 1.4rem; }

  /* A computer: no row to scroll sideways, which a mouse wheel cannot do. A narrow window wraps the tabs onto more
     lines; a wide one lists them down the left, staying there while the settings beside them scroll. */
  :global(html:not(.mobile)) .panel.page .tabs { flex-wrap: wrap; overflow: visible; }
  :global(html:not(.mobile)) .panel.page .rail { display: none; }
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
</style>
