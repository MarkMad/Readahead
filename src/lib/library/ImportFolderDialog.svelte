<script lang="ts">
  import { untrack } from 'svelte'
  import { t, locale } from '../i18n'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { MAX_DEPTH } from './folders'
  import { chosen, kindsIn, leftOut, outline, tooDeep, type FoundFolder, type Kind, type Options, type Structure } from './importFolder'
  import type { Watched } from './watchedFolders.svelte'

  // What was found in a folder: which kinds of files to import, and what becomes of its folders.
  let {
    folder,
    again,
    levels,
    into,
    canWatch,
    onImport,
    onForget,
    onClose,
  }: {
    /** With only the new files in it, when it is checked again. */
    folder: FoundFolder
    /** The folder is remembered, and this is a check for new books in it. */
    again?: Watched
    /** How many levels of folders fit below where the books go. */
    levels: number
    /** The name of the library folder they go in; none at the top. */
    into?: string
    /** It can be opened again later. */
    canWatch: boolean
    onImport: (options: Options, watch: boolean) => void
    onForget: () => void
    onClose: () => void
  } = $props()

  /** What was chosen for the last folder is where the next one starts. */
  const LAST = 'rh.importFolderAs'
  const start = untrack((): Options => {
    if (again) return { ...again.options, without: [...again.options.without] }
    const [structure, wrap] = (localStorage.getItem(LAST) ?? '').split(' ')
    return { structure: structure === 'top' || structure === 'flat' ? structure : 'keep', wrap: wrap === 'wrap', without: leftOut(folder.files) }
  })
  let structure = $state<Structure>(start.structure)
  let wrap = $state(start.wrap)
  let without = $state<Kind[]>(start.without)
  let watch = $state(true)

  const options = $derived<Options>({ structure, wrap: wrap && !!folder.name, without })
  const kinds = $derived(kindsIn(folder.files))
  const files = $derived(chosen(folder.files, options))
  const hasFolders = $derived(folder.files.some((f) => f.dirs.length))
  const nested = $derived(folder.files.some((f) => f.dirs.length > 1))
  const plan = $derived(outline(files, folder, options, levels))
  /** Folders listed in the picture of what there will be. */
  const LISTED = 7
  const listed = $derived(plan.folders.length > LISTED + 1 ? plan.folders.slice(0, LISTED) : plan.folders)

  const NAMES: Record<Kind, string> = {
    epub: 'EPUB', kindle: 'Kindle', fb2: 'FB2', pdf: 'PDF', djvu: 'DjVu',
    comics: t('folder.comics'), text: t('folder.text'), office: t('folder.office'),
  }
  const STRUCTURES = $derived<{ id: Structure; label: string; about: string }[]>([
    { id: 'keep', label: t('folder.keep'), about: t('folder.keepAbout') },
    ...(nested ? [{ id: 'top' as const, label: t('folder.top'), about: t('folder.topAbout') }] : []),
    { id: 'flat', label: t('folder.flat'), about: t('folder.flatAbout') },
  ])
  // Remembered from a folder that had more to it.
  const shownAs = $derived(structure === 'top' && !nested ? 'keep' : structure)

  const size = $derived.by(() => {
    const mb = files.reduce((sum, f) => sum + f.size, 0) / 1e6
    const [n, unit] = mb >= 1000 ? [mb / 1000, 'gigabyte'] : [mb, 'megabyte']
    return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: n < 10 ? 1 : 0 }).format(n)
  })

  function run() {
    localStorage.setItem(LAST, `${structure}${wrap ? ' wrap' : ''}`)
    onImport(options, canWatch && watch)
  }
</script>

<Dialog
  title={again ? t('folder.new') : t('folder.title')}
  width={480}
  {onClose}
  action={{ label: files.length ? t('folder.import', { n: files.length }) : t('folder.importNone'), run, disabled: !files.length }}
