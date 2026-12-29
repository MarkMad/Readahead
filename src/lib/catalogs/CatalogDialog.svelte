<script lang="ts">
  import { t } from '../i18n'
  import { untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Reveal from '../ui/Reveal.svelte'
  import { saveCatalog, splitAddress, type Catalog } from './catalogs.svelte'

  let {
    editing,
    signingIn = false,
    onDone,
  }: {
    editing?: Catalog
    /** Opened because the catalog asked for a name and password. */
    signingIn?: boolean
    /** With the catalog's address once it is saved. */
    onDone: (saved?: string) => void
  } = $props()

  const before = untrack(() => (editing ? splitAddress(editing.url).url : ''))
  let url = $state(before)
  let user = $state(untrack(() => editing?.user ?? ''))
  let password = $state('')
  let name = $state(untrack(() => editing?.name ?? ''))
  let error = $state('')

  /** The password there is, which stays unless one is typed. For another name or address it has to be typed again. */
  const kept = $derived(!!editing?.user && user.trim() === editing.user && url.trim() === before)

  async function add() {
    try {
      onDone(await saveCatalog(name, url, { user: user.trim(), password: password || (kept ? null : '') }, editing))
    } catch (e) {
      // `new URL` throws a TypeError whose message means nothing to a reader.
      error = e instanceof TypeError ? t('cat.notWeb') : e instanceof Error ? e.message : String(e)
    }
  }
</script>

<Dialog
  title={signingIn ? t('cat.signIn') : editing ? t('cat.editTitle') : t('cat.addTitle')}
  compact
  width={400}
  onClose={() => onDone()}
  action={{ label: signingIn ? t('cat.signIn') : editing ? t('ui.save') : t('cat.add'), run: add }}
>
  <form class="fields" onsubmit={(e) => (e.preventDefault(), add())}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="filled" type="text" inputmode="url" autocapitalize="off" spellcheck="false" bind:value={url} oninput={() => (error = '')} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder={t('cat.address')} aria-label={t('cat.address')} autofocus={!editing} />
    {#if /^\s*http:\/\//i.test(url) && user.trim()}<p class="note">{t('sync.http')}</p>{/if}
    <input class="filled" type="text" bind:value={name} maxlength="60" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder={t('cat.nameOptional')} aria-label={t('cat.name')} />
    <!-- svelte-ignore a11y_autofocus -->
    <input class="filled" type="text" autocapitalize="off" spellcheck="false" autocomplete="off" bind:value={user} oninput={() => (error = '')} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder={t('cat.userOptional')} aria-label={t('sync.user')} autofocus={signingIn && !editing?.user} />
    {#if user.trim()}
      <Reveal>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="filled" type="password" autocomplete="off" bind:value={password} oninput={() => (error = '')} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder={kept ? t('cat.passwordKept') : t('sync.password')} aria-label={t('sync.password')} autofocus={signingIn && !!editing?.user} />
      </Reveal>
    {/if}
  </form>
  {#if error}<p role="alert">{error}</p>{/if}
</Dialog>

<style>
  .fields { display: flex; flex-direction: column; gap: 0.65rem; }
  p { margin: 0; padding-left: 0.2rem; font-size: 0.82rem; color: var(--danger); }
  p.note { color: var(--muted); }
</style>
