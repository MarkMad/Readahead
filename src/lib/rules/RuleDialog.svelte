<script lang="ts">
  import { untrack } from 'svelte'
  import { t, locale } from '../i18n'
  import { flatten, folderPath, tagsOf, type Folder } from '../library/folders'
  import { SUPPORTED_EXTENSIONS, type Book } from '../library/library'
  import { pins } from '../library/pins.svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import PillSelect from '../ui/PillSelect.svelte'
  import {
    FOLDER_TOKENS,
    OPS_FOR_FIELD,
    RULE_FIELDS,
    planLibrary,
    type BookPlan,
    type Condition,
    type Rule,
    type RuleField,
    type RuleOp,
  } from './rules'

  let {
    rule,
    isNew = false,
    books,
    folders,
    onSave,
    onClose,
  }: {
    rule: Rule
    isNew?: boolean
    books: Book[]
    folders: Folder[]
    onSave: (rule: Rule, runNow: boolean) => void | Promise<void>
    onClose: () => void
  } = $props()

  const init = untrack(() => rule)
  let name = $state(init.name)
  let match = $state<'all' | 'any'>(init.match)
  let conditions = $state<Condition[]>(
    init.conditions.length
      ? init.conditions.map((c) => ({ ...c }))
      : [{ field: 'author', op: 'contains', value: '' }],
  )
  let folder = $state(init.actions.folder ?? '')
  let addTagsText = $state(init.actions.addTags.join(', '))
  let removeTagsText = $state(init.actions.removeTags.join(', '))
  let pin = $state<'keep' | 'on' | 'off'>(init.actions.pin === true ? 'on' : init.actions.pin === false ? 'off' : 'keep')
  let read = $state<'keep' | 'on' | 'off'>(init.actions.read === true ? 'on' : init.actions.read === false ? 'off' : 'keep')
  let sync = $state<'keep' | 'on' | 'off'>(init.actions.sync === true ? 'on' : init.actions.sync === false ? 'off' : 'keep')
  let folderInput = $state<HTMLInputElement>()
  let saving = $state(false)

  const fieldLabel = (f: RuleField) => t(`rules.field.${f}` as any)
  const opLabel = (op: RuleOp) => t(`rules.op.${op}` as any)
  const needsValue = (op: RuleOp) => op !== 'isEmpty' && op !== 'isNotEmpty'

  const fieldOptions = RULE_FIELDS.map((id) => ({ id, label: fieldLabel(id) }))
  const opOptions = (field: RuleField) => OPS_FOR_FIELD[field].map((id) => ({ id, label: opLabel(id) }))
  const statusOptions = [
    { id: 'new', label: t('rules.status.new') },
    { id: 'reading', label: t('rules.status.reading') },
    { id: 'finished', label: t('rules.status.finished') },
  ] as const
  const pinOptions = [
    { id: 'keep' as const, label: t('rules.noChange') },
    { id: 'on' as const, label: t('rules.pinOn') },
    { id: 'off' as const, label: t('rules.pinOff') },
  ]
  const readOptions = [
    { id: 'keep' as const, label: t('rules.noChange') },
    { id: 'on' as const, label: t('book.markRead') },
    { id: 'off' as const, label: t('book.markUnread') },
  ]
  const syncOptions = [
    { id: 'keep' as const, label: t('rules.noChange') },
    { id: 'on' as const, label: t('rules.syncOn') },
    { id: 'off' as const, label: t('rules.syncOff') },
  ]

  const parseTags = (raw: string) =>
    raw
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)

  const folderPaths = $derived(
    flatten(folders).map(({ folder: f }) => folderPath(folders, f.id).map((x) => x.name).join(' / ')),
  )
  const knownTags = $derived(tagsOf(books))
  const knownGenres = $derived([...new Set(books.flatMap((b) => b.details.genres ?? []))].sort((a, b) => a.localeCompare(b)))

  const draft = $derived<Rule>({
    id: init.id,
    name: name.trim() || autoName(),
    enabled: init.enabled,
    match,
    conditions: conditions.map((c) => ({ ...c, value: needsValue(c.op) ? c.value.trim() : '' })),
    actions: {
      folder: folder.trim() || null,
      addTags: parseTags(addTagsText),
      removeTags: parseTags(removeTagsText),
      pin: pin === 'on' ? true : pin === 'off' ? false : null,
      read: read === 'on' ? true : read === 'off' ? false : null,
      sync: sync === 'on' ? true : sync === 'off' ? false : null,
    },
  })

  function autoName(): string {
    const first = conditions[0]
    if (!first) return t('rules.newRule')
    const val = needsValue(first.op) ? first.value.trim() : opLabel(first.op)
    return val ? `${fieldLabel(first.field)}: ${val}` : fieldLabel(first.field)
  }

  const hasAction = $derived(
    !!draft.actions.folder ||
      draft.actions.addTags.length > 0 ||
      draft.actions.removeTags.length > 0 ||
      draft.actions.pin !== null ||
      draft.actions.read !== null ||
      draft.actions.sync !== null,
  )
  const validConditions = $derived(
    conditions.length > 0 && conditions.every((c) => !needsValue(c.op) || c.value.trim().length > 0),
  )
  const canSave = $derived(!saving && validConditions && hasAction)

  const preview = $derived<BookPlan<Book>[]>(
    validConditions && hasAction
      ? planLibrary(books, [{ ...draft, enabled: true }], folders, pins.ids, 'manual', { uiLocale: locale })
      : [],
  )

  function setField(index: number, field: RuleField) {
    const ops = OPS_FOR_FIELD[field]
    const current = conditions[index]!
    const op = ops.includes(current.op) ? current.op : ops[0]!
    const value = field === 'status' ? 'finished' : current.field === 'status' ? '' : current.value
    conditions[index] = { field, op, value }
  }

  function addCondition() {
    conditions = [...conditions, { field: 'author', op: 'contains', value: '' }]
  }

  function removeCondition(index: number) {
    if (conditions.length <= 1) return
    conditions = conditions.filter((_, i) => i !== index)
  }

  function insertToken(token: string) {
    const sep = folder.trim() && !folder.trimEnd().endsWith('/') ? ' / ' : ''
    folder = `${folder.trimEnd()}${sep}${token}`
    folderInput?.focus()
  }

  async function submit(runNow: boolean) {
    if (!canSave) return
    saving = true
    try {
      await onSave(draft, runNow)
    } finally {
      saving = false
    }
  }

  function placeholderFor(c: Condition): string {
    if (c.field === 'format') return c.op === 'in' ? 'cbz, cbr, cb7' : 'epub'
    if (c.field === 'language') return c.op === 'in' ? 'en, ru' : 'ru'
    if (c.field === 'year') return '2020'
    if (c.field === 'folder') return 'Fantasy / Discworld'
    return ''
  }

  function listIdFor(field: RuleField): string | undefined {
    if (field === 'format') return 'rule-formats'
    if (field === 'folder') return 'rule-folders'
    if (field === 'tag') return 'rule-tags'
    if (field === 'genre') return 'rule-genres'
    return undefined
  }
