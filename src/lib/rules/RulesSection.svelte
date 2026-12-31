<script lang="ts">
  import { onMount } from 'svelte'
  import { t, locale } from '../i18n'
  import { listFolders, type Folder } from '../library/folders'
  import { listBooks, type Book } from '../library/library'
  import { pins } from '../library/pins.svelte'
  import Icon from '../ui/Icon.svelte'
  import RuleDialog from './RuleDialog.svelte'
  import RulePreviewDialog from './RulePreviewDialog.svelte'
  import { emptyActions, newRuleId, planLibrary, type BookPlan, type Rule } from './rules'
  import { applyPlans, loadRules, rulesState, saveRulesList } from './rulesStore.svelte'

  let books = $state<Book[]>([])
  let folders = $state<Folder[]>([])
  let editing = $state<{ rule: Rule; isNew: boolean } | null>(null)
  let previewOpen = $state(false)
  let status = $state('')
  let undoFn = $state<(() => Promise<void>) | null>(null)
  let busy = $state(false)

  async function refresh() {
    ;[books, folders] = await Promise.all([listBooks(), listFolders(), loadRules()])
  }

  onMount(() => {
    void refresh()
  })

  const enabledRules = $derived(rulesState.list.filter((r) => r.enabled))

  function matchCount(rule: Rule): number {
    return planLibrary(books, [{ ...rule, enabled: true }], folders, pins.ids, 'manual', { uiLocale: locale }).length
  }

  function describe(rule: Rule): string {
    const conds = rule.conditions
      .map((c) => {
        const f = t(`rules.field.${c.field}` as any)
        const op = t(`rules.op.${c.op}` as any)
        if (c.op === 'isEmpty' || c.op === 'isNotEmpty') return `${f} ${op}`
        const val = c.field === 'status' && c.op !== 'in' ? t(`rules.status.${c.value}` as any) : c.value
        return `${f} ${op} ${val}`
      })
      .join(rule.match === 'any' ? ` ${t('rules.or')} ` : ` ${t('rules.and')} `)
    const acts: string[] = []
    if (rule.actions.folder) acts.push(`→ ${rule.actions.folder}`)
    if (rule.actions.addTags.length) acts.push(rule.actions.addTags.map((x) => `+${x}`).join(', '))
    if (rule.actions.removeTags.length) acts.push(rule.actions.removeTags.map((x) => `-${x}`).join(', '))
    if (rule.actions.pin !== null) acts.push(t(rule.actions.pin ? 'rules.pinOn' : 'rules.pinOff'))
    if (rule.actions.read !== null) acts.push(t(rule.actions.read ? 'book.markRead' : 'book.markUnread'))
    if (rule.actions.sync !== null) acts.push(t(rule.actions.sync ? 'rules.syncOn' : 'rules.syncOff'))
    return `${conds}  ·  ${acts.join(', ')}`
  }

  function startNew() {
    editing = {
      isNew: true,
      rule: {
        id: newRuleId(),
        name: '',
        enabled: true,
        match: 'all',
        conditions: [{ field: 'author', op: 'contains', value: '' }],
        actions: emptyActions(),
      },
    }
  }

  function starter(kind: 'comics' | 'author' | 'finished') {
    const rule: Rule =
      kind === 'comics'
        ? {
            id: newRuleId(),
            name: t('rules.exampleComics'),
            enabled: true,
            match: 'all',
            conditions: [{ field: 'format', op: 'in', value: 'cbz, cbr, cb7' }],
            actions: { ...emptyActions(), folder: t('rules.exampleComicsFolder') },
          }
        : kind === 'author'
          ? {
              id: newRuleId(),
              name: t('rules.exampleAuthor'),
              enabled: true,
              match: 'all',
              conditions: [{ field: 'author', op: 'isNotEmpty', value: '' }],
              actions: { ...emptyActions(), folder: '{author}/{series}' },
            }
          : {
              id: newRuleId(),
              name: t('rules.exampleFinished'),
              enabled: true,
              match: 'all',
              conditions: [{ field: 'status', op: 'equals', value: 'finished' }],
              actions: { ...emptyActions(), folder: t('rules.exampleReadFolder') },
            }
    editing = { isNew: true, rule }
  }

  async function saveRule(rule: Rule, runNow: boolean) {
    const idx = rulesState.list.findIndex((r) => r.id === rule.id)
    const next = idx >= 0 ? rulesState.list.map((r, i) => (i === idx ? rule : r)) : [...rulesState.list, rule]
    await saveRulesList(next)
    editing = null
    if (runNow) {
      const plans = planLibrary(books, [rule], folders, pins.ids, 'manual', { uiLocale: locale })
      await execute(plans)
    }
  }

  async function toggleEnabled(rule: Rule) {
    await saveRulesList(rulesState.list.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r)))
  }

  async function moveRule(index: number, delta: -1 | 1) {
    const to = index + delta
    if (to < 0 || to >= rulesState.list.length) return
    const next = [...rulesState.list]
    ;[next[index], next[to]] = [next[to]!, next[index]!]
    await saveRulesList(next)
  }

  async function deleteRule(id: string) {
    await saveRulesList(rulesState.list.filter((r) => r.id !== id))
  }

  async function execute(plans: BookPlan<Book>[]) {
    previewOpen = false
    if (!plans.length) return
    busy = true
    try {
      const res = await applyPlans(plans, books, folders)
      undoFn = res.undo
      status = t('rules.ran', { n: res.changed })
      await refresh()
    } finally {
      busy = false
    }
  }

  async function doUndo() {
    if (!undoFn || busy) return
    busy = true
    const fn = undoFn
    undoFn = null
    try {
      await fn()
      status = t('home.undone')
      await refresh()
    } finally {
      busy = false
    }
  }
