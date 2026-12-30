<script lang="ts">
  import { t, locale } from '../i18n'
  import type { Folder } from '../library/folders'
  import type { Book } from '../library/library'
  import { pins } from '../library/pins.svelte'
  import Dialog from '../ui/Dialog.svelte'
  import { planLibrary, type BookPlan, type Rule } from './rules'

  let {
    rules,
    books,
    folders,
    onRun,
    onClose,
  }: {
    rules: Rule[]
    books: Book[]
    folders: Folder[]
    onRun: (plans: BookPlan<Book>[]) => void | Promise<void>
    onClose: () => void
  } = $props()

  let onlyUnfiled = $state(false)
  let running = $state(false)

  const plans = $derived(planLibrary(books, rules, folders, pins.ids, 'manual', { onlyUnfiled, uiLocale: locale }))

  async function go() {
    if (!plans.length || running) return
    running = true
    try {
      await onRun(plans)
    } finally {
      running = false
    }
  }
</script>

<Dialog
  title={t('rules.previewTitle')}
  width={600}
  {onClose}
  action={{ label: plans.length ? t('rules.runCount', { n: plans.length }) : t('rules.runNow'), run: go, disabled: !plans.length || running }}
>
  <div class="wrap">
    <label class="opt">
      <input type="checkbox" bind:checked={onlyUnfiled} />
      <span>{t('rules.onlyUnfiled')}</span>
    </label>

    {#if plans.length}
      <p class="summary">{t('rules.wouldChange', { n: plans.length })}</p>
      <ul class="list">
        {#each plans as p (p.book.id)}
          <li>
            <div class="head">
              <span class="title">{p.book.title}</span>
              {#if p.book.author}<span class="author">{p.book.author}</span>{/if}
            </div>
            <div class="changes">
              {#if p.moveTo}<span class="pill">→ {p.moveTo.join(' / ')}</span>{/if}
              {#each p.addTags as tag (tag)}<span class="pill">+{tag}</span>{/each}
              {#each p.removeTags as tag (tag)}<span class="pill rm">-{tag}</span>{/each}
              {#if p.pin !== null}<span class="pill">{t(p.pin ? 'rules.pinOn' : 'rules.pinOff')}</span>{/if}
              {#if p.read !== null}<span class="pill">{t(p.read ? 'book.markRead' : 'book.markUnread')}</span>{/if}
              {#if p.sync !== null}<span class="pill">{t(p.sync ? 'rules.syncOn' : 'rules.syncOff')}</span>{/if}
            </div>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="empty">{t('rules.noChanges')}</p>
    {/if}
  </div>
</Dialog>

<style>
  .wrap { display: flex; flex-direction: column; gap: 0.75rem; }
  .opt { display: flex; align-items: center; gap: 0.55rem; font-size: 0.88rem; cursor: pointer; }
  .summary { margin: 0; font-size: 0.82rem; color: var(--muted); }
  .empty { margin: 1.5rem 0; text-align: center; color: var(--muted); font-size: 0.9rem; }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.45rem; max-height: 50vh; overflow-y: auto; }
  .list li {
    display: flex; flex-direction: column; gap: 0.3rem; padding: 0.6rem 0.75rem; border-radius: 12px; background: var(--fill);
  }
  .head { display: flex; align-items: baseline; gap: 0.45rem; min-width: 0; }
  .title { font-weight: 600; font-size: 0.88rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .author { font-size: 0.78rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .changes { display: flex; flex-wrap: wrap; gap: 0.3rem; }
  .pill {
    padding: 0.12rem 0.5rem; border-radius: 999px; font-size: 0.76rem;
    background: color-mix(in srgb, var(--accent) 13%, transparent); color: var(--accent);
  }
  .pill.rm { background: color-mix(in srgb, var(--danger) 12%, transparent); color: var(--danger); }
</style>