>
  <div class="folder">
    <div class="head">
      <span class="ic"><Icon name="folder" size={22} /></span>
      <div class="words">
        <strong>{folder.name || t('folder.several')}</strong>
        <small>{files.length ? `${t('lib.books', { n: files.length })} · ${size}` : folder.files.length ? t('folder.pick') : t('folder.nothingNew')}</small>
      </div>
    </div>

    {#if folder.files.length}
      {#if folder.more}<p class="quiet">{t('folder.tooMany', { n: folder.files.length })}</p>{/if}

      {#if kinds.length > 1}
        <h4>{t('folder.types')}</h4>
        <div class="kinds">
          {#each kinds as { kind, count } (kind)}
            {@const on = !without.includes(kind)}
            <button
              role="checkbox"
              aria-checked={on}
              class:on
              onclick={() => (without = on ? [...without, kind] : without.filter((k) => k !== kind))}
            >
              {#if on}<Icon name="check" size={13} />{/if}{NAMES[kind]} <span>{count}</span>
            </button>
          {/each}
        </div>
      {/if}

      {#if hasFolders && levels}
        <h4>{t('folder.folders')}</h4>
        <div class="structures" role="radiogroup" aria-label={t('folder.folders')}>
          {#each STRUCTURES as s (s.id)}
            <button role="radio" aria-checked={shownAs === s.id} class:on={shownAs === s.id} onclick={() => (structure = s.id)}>
              <span class="dot"></span>
              <span class="words"><span>{s.label}</span><small>{s.about}</small></span>
            </button>
          {/each}
        </div>
      {/if}
      {#if folder.name && levels}
        <label class="switch">
          <span>{t('folder.wrap', { name: folder.name })}</span>
          <input type="checkbox" role="switch" bind:checked={wrap} />
        </label>
      {/if}

      {#if plan.folders.length}
        <div class="plan" role="group" aria-label={t('folder.plan')}>
          {#each listed as f, i (i)}
            <div style:padding-left="{f.depth * 1.15}rem"><Icon name="folder" size={14} /><span>{f.name}</span>{#if f.count}<small>{f.count}</small>{/if}</div>
          {/each}
          {#if listed.length < plan.folders.length}<p class="quiet">{t('folder.moreFolders', { n: plan.folders.length - listed.length })}</p>{/if}
          {#if plan.loose}<p class="quiet">{t('folder.loose', { books: t('lib.books', { n: plan.loose }) })}</p>{/if}
        </div>
        {#if tooDeep(files, folder, options, levels)}<p class="quiet">{t('folder.deep', { n: MAX_DEPTH })}</p>{/if}
      {/if}
      {#if into}<p class="quiet">{t('folder.into', { name: into })}</p>{/if}

      {#if canWatch && !again}
        <label class="switch">
          <span>{t('folder.watch')}<small>{t('folder.watchAbout')}</small></span>
          <input type="checkbox" role="switch" bind:checked={watch} />
        </label>
      {/if}
      <p class="quiet">{t('folder.copies')}</p>
    {/if}
    {#if again}<button class="forget" onclick={onForget}>{t('folder.forget')}</button>{/if}
  </div>
</Dialog>

<style>
  .folder { display: flex; flex-direction: column; gap: 0.55rem; }
  .head { display: flex; align-items: center; gap: 0.75rem; }
  .head .ic { display: grid; place-items: center; flex: none; width: 40px; height: 40px; border-radius: 10px; color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
  .head strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .words { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
  small { color: var(--muted); font-size: 0.82rem; line-height: 1.35; }
  h4 { margin: 0.6rem 0 0.1rem; font-size: 0.78rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); }
  .kinds { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .kinds button {
    display: inline-flex; align-items: center; gap: 0.35rem; height: 32px; padding: 0 0.75rem; font-size: 0.88rem; color: var(--muted);
    border: 1px solid color-mix(in srgb, var(--fg) 14%, transparent); border-radius: 999px; background: none;
  }
  .kinds button.on { color: var(--fg); border-color: transparent; background: color-mix(in srgb, var(--accent) 16%, transparent); }
  .kinds span { color: var(--muted); font-size: 0.8rem; font-variant-numeric: tabular-nums; }
  .structures { display: flex; flex-direction: column; }
  .structures button {
    display: flex; align-items: flex-start; gap: 0.7rem; width: 100%; height: auto; padding: 0.45rem 0; text-align: left; font-size: 0.95rem;
    border: none; border-radius: 0; background: none; color: var(--fg);
  }
  .dot { flex: none; width: 18px; height: 18px; margin-top: 0.1rem; border: 2px solid color-mix(in srgb, var(--fg) 35%, transparent); border-radius: 50%; }
  .on .dot { border: 5.5px solid var(--accent); }
  .plan { display: flex; flex-direction: column; gap: 0.35rem; padding: 0.7rem 0.8rem; border-radius: 10px; font-size: 0.88rem; background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .plan div { display: flex; align-items: center; gap: 0.45rem; min-width: 0; }
  .plan div :global(svg) { flex: none; color: var(--muted); }
  .plan div span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .plan small { font-variant-numeric: tabular-nums; }
  .switch { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.25rem 0; font-size: 0.95rem; cursor: pointer; }
  .switch > span { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; overflow-wrap: anywhere; }
  .quiet { margin: 0; color: var(--muted); font-size: 0.85rem; line-height: 1.4; }
  .forget { align-self: flex-start; padding: 0.35rem 0; border: none; background: none; font-size: 0.88rem; color: var(--accent); }
</style>
