<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../i18n'
  import CardStudio from './CardStudio.svelte'
  import { QUOTE_THEMES, loadCoverImage, loadQuoteOptions, readyCardFonts, renderQuoteCard, saveQuoteOptions, type QuoteCardData, type QuoteCardOptions } from './quoteCard'

  let { quote, onClose }: { quote: QuoteCardData; onClose: () => void } = $props()

  let opts = $state<QuoteCardOptions>(loadQuoteOptions())
  let canvas = $state<HTMLCanvasElement>()
  let cover = $state<HTMLImageElement | null>(null)
  let fontsReady = $state(false)

  const themes = $derived(cover ? QUOTE_THEMES : QUOTE_THEMES.filter((x) => x.id !== 'cover'))

  onMount(() => {
    let alive = true
    readyCardFonts().then(() => {
      if (alive) fontsReady = true
    })
    loadCoverImage(quote.coverUrl).then((img) => {
      if (!alive) return
      cover = img
      if (!img && opts.theme === 'cover') opts = { ...opts, theme: 'midnight' }
    })
    return () => (alive = false)
  })

  $effect(() => {
    // Re-draw whenever options, fonts, cover, or quote change.
    void fontsReady
    if (!canvas) return
    renderQuoteCard(canvas, quote, opts, cover)
  })
</script>

<CardStudio
  title={t('quote.title')}
  name={`${quote.title || 'Readahead'} - quote`}
  {themes}
  coverUrl={quote.coverUrl}
  {opts}
  onOpts={(o) => (opts = o, saveQuoteOptions(o))}
  bind:canvas
  {onClose}
/>