</script>

<section>
  <h3>{t('rules.title')}</h3>
  <p class="about">{t('rules.about')}</p>

  {#if rulesState.list.length}
    <ul class="rules">
      {#each rulesState.list as rule, i (rule.id)}
        <li class:off={!rule.enabled}>
          <div class="order">
            <button type="button" class="mini" disabled={i === 0} aria-label={t('rules.moveUp')} onclick={() => moveRule(i, -1)}>↑</button>
            <button type="button" class="mini" disabled={i === rulesState.list.length - 1} aria-label={t('rules.moveDown')} onclick={() => moveRule(i, 1)}>↓</button>
          </div>
          <button type="button" class="info" onclick={() => (editing = { rule, isNew: false })}>
            <span class="name">{rule.name}</span>
            <span class="desc">{describe(rule)}</span>
            {#if books.length}
              {@const n = matchCount(rule)}
              {#if n}<span class="count">{t('rules.wouldChange', { n })}</span>{/if}
            {/if}
          </button>
          <div class="btns">
            <input
              type="checkbox"
              class="toggle"
              checked={rule.enabled}
              aria-label={rule.name}
              onchange={() => toggleEnabled(rule)}
            />
            <button type="button" class="mini" aria-label={t('rules.editRule')} onclick={() => (editing = { rule, isNew: false })}>
              <Icon name="pencil" size={14} />
            </button>
            <button type="button" class="mini danger" aria-label={t('rules.deleteRule')} onclick={() => deleteRule(rule.id)}>
              <Icon name="trash" size={14} />
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <div class="starters">
      <span class="hint">{t('rules.examples')}</span>
      <button type="button" class="chip" onclick={() => starter('comics')}>{t('rules.exampleComics')}</button>
      <button type="button" class="chip" onclick={() => starter('author')}>{t('rules.exampleAuthor')}</button>
      <button type="button" class="chip" onclick={() => starter('finished')}>{t('rules.exampleFinished')}</button>
    </div>
  {/if}

  <div class="actions">
    <button type="button" class="primary" onclick={startNew}><Icon name="plus" size={16} />{t('rules.add')}</button>
    {#if enabledRules.length}
      <button type="button" disabled={busy} onclick={() => (previewOpen = true)}><Icon name="play" size={15} />{t('rules.runLibrary')}</button>
    {/if}
  </div>

  {#if status}
    <div class="status" role="status">
      <span>{status}</span>
      {#if undoFn}
        <button type="button" class="undo" disabled={busy} onclick={doUndo}><Icon name="undo" size={14} /> {t('home.undo')}</button>
      {/if}
    </div>
  {/if}
</section>

{#if editing}
  <RuleDialog
    rule={editing.rule}
    isNew={editing.isNew}
    {books}
    {folders}
    onSave={saveRule}
    onClose={() => (editing = null)}
  />
{/if}

{#if previewOpen}
  <RulePreviewDialog
    rules={enabledRules}
    {books}
    {folders}
    onRun={execute}
    onClose={() => (previewOpen = false)}
  />
{/if}

<style>
  .about { margin: 0 0 0.8rem; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
  :global(html.mobile) .about { font-size: 0.9rem; }

  .rules { list-style: none; margin: 0 0 0.8rem; padding: 0; display: flex; flex-direction: column; gap: 0.45rem; }
  .rules li {
    display: flex; align-items: center; gap: 0.5rem; padding: 0.55rem 0.65rem; border-radius: 12px;
    background: color-mix(in srgb, var(--fg) 5%, transparent);
  }
  .rules li.off { opacity: 0.55; }
  .order { display: flex; flex-direction: column; gap: 2px; }
  .info {
    flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.15rem; padding: 0; border: none;
    background: none; text-align: left; color: var(--fg);
  }
  .name { font-weight: 600; font-size: 0.88rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .desc { font-size: 0.76rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .count { font-size: 0.72rem; color: var(--accent); font-weight: 550; }
  .btns { display: flex; align-items: center; gap: 0.3rem; flex-shrink: 0; }
  .mini {
    display: grid; place-items: center; width: 28px; height: 24px; padding: 0; border: none; border-radius: 7px;
    background: transparent; color: var(--muted); font-size: 0.8rem;
  }
  .mini:hover:not(:disabled) { color: var(--fg); background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .mini.danger:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .mini:disabled { opacity: 0.3; cursor: default; }
  .toggle { width: 16px; height: 16px; accent-color: var(--accent); cursor: pointer; }

  .starters { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; margin-bottom: 0.8rem; }
  .hint { font-size: 0.76rem; color: var(--muted); }
  .chip {
    padding: 0.3rem 0.65rem; border: none; border-radius: 999px; font-size: 0.8rem;
    background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg);
  }
  .chip:hover { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }

  .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .actions button {
    flex: 1; display: flex; align-items: center; justify-content: center; gap: 0.45rem; padding: 0.55rem 1rem; border: none; border-radius: 999px;
    font-size: 0.9rem; font-weight: 550; white-space: nowrap; background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  .actions button:hover:not(:disabled, .primary) { background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .actions button:disabled { opacity: 0.5; cursor: default; }
  .actions .primary { color: #fff; background: var(--accent); }

  .status {
    display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.7rem; padding: 0.5rem 0.75rem;
    border-radius: 10px; font-size: 0.82rem; background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  .undo {
    display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.25rem 0.6rem; border: none; border-radius: 999px;
    font-size: 0.8rem; font-weight: 600; color: var(--accent); background: var(--bg);
  }
</style>
