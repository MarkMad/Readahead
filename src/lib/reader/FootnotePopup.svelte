<script lang="ts">
  import { onDestroy } from 'svelte'
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import { FootnoteHandler } from '../../../vendor/foliate-js/footnotes.js'
  import type { FoliateView } from '../formats/foliate'
  import { settings } from '../settings/settings.svelte'
  import { bookCSS } from './bookStyles'

  let {
    raised = false,
    open = $bindable(false),
    onGoTo,
    onExternalLink,
  }: {
    raised?: boolean
    open?: boolean
    onGoTo: (href: string) => void
    onExternalLink: (e: Event) => void
  } = $props()

  let note = $state<{ label: string; href: string } | null>(null)
  let noteHost: HTMLDivElement
  let noteView: FoliateView | null = null

  $effect(() => {
    open = !!note
  })

  const footnotes = new FootnoteHandler()
  const NOTE_LABELS: Record<string, string> = {
    footnote: t('reader.footnote'),
    endnote: t('reader.endnote'),
    note: t('reader.note'),
    biblioentry: t('reader.reference'),
    definition: t('reader.definition'),
  }

  export function close() {
    note = null
    noteView?.close()
    noteView?.remove()
    noteView = null
  }

  /** Try to open a clicked book link as a footnote popup; falls back to `onGoTo` if extraction fails. */
  export function handleLink(book: unknown, e: Event, fallbackHref: string) {
    footnotes.handle(book, e)?.catch((err: unknown) => {
      console.warn('Could not show footnote', err)
      // Keep the half-built note view until the next note so pending work does not break.
      note = null
      onGoTo(fallbackHref)
    })
  }

  footnotes.addEventListener('before-render', (e: Event) => {
    const { view: nv } = (e as CustomEvent<{ view: FoliateView }>).detail
    close()
    noteView = nv
    nv.addEventListener('external-link', onExternalLink)
    nv.style.cssText = 'display:block;width:100%;height:100%'
    noteHost.replaceChildren(nv)
    const r = nv.renderer
    r.setAttribute('flow', 'scrolled')
    r.setAttribute('gap', '3%')
    r.setAttribute('max-inline-size', '760px')
    r.setStyles?.(bookCSS({ font: settings.font, fontSize: Math.max(12, Math.round(settings.fontSize * 0.85)) }, { note: true }))
    // Links inside a note do nothing, so a back-link can't carry the panel off to another chapter.
    nv.addEventListener('link', (ev) => ev.preventDefault())
    nv.addEventListener('load', (ev) => {
      const { doc } = (ev as CustomEvent<{ doc: Document }>).detail
      doc.addEventListener('keydown', (k) => k.key === 'Escape' && close())
    })
  })

  footnotes.addEventListener('render', (e: Event) => {
    const { view: nv, type, href } = (e as CustomEvent<{ view: FoliateView; type: string | null; href: string }>).detail
    if (nv !== noteView) return
    note = { label: NOTE_LABELS[type ?? ''] ?? t('reader.note'), href }
  })

  function goToNote() {
    if (note?.href) onGoTo(note.href)
  }

  onDestroy(close)
</script>

<div class="note" class:open={!!note} class:raised aria-hidden={!note} role="region" aria-label={t('reader.note')}>
  <div class="note-head">
    <span class="note-label">{note?.label ?? ''}</span>
    <button class="ghost" onclick={goToNote}>{t('reader.goToNote')}</button>
    <button class="close" aria-label={t('reader.closeNote')} onclick={close}><Icon name="close" size={16} /></button>
  </div>
  <div class="note-body" bind:this={noteHost}></div>
</div>

<style>
  /* The note panel covers the footer. It is always laid out (just invisible)
     so its view has a real size to load into. */
  .note {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 8; height: 200px;
    display: flex; flex-direction: column;
    background: var(--bg); border-top: 1px solid color-mix(in srgb, var(--muted) 25%, transparent);
    box-shadow: 0 -10px 28px rgb(0 0 0 / 0.1);
    visibility: hidden; opacity: 0; transform: translateY(12px);
    transition: opacity 150ms ease, transform 150ms ease, bottom 150ms ease, visibility 0s 150ms;
  }
  .note.open { visibility: visible; opacity: 1; transform: none; transition-delay: 0s; }
  .note.raised { bottom: 72px; } /* stay clear of the controls bar */
  .note-head { display: flex; align-items: center; gap: 0.5rem; padding: 0.35rem 0.75rem 0.1rem 1rem; }
  .note-label { flex: 1; font-size: 0.7rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
  .note-head .close {
    display: grid; place-items: center; width: 26px; height: 26px; padding: 0; border: none; border-radius: 7px;
  }
  .note-head .close:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
  .note-body { flex: 1; min-height: 0; position: relative; }
  :global(html.mobile) .note.raised { bottom: 120px; }
  :global(html.full) .note.raised { bottom: calc(120px + var(--bar-bottom)); }
</style>
