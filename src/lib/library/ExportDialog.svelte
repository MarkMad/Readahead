<script lang="ts">
  import { t } from '../i18n'
  import { onMount } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon, { type IconName } from '../ui/Icon.svelte'
  import type { Book } from './library'
  import {
    addChapters, fileName, gather, hasAny, lastChoice, rememberChoice, saveMarkdown, savePdf, summary, toHtml, toMarkdown,
    type BookNotes, type ExportFormat, type ExportParts,
  } from './exportNotes.svelte'

  // Export notes: which format, and which of a book's notes. From a book's page (that book) or the Notes page (every
  // book). `onDone` gets a line to show when the file is saved.
  let { books, all = false, onClose, onDone }: { books: Book[]; all?: boolean; onClose: () => void; onDone: (message: string) => void } = $props()

  const FORMATS: { id: ExportFormat; label: string; icon: IconName; about: string }[] = [
    { id: 'md', label: 'Markdown', icon: 'code', about: t('export.md') },
    { id: 'pdf', label: 'PDF', icon: 'book', about: t('export.pdf') },
  ]
  const PARTS: { id: keyof ExportParts; label: string; count: (n: BookNotes) => number }[] = [
    { id: 'highlights', label: t('export.highlights'), count: (n) => n.highlights.length },
    { id: 'bookmarks', label: t('export.bookmarks'), count: (n) => n.bookmarks.length },
    { id: 'characters', label: t('export.characters'), count: (n) => n.characters.length },
  ]

  const choice = lastChoice()
  let format = $state<ExportFormat>(choice.format)
  let parts = $state<ExportParts>(choice.parts)
  let notes = $state<BookNotes[] | null>(null)
  let working = $state('')
  let error = $state('')

  onMount(() => {
    gather(books).then(
      (found) => (notes = found),
      (e) => (error = String(e)),
    )
  })

  const total = (id: keyof ExportParts) => (notes ?? []).reduce((s, n) => s + (PARTS.find((p) => p.id === id)!.count(n)), 0)
  const chosen = $derived((notes ?? []).filter((n) => hasAny(n, parts)))
  const scope = $derived(
    all ? t('export.allBooks', { n: chosen.length }) : (books[0]?.title ?? ''),
  )

  async function run() {
    if (!notes || !chosen.length || working) return
    error = ''
    rememberChoice(format, parts)
    const list = $state.snapshot(chosen) as BookNotes[]
    try {
      if (parts.highlights) {
        working = t('export.readingChapters')
        await addChapters(list, (done, of) => of > 1 && (working = t('export.readingChaptersOf', { done: done + 1, of })))
      }
      working = format === 'pdf' ? t('export.makingPdf') : t('export.saving')
      const name = fileName(all ? t('export.fileAll', { date: new Date().toISOString().slice(0, 10) }) : t('export.fileOne', { title: list[0]!.book.title }), format)
      const where = format === 'md' ? await saveMarkdown(name, toMarkdown(list, parts)) : await savePdf(name, toHtml(list, parts))
      working = ''
      if (where == null) return // cancelled: the dialog stays, for another try
      onClose()
      if (where) onDone(t('ui.savedTo', { where }))
      else if (format === 'md') onDone(t('export.saved'))
    } catch (e) {
      console.error(e)
      working = ''
      error = e instanceof Error ? e.message : String(e)
    }
  }
</script>

<Dialog
  title={t('export.title')}
  width={460}
  {onClose}
  action={{ label: working ? t('export.exporting') : t('export.export'), run, disabled: !!working || !chosen.length }}
>
  <div class="export">
    <p class="scope">{scope}</p>

    <h4>{t('export.format')}</h4>
    <div class="formats" role="radiogroup" aria-label={t('export.format')}>
      {#each FORMATS as f (f.id)}
        <button role="radio" aria-checked={format === f.id} class="format" class:active={format === f.id} onclick={() => (format = f.id)}>
          <span class="ic"><Icon name={f.icon} size={18} /></span>
          <span class="words"><strong>{f.label}</strong><small>{f.about}</small></span>
        </button>
      {/each}
    </div>

    <h4>{t('export.include')}</h4>
    {#if !notes}
      <p class="quiet">{error || t('export.looking')}</p>
    {:else}
      {#each PARTS as p (p.id)}
        {@const n = total(p.id)}
        <label class="switch" class:none={!n}>
          <span>{p.label} <span class="count">{n}</span></span>
          <input
            type="checkbox"
            role="switch"
            checked={parts[p.id] && n > 0}
            disabled={!n}
            onchange={(e) => (parts[p.id] = e.currentTarget.checked)}
          />
        </label>
      {/each}
      {#if !notes.length}
        <p class="quiet">{t('export.nothing')}</p>
      {:else if chosen.length}
        <p class="quiet">{summary(chosen, parts)}{format === 'pdf' && chosen.length > 1 ? t('export.eachPage') : ''}</p>
      {:else}
        <p class="quiet">{t('export.pick')}</p>
      {/if}
    {/if}

    {#if working}<p class="quiet" aria-live="polite">{working}</p>{/if}
    {#if error && notes}<p class="error" role="alert">{error}</p>{/if}
  </div>
</Dialog>

<style>
  .export { display: flex; flex-direction: column; gap: 0.55rem; }
  .scope { margin: 0 0 0.2rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h4 { margin: 0.6rem 0 0.1rem; font-size: 0.78rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); }
  .formats { display: grid; gap: 0.45rem; }
  .format {
    display: flex; align-items: flex-start; gap: 0.75rem; width: 100%; padding: 0.7rem 0.8rem; text-align: left;
    border: 1px solid color-mix(in srgb, var(--fg) 14%, transparent); border-radius: 12px; background: transparent; color: var(--fg);
  }
  .format.active { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 9%, transparent); }
  .format .ic { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 8px; color: var(--muted);
    background: color-mix(in srgb, var(--fg) 7%, transparent); }
  .format.active .ic { color: var(--accent); }
  .words { display: flex; flex-direction: column; gap: 0.15rem; min-width: 0; }
  .words small { color: var(--muted); font-size: 0.82rem; line-height: 1.35; }
  .switch { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.25rem 0; cursor: pointer; }
  .switch.none { opacity: 0.5; cursor: default; }
  .count { margin-left: 0.3rem; color: var(--muted); font-size: 0.85rem; }
  .quiet { margin: 0.2rem 0 0; color: var(--muted); font-size: 0.85rem; }
  .error { margin: 0.2rem 0 0; color: var(--danger); font-size: 0.85rem; }
</style>