</script>

<datalist id="rule-formats">
  {#each SUPPORTED_EXTENSIONS as ext (ext)}<option value={ext}></option>{/each}
</datalist>
<datalist id="rule-folders">
  {#each folderPaths as p (p)}<option value={p}></option>{/each}
</datalist>
<datalist id="rule-tags">
  {#each knownTags as tag (tag)}<option value={tag}></option>{/each}
</datalist>
<datalist id="rule-genres">
  {#each knownGenres as g (g)}<option value={g}></option>{/each}
</datalist>

<Dialog
  title={isNew ? t('rules.newRule') : t('rules.editRule')}
  width={620}
  {onClose}
  action={{ label: t('ui.save'), run: () => submit(false), disabled: !canSave }}
>
  <div class="form">
    <label class="field">
      <span class="label">{t('rules.name')}</span>
      <input class="filled" type="text" bind:value={name} placeholder={autoName()} maxlength="80" />
    </label>

    <div class="group">
      <div class="group-head">
        <span class="label">{t('rules.when')}</span>
        {#if conditions.length > 1}
          <div class="seg" role="group" aria-label={t('rules.matchLabel')}>
            <button type="button" class:active={match === 'all'} onclick={() => (match = 'all')}>{t('rules.matchAll')}</button>
            <button type="button" class:active={match === 'any'} onclick={() => (match = 'any')}>{t('rules.matchAny')}</button>
          </div>
        {/if}
      </div>

      <div class="conds">
        {#each conditions as c, i (i)}
          <div class="cond">
            <span class="dd">
              <PillSelect value={c.field} options={fieldOptions} label={t('rules.fieldLabel')} onchange={(f) => setField(i, f)} />
            </span>
            <span class="dd">
              <PillSelect bind:value={c.op} options={opOptions(c.field)} label={t('rules.opLabel')} />
            </span>
            {#if needsValue(c.op)}
              {#if c.field === 'status' && c.op !== 'in'}
                <span class="dd val">
                  <PillSelect bind:value={c.value} options={statusOptions} label={t('rules.valueLabel')} wide />
                </span>
              {:else}
                <input
                  class="filled val"
                  type="text"
                  bind:value={c.value}
                  placeholder={placeholderFor(c)}
                  list={listIdFor(c.field)}
                  aria-label={t('rules.valueLabel')}
                />
              {/if}
            {/if}
            {#if conditions.length > 1}
              <button type="button" class="icon" aria-label={t('rules.removeCondition')} onclick={() => removeCondition(i)}>
                <Icon name="close" size={14} />
              </button>
            {/if}
          </div>
        {/each}
      </div>
      <button type="button" class="add-row" onclick={addCondition}>
        <Icon name="plus" size={14} /> {t('rules.addCondition')}
      </button>
    </div>

    <div class="group">
      <span class="label">{t('rules.then')}</span>

      <label class="field">
        <span class="sub">{t('rules.actionFolder')}</span>
        <input
          bind:this={folderInput}
          class="filled"
          type="text"
          bind:value={folder}
          list="rule-folders"
          placeholder="Fantasy / Discworld"
        />
      </label>
      <div class="tokens">
        <span class="hint">{t('rules.tokensHint')}</span>
        {#each FOLDER_TOKENS as tok (tok)}
          <button type="button" class="tok" onclick={() => insertToken(tok)}>{tok}</button>
        {/each}
      </div>

      <div class="pair">
        <label class="field">
          <span class="sub">{t('rules.actionAddTags')}</span>
          <input class="filled" type="text" bind:value={addTagsText} list="rule-tags" placeholder="sci-fi, classic" />
        </label>
        <label class="field">
          <span class="sub">{t('rules.actionRemoveTags')}</span>
          <input class="filled" type="text" bind:value={removeTagsText} list="rule-tags" placeholder="inbox" />
        </label>
      </div>

      <div class="trio">
        <div class="field">
          <span class="sub">{t('rules.actionPin')}</span>
          <span class="dd full"><PillSelect bind:value={pin} options={pinOptions} label={t('rules.actionPin')} wide up /></span>
        </div>
        <div class="field">
          <span class="sub">{t('rules.actionRead')}</span>
          <span class="dd full"><PillSelect bind:value={read} options={readOptions} label={t('rules.actionRead')} wide up /></span>
        </div>
        <div class="field">
          <span class="sub">{t('rules.actionSync')}</span>
          <span class="dd full"><PillSelect bind:value={sync} options={syncOptions} label={t('rules.actionSync')} wide up /></span>
        </div>
      </div>
    </div>

    {#if validConditions && hasAction}
      <div class="preview">
        <div class="preview-head">
          <span>{preview.length ? t('rules.wouldChange', { n: preview.length }) : t('rules.noMatches')}</span>
          {#if preview.length}
            <button type="button" class="run-btn" disabled={saving} onclick={() => submit(true)}>
              <Icon name="play" size={13} /> {t('rules.saveAndRun')}
            </button>
          {/if}
        </div>
        {#if preview.length}
          <ul>
            {#each preview.slice(0, 6) as p (p.book.id)}
              <li>
                <span class="book-title">{p.book.title}</span>
                <span class="changes">
                  {#if p.moveTo}<span class="pill">→ {p.moveTo.join(' / ')}</span>{/if}
                  {#each p.addTags as tag (tag)}<span class="pill">+{tag}</span>{/each}
                  {#each p.removeTags as tag (tag)}<span class="pill">-{tag}</span>{/each}
                  {#if p.pin !== null}<span class="pill">{t(p.pin ? 'rules.pinOn' : 'rules.pinOff')}</span>{/if}
                  {#if p.read !== null}<span class="pill">{t(p.read ? 'book.markRead' : 'book.markUnread')}</span>{/if}
                  {#if p.sync !== null}<span class="pill">{t(p.sync ? 'rules.syncOn' : 'rules.syncOff')}</span>{/if}
                </span>
              </li>
            {/each}
          </ul>
          {#if preview.length > 6}<p class="more">{t('rules.andMore', { n: preview.length - 6 })}</p>{/if}
        {/if}
      </div>
    {/if}
  </div>
</Dialog>

<style>
  .form { display: flex; flex-direction: column; gap: 1rem; }
  .group { display: flex; flex-direction: column; gap: 0.55rem; padding: 0.8rem; border-radius: 14px; background: var(--fill); }
  .group-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; }
  .label { font-size: 0.8rem; font-weight: 650; color: var(--muted); }
  .sub { font-size: 0.76rem; color: var(--muted); }
  .field { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; flex: 1; }
  .seg { display: inline-flex; padding: 2px; border-radius: 999px; background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .seg button {
    padding: 0.25rem 0.65rem; border: none; border-radius: 999px; font-size: 0.78rem; color: var(--muted); background: transparent;
  }
  .seg button.active { background: var(--bg); color: var(--fg); font-weight: 600; box-shadow: 0 1px 3px rgb(0 0 0 / 0.14); }

  .conds { display: flex; flex-direction: column; gap: 0.45rem; }
  .cond { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
  .dd {
    display: flex; align-items: center; min-width: 0; border-radius: 10px; background: var(--bg);
    border: 1px solid color-mix(in srgb, var(--fg) 12%, transparent);
  }
  .dd.full { width: 100%; }
  .dd :global(.value) { height: 34px; border-radius: 9px; font-weight: 500; }
  .cond .val { flex: 1; min-width: 130px; }
  .icon {
    display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: none; border-radius: 8px;
    color: var(--muted); background: transparent;
  }
  .icon:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
  .add-row {
    align-self: flex-start; display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.35rem 0.7rem; border: none;
    border-radius: 999px; font-size: 0.82rem; font-weight: 550; color: var(--accent);
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  .add-row:hover { background: color-mix(in srgb, var(--accent) 16%, transparent); }

  .tokens { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem; }
  .hint { font-size: 0.75rem; color: var(--muted); margin-right: 0.2rem; }
  .tok {
    padding: 0.15rem 0.45rem; border: none; border-radius: 6px; font-size: 0.75rem; font-family: ui-monospace, monospace;
    color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  .tok:hover { background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }

  .pair, .trio { display: grid; gap: 0.55rem; }
  .pair { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
  .trio { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }

  .preview { padding: 0.75rem; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--fg) 10%, transparent); }
  .preview-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; font-size: 0.82rem; color: var(--muted); }
  .run-btn {
    display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.3rem 0.7rem; border: none; border-radius: 999px;
    font-size: 0.8rem; font-weight: 600; color: #fff; background: var(--accent);
  }
  .preview ul { list-style: none; margin: 0.55rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.35rem; }
  .preview li { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; font-size: 0.82rem; }
  .book-title { font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .changes { display: flex; flex-wrap: wrap; gap: 0.25rem; justify-content: flex-end; flex-shrink: 0; }
  .pill {
    padding: 0.1rem 0.45rem; border-radius: 999px; font-size: 0.74rem;
    background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent);
  }
  .more { margin: 0.4rem 0 0; font-size: 0.76rem; color: var(--muted); }
</style>
