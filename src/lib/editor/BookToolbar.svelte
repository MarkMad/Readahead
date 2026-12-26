<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import type { AlignKind, BlockTag, FormatState, InlineKind } from './bookView'

  // Sigil-style WYSIWYG formatting bar over the rendered Book View page, plus an optional Find & Replace bar
  // (supporting both current chapter and all-chapters replacement with case-sensitivity).
  // Buttons suppress mousedown default so clicking them never clears the text selection inside the editable iframe.
  let {
    format,
    mobile = false,
    canSplit = true,
    canMerge = false,
    multiChapter = false,
    findOpen = false,
    findQuery = $bindable(''),
    replaceText = $bindable(''),
    matchCase = $bindable(false),
    allChapters = $bindable(false),
    matchIndex = 0,
    matchCount = 0,
    totalMatches = 0,
    onBlock,
    onInline,
    onAlign,
    onList,
    onLink,
    onImage,
    onRule,
    onFootnote,
    inMarker = false,
    onSplit,
    onMerge,
    onFindInput,
    onFindStep,
    onReplaceOne,
    onReplaceAll,
    onCloseFind,
  }: {
    format: FormatState
    mobile?: boolean
    canSplit?: boolean
    canMerge?: boolean
    multiChapter?: boolean
    findOpen?: boolean
    findQuery?: string
    replaceText?: string
    matchCase?: boolean
    allChapters?: boolean
    matchIndex?: number
    matchCount?: number
    totalMatches?: number
    onBlock: (tag: BlockTag) => void
    onInline: (kind: InlineKind) => void
    onAlign: (align: Exclude<AlignKind, ''>) => void
    onList: (kind: 'ul' | 'ol') => void
    onLink: () => void
    onImage: () => void
    onRule: () => void
    onFootnote: () => void
    /** The cursor is at a footnote's marker: the button opens that note. */
    inMarker?: boolean
    onSplit: () => void
    onMerge?: () => void
    onFindInput?: () => void
    onFindStep?: (dir: 1 | -1) => void
    onReplaceOne?: () => void
    onReplaceAll?: () => void
    onCloseFind?: () => void
  } = $props()

  let findInput = $state<HTMLInputElement>()
  let replaceInput = $state<HTMLInputElement>()

  export function focusFind() {
    requestAnimationFrame(() => {
      findInput?.focus()
      findInput?.select()
    })
  }

  export function focusReplace() {
    requestAnimationFrame(() => {
      if (findQuery) {
        replaceInput?.focus()
        replaceInput?.select()
      } else {
        findInput?.focus()
      }
    })
  }

  const keepFocus = (e: MouseEvent) => e.preventDefault()

  function pickBlock(e: Event) {
    const tag = (e.currentTarget as HTMLSelectElement).value as BlockTag
    onBlock(tag)
  }

  const canStep = $derived(matchCount > 0 || (allChapters && totalMatches > 0))
  const canReplaceAll = $derived(allChapters ? totalMatches > 0 : matchCount > 0)
</script>

