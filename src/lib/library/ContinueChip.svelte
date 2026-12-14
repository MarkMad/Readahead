<script lang="ts">
  import { t } from '../i18n'
  import { coverUrl, type Book } from './library'
  import Icon from '../ui/Icon.svelte'

  // "Continue reading" at the top of the library: the book you were last in, one click from where you stopped.
  let { book, onOpen, onHide }: { book: Book; onOpen: (b: Book) => void; onHide: () => void } = $props()
  const percent = $derived(Math.round(book.progress * 100))
  const cover = $derived(coverUrl(book))
  const label = $derived(t('lib.continueLabel', { book: `${book.author ? `${book.author} – ` : ''}${book.title}`, percent }))
</script>

<div class="chip" data-book={book.id}>
  <button class="open" title={label} aria-label={label} onclick={() => onOpen(book)}>
    <span class="cover">
      {#if cover}<img src={cover} alt="" draggable="false" />{:else}<Icon name="book" size={18} />{/if}
    </span>
    <span class="text">
      <span class="eyebrow">{t('lib.continueReading')}</span>
      <span class="name">{book.title}</span>
      <span class="progress">
        <span class="track"><span class="done" style="width: {percent}%"></span></span>
        <span class="pct">{percent}%</span>
      </span>
    </span>
    <span class="play"><Icon name="play" size={18} filled /></span>
  </button>
  <button class="close" title={t('lib.hide')} aria-label={t('lib.hideContinue')} onclick={onHide}>
    <Icon name="close" size={14} />
  </button>
</div>

<style>
  .chip {
    display: flex; align-items: stretch; width: 100%; max-width: 460px; min-width: 0;
    border-radius: 14px; background: color-mix(in srgb, var(--fg) 6%, transparent);
  }
  .chip:hover { background: color-mix(in srgb, var(--fg) 9%, transparent); }
  button { min-height: 0; border: none; background: transparent; color: inherit; }
  .open {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.85rem; padding: 0.6rem 0 0.6rem 0.6rem;
    border-radius: 14px; text-align: left;
  }
  .cover {
    flex-shrink: 0; display: grid; place-items: center; width: 42px; height: 60px; overflow: hidden; border-radius: 6px;
    color: var(--muted); background: color-mix(in srgb, var(--fg) 8%, transparent);
    box-shadow: 0 2px 6px rgb(0 0 0 / 0.25);
  }
  .cover img { width: 100%; height: 100%; object-fit: cover; }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.22rem; }
  .eyebrow { font-size: 0.72rem; color: var(--muted); line-height: 1.2; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.95rem; font-weight: 600; line-height: 1.3; }
  .progress { display: flex; align-items: center; gap: 0.55rem; }
  .track { flex: 1; height: 4px; overflow: hidden; border-radius: 2px; background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .done { display: block; height: 100%; border-radius: 2px; background: var(--accent); }
  .pct { flex-shrink: 0; font-size: 0.72rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .play {
    flex-shrink: 0; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 50%;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .close { flex-shrink: 0; display: grid; place-items: center; width: 34px; padding: 0; border-radius: 14px; color: var(--muted); }
  .close:hover { color: var(--fg); }

  /* A phone: across the page, with larger text. */
  :global(html.mobile) .chip { max-width: none; }
  /* Narrow beside the buttons, so a long title gets a second line. */
  :global(html.mobile) .name {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; white-space: normal; font-size: 1rem;
  }
  :global(html.mobile) .eyebrow, :global(html.mobile) .pct { font-size: 0.78rem; }
  :global(html.mobile) .play { width: 42px; height: 42px; }
  :global(html.mobile) .close { width: 38px; }
</style>