<div class="bar" class:mobile role="toolbar" aria-label={t('editor.formatBar')}>
  <select class="block" value={format.block} aria-label={t('editor.blockStyle')} title={t('editor.blockStyle')} onchange={pickBlock}>
    <option value="p">{t('editor.paragraph')}</option>
    <option value="h1">{t('editor.heading1')}</option>
    <option value="h2">{t('editor.heading2')}</option>
    <option value="h3">{t('editor.heading3')}</option>
    <option value="h4">{t('editor.heading4')}</option>
    <option value="blockquote">{t('editor.quote')}</option>
    <option value="pre">{t('editor.preformatted')}</option>
  </select>

  <span class="sep" aria-hidden="true"></span>

  <button class="tool txt" class:on={format.bold} aria-pressed={format.bold} title="{t('editor.bold')} (Ctrl+B)" aria-label={t('editor.bold')} onmousedown={keepFocus} onclick={() => onInline('bold')}><strong>B</strong></button>
  <button class="tool txt" class:on={format.italic} aria-pressed={format.italic} title="{t('editor.italic')} (Ctrl+I)" aria-label={t('editor.italic')} onmousedown={keepFocus} onclick={() => onInline('italic')}><em>I</em></button>
  <button class="tool txt" class:on={format.underline} aria-pressed={format.underline} title="{t('editor.underline')} (Ctrl+U)" aria-label={t('editor.underline')} onmousedown={keepFocus} onclick={() => onInline('underline')}><u>U</u></button>
  <button class="tool txt" class:on={format.strike} aria-pressed={format.strike} title={t('editor.strike')} aria-label={t('editor.strike')} onmousedown={keepFocus} onclick={() => onInline('strike')}><s>S</s></button>
  <button class="tool txt small" class:on={format.sup} aria-pressed={format.sup} title={t('editor.superscript')} aria-label={t('editor.superscript')} onmousedown={keepFocus} onclick={() => onInline('sup')}><span>x<sup>2</sup></span></button>
  <button class="tool txt small" class:on={format.sub} aria-pressed={format.sub} title={t('editor.subscript')} aria-label={t('editor.subscript')} onmousedown={keepFocus} onclick={() => onInline('sub')}><span>x<sub>2</sub></span></button>
  <button class="tool" title={t('editor.clearFormat')} aria-label={t('editor.clearFormat')} onmousedown={keepFocus} onclick={() => onInline('clear')}><Icon name="clearFormat" size={16} /></button>

  <span class="sep" aria-hidden="true"></span>

  <button class="tool" class:on={format.align === 'left'} aria-pressed={format.align === 'left'} title={t('editor.alignLeft')} aria-label={t('editor.alignLeft')} onmousedown={keepFocus} onclick={() => onAlign('left')}><Icon name="alignLeft" size={16} /></button>
  <button class="tool" class:on={format.align === 'center'} aria-pressed={format.align === 'center'} title={t('editor.alignCenter')} aria-label={t('editor.alignCenter')} onmousedown={keepFocus} onclick={() => onAlign('center')}><Icon name="alignCenter" size={16} /></button>
  <button class="tool" class:on={format.align === 'right'} aria-pressed={format.align === 'right'} title={t('editor.alignRight')} aria-label={t('editor.alignRight')} onmousedown={keepFocus} onclick={() => onAlign('right')}><Icon name="alignRight" size={16} /></button>
  <button class="tool" class:on={format.align === 'justify'} aria-pressed={format.align === 'justify'} title={t('editor.alignJustify')} aria-label={t('editor.alignJustify')} onmousedown={keepFocus} onclick={() => onAlign('justify')}><Icon name="alignJustify" size={16} /></button>

  <span class="sep" aria-hidden="true"></span>

  <button class="tool" class:on={format.ul} aria-pressed={format.ul} title={t('editor.bulletList')} aria-label={t('editor.bulletList')} onmousedown={keepFocus} onclick={() => onList('ul')}><Icon name="list" size={16} /></button>
  <button class="tool" class:on={format.ol} aria-pressed={format.ol} title={t('editor.numberList')} aria-label={t('editor.numberList')} onmousedown={keepFocus} onclick={() => onList('ol')}><Icon name="listOrdered" size={16} /></button>

  <span class="sep" aria-hidden="true"></span>

  <button class="tool" class:on={format.inLink} aria-pressed={format.inLink} title="{t('editor.link')} (Ctrl+K)" aria-label={t('editor.link')} onmousedown={keepFocus} onclick={onLink}><Icon name="link" size={16} /></button>
  <button class="tool" class:on={inMarker} title="{t('editor.footnote')} (Ctrl+Alt+F)" aria-label={t('editor.footnote')} onmousedown={keepFocus} onclick={onFootnote}><Icon name="footnote" size={16} /></button>
  <button class="tool" title={t('editor.insertImage')} aria-label={t('editor.insertImage')} onmousedown={keepFocus} onclick={onImage}><Icon name="image" size={16} /></button>
  <button class="tool" title={t('editor.insertRule')} aria-label={t('editor.insertRule')} onmousedown={keepFocus} onclick={onRule}><Icon name="rule" size={16} /></button>
  {#if canSplit}
    <button class="tool" title="{t('editor.splitChapter')} (Ctrl+Enter)" aria-label={t('editor.splitChapter')} onmousedown={keepFocus} onclick={onSplit}><Icon name="split" size={16} /></button>
  {/if}
  {#if canMerge && onMerge}
    <button class="tool" title={t('editor.mergePrev')} aria-label={t('editor.mergePrev')} onmousedown={keepFocus} onclick={onMerge}><Icon name="fold" size={16} /></button>
  {/if}
</div>

{#if findOpen}
  <div class="find" role="search" aria-label={t('editor.search')}>
    <div class="find-row">
      <input
        bind:this={findInput}
        type="search"
        bind:value={findQuery}
        placeholder={t('editor.findPlaceholder')}
        oninput={() => onFindInput?.()}
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onFindStep?.(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onCloseFind?.()
          }
        }}
      />
      <button
        class="ftoggle"
        class:on={matchCase}
        aria-pressed={matchCase}
        title={t('editor.matchCase')}
        aria-label={t('editor.matchCase')}
        onclick={() => {
          matchCase = !matchCase
          onFindInput?.()
        }}
      >Aa</button>
      {#if multiChapter}
        <button
          class="ftoggle wide"
          class:on={allChapters}
          aria-pressed={allChapters}
          title={t('editor.allChapters')}
          onclick={() => {
            allChapters = !allChapters
            onFindInput?.()
          }}
        >{t('editor.allChapters')}</button>
      {/if}
      {#if findQuery}
        <span class="matches">
          {#if allChapters}
            {matchCount ? `${matchIndex + 1}/${matchCount}` : '0'} · {totalMatches}
          {:else}
            {matchCount ? `${matchIndex + 1}/${matchCount}` : '0'}
          {/if}
        </span>
      {/if}
      <button class="fbtn" disabled={!canStep} title={t('editor.findPrev')} aria-label={t('editor.findPrev')} onclick={() => onFindStep?.(-1)}><Icon name="back" size={15} /></button>
      <button class="fbtn" disabled={!canStep} title={t('editor.findNext')} aria-label={t('editor.findNext')} onclick={() => onFindStep?.(1)}><Icon name="chevron" size={15} /></button>
      <button class="fbtn" title={t('ui.close')} aria-label={t('ui.close')} onclick={() => onCloseFind?.()}><Icon name="close" size={15} /></button>
    </div>
    <div class="find-row">
      <input
        bind:this={replaceInput}
        type="text"
        bind:value={replaceText}
        placeholder={t('editor.replacePlaceholder')}
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onReplaceOne?.()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onCloseFind?.()
          }
        }}
      />
      <button class="ftext" disabled={!matchCount} onclick={() => onReplaceOne?.()}>{t('editor.replace')}</button>
      <button class="ftext" disabled={!canReplaceAll} onclick={() => onReplaceAll?.()}>
        {allChapters ? t('editor.replaceAllChapters') : t('editor.replaceAll')}
      </button>
    </div>
  </div>
{/if}

<style>
  /* The app's own colours, whatever its theme: only the page below is paper. */
  .bar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0.35rem 0.6rem;
    background: color-mix(in srgb, var(--fg) 4%, var(--bg));
    border-bottom: 1px solid var(--line);
    color: var(--fg);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .bar::-webkit-scrollbar { display: none; }
  /* Beside the code the page is narrow: a second row, rather than buttons past the edge that nothing tells of. */
  .bar:not(.mobile) { flex-wrap: wrap; }
  .block {
    flex-shrink: 0;
    height: 30px;
    padding: 0 0.55rem;
    border: 1px solid color-mix(in srgb, var(--fg) 18%, transparent);
    border-radius: 7px;
    font: inherit;
    font-size: 0.82rem;
    color: var(--fg);
    background: var(--bg);
    cursor: pointer;
  }
  .block:focus { outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 1px; }
  .sep { flex-shrink: 0; width: 1px; height: 18px; margin: 0 4px; background: color-mix(in srgb, var(--fg) 15%, transparent); }
  .tool {
    flex: none;
    display: grid;
    place-items: center;
    min-width: 30px;
    height: 30px;
    min-height: 0;
    padding: 0 6px;
    border: none;
    border-radius: 7px;
    color: var(--fg);
    background: none;
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 0.92rem;
    line-height: 1;
    cursor: pointer;
  }
  .tool.small { font-size: 0.82rem; }
  .tool:not(.on):hover { background: var(--fill); }
  .tool.on { color: color-mix(in srgb, var(--accent) 85%, var(--fg)); background: color-mix(in srgb, var(--accent) 16%, transparent); }
  .mobile .tool { min-width: 38px; height: 38px; }
  .mobile .block { height: 36px; font-size: 0.9rem; }

  .find {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.6rem;
    padding: 0.45rem 0.65rem;
    background: color-mix(in srgb, var(--fg) 7%, var(--bg));
    border-bottom: 1px solid var(--line);
    color: var(--fg);
  }
  /* Each row takes a line of its own before its field gets too short to read what is typed in it; in a very narrow page
     the buttons go below the field. */
  .find-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; flex: 1 1 520px; min-width: 0; }
  .find-row + .find-row { flex-basis: 380px; }
  .find input {
    flex: 1 1 150px;
    min-width: min(150px, 100%);
    height: 30px;
    padding: 0 0.6rem;
    border: 1px solid color-mix(in srgb, var(--fg) 18%, transparent);
    border-radius: 7px;
    font: inherit;
    font-size: 0.84rem;
    color: var(--fg);
    background: var(--bg);
  }
  .find input:focus { outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 0; }
  .matches { font-size: 0.78rem; color: var(--muted); min-width: 2.5em; text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .fbtn, .ftext, .ftoggle {
    flex: none;
    height: 30px;
    min-height: 0;
    border: none;
    border-radius: 7px;
    color: var(--fg);
    background: var(--fill);
    cursor: pointer;
  }
  .fbtn { width: 30px; display: grid; place-items: center; padding: 0; }
  .ftext { padding: 0 0.65rem; font-size: 0.8rem; font-weight: 500; white-space: nowrap; }
  .ftoggle { min-width: 30px; padding: 0 0.45rem; font-size: 0.78rem; font-weight: 600; white-space: nowrap; }
  .ftoggle.wide { padding: 0 0.6rem; font-weight: 500; }
  .ftoggle.on { color: color-mix(in srgb, var(--accent) 85%, var(--fg)); background: color-mix(in srgb, var(--accent) 16%, transparent); }
  .fbtn:hover:not(:disabled), .ftext:hover:not(:disabled), .ftoggle:not(.on):hover { background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .fbtn:disabled, .ftext:disabled { opacity: 0.38; cursor: default; }
</style>
