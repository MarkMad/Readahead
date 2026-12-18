<script lang="ts">
  import { t } from '../i18n'
  import { open } from '@tauri-apps/plugin-dialog'
  import {
    sync,
    syncNow,
    connectFolder,
    connectGoogleDrive,
    cancelSignIn,
    disconnectSync,
    setSyncPaused,
    loadSyncStatus,
    restoreExcluded,
    ago,
  } from './sync.svelte'
  import { onMount } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import { isWeb } from '../platform/platform'

  let choosing = $state<'own' | null>(null)
  let clientId = $state('')
  let clientSecret = $state('')
  /** Waiting for Google in the browser. */
  const signingIn = $derived(sync.signInUntil !== null)
  /** Ticks every second while signing in, for the time left on the button ("2:41"). */
  let now = $state(Date.now())
  $effect(() => {
    if (!sync.signInUntil) return
    now = Date.now()
    const tick = setInterval(() => (now = Date.now()), 1000)
    return () => clearInterval(tick)
  })
  const timeLeft = $derived.by(() => {
    const s = Math.max(0, Math.ceil(((sync.signInUntil ?? 0) - now) / 1000))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  })

  onMount(() => {
    loadSyncStatus().catch(() => {})
  })

  const st = $derived(sync.status)
  const label = $derived(st?.provider === 'gdrive' ? 'Google Drive' : st?.provider === 'folder' ? t('sync.folder') : '')

  async function pickFolder() {
    const dir = await open({ directory: true, title: t('sync.chooseFolder') })
    if (typeof dir === 'string') {
      await connectFolder(dir)
      if (!sync.error) choosing = null
    }
  }

  async function connectDrive(own: boolean) {
    await connectGoogleDrive(own ? clientId : undefined, own ? clientSecret : undefined)
    if (!sync.error) {
      choosing = null
      clientSecret = ''
    }
  }
</script>

<section>
  {#if st?.provider}
    <div class="account">
      <span class="badge"><Icon name={st.provider === 'folder' ? 'folder' : 'cloud'} size={22} /></span>
      <span class="who">
        <strong>{label}</strong>
        <span class="sub">
          {#if st.paused}{t('sync.isOff')}{:else}{st.lastSync ? t('sync.synced', { ago: ago(st.lastSync) }) : t('sync.notYet')}{sync.summary ? ` · ${sync.summary}` : ''}{/if}
        </span>
        {#if st.provider === 'folder'}<span class="sub path" title={st.folder}>{st.folder}</span>{/if}
      </span>
    </div>
    <label class="line">
      <span>{t('sync.sync')}</span>
      <input type="checkbox" role="switch" checked={!st.paused} disabled={sync.busy}
        onchange={(e) => setSyncPaused(!e.currentTarget.checked)} />
    </label>
    {#if st.paused}
      <p class="note">
        {st.provider === 'gdrive' ? t('sync.offNoteDrive') : t('sync.offNoteFolder')}
      </p>
    {:else}
      <p class="note">
        {t('sync.onNote')}
      </p>
    {/if}
    {#if st.excluded}
      <p class="note">
        {t('sync.excluded', { n: st.excluded })}
        <button class="link inline" onclick={restoreExcluded} disabled={sync.busy}>{t('sync.downloadAgain', { n: st.excluded })}</button>
      </p>
    {/if}
    <div class="actions">
      {#if !st.paused}
        <button class="primary" onclick={syncNow} disabled={sync.busy}>{sync.busy ? t('sync.syncing') : t('sync.now')}</button>
      {/if}
      <button onclick={disconnectSync} disabled={sync.busy}>{t('sync.disconnect')}</button>
    </div>
  {:else if choosing === 'own'}
    <p class="note">
      {t('sync.ownNote')}
    </p>
    <input placeholder={t('sync.clientId')} bind:value={clientId} spellcheck="false" autocomplete="off" />
    <input placeholder={t('sync.clientSecret')} type="password" bind:value={clientSecret} autocomplete="off" />
    <div class="actions">
      <button class="primary" onclick={() => connectDrive(true)} disabled={sync.busy || !clientId.trim() || !clientSecret.trim()}>
        {signingIn ? t('sync.waiting', { left: timeLeft }) : t('sync.signIn')}
      </button>
      {#if signingIn}
        <button onclick={cancelSignIn}>{t('ui.cancel')}</button>
      {:else}
        <button onclick={() => (choosing = null)} disabled={sync.busy}>{t('ui.back')}</button>
      {/if}
    </div>
  {:else}
    <p class="note">{t('sync.intro')}</p>
    <button class="choice" onclick={() => (st?.gdriveBuiltin ? connectDrive(false) : (choosing = 'own'))} disabled={sync.busy}>
      <span class="badge"><Icon name="cloud" size={22} /></span>
      <span class="who">
        <strong>Google Drive</strong>
        <span class="sub">{signingIn ? t('sync.waiting', { left: timeLeft }) : t('sync.driveSub')}</span>
      </span>
      <Icon name="chevron" size={16} />
    </button>
    {#if signingIn}
      <div class="actions"><button onclick={cancelSignIn}>{t('ui.cancel')}</button></div>
    {:else if !isWeb}
      <button class="choice" onclick={pickFolder} disabled={sync.busy}>
        <span class="badge"><Icon name="folder" size={22} /></span>
        <span class="who">
          <strong>{t('sync.aFolder')}</strong>
          <span class="sub">{t('sync.folderSub')}</span>
        </span>
        <Icon name="chevron" size={16} />
      </button>
    {/if}
    {#if signingIn}
      <p class="note wait">
        {t('sync.finishInBrowser', { left: timeLeft })}
      </p>
    {/if}
    {#if st?.gdriveBuiltin && !signingIn && !isWeb}
      <button class="link" onclick={() => (choosing = 'own')} disabled={sync.busy}>{t('sync.ownClient')}</button>
    {/if}
  {/if}
  {#if sync.error}<p class="error" role="alert">{sync.error}</p>{/if}
</section>

<style>
  p { margin: 0 0 0.8rem; }
  .note { color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 2.4rem; margin-bottom: 0.4rem; cursor: pointer; }
  .account { display: flex; align-items: center; gap: 0.85rem; margin-bottom: 0.9rem; }
  .badge {
    flex-shrink: 0; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 15%, transparent);
  }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.15rem; text-align: left; }
  .who strong { font-size: 1rem; font-weight: 600; }
  .sub { color: var(--muted); font-size: 0.8rem; line-height: 1.35; }
  .path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
  .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .actions button { flex: 1; }
  button {
    padding: 0.55rem 1rem; border: none; border-radius: 999px; font-size: 0.9rem; font-weight: 550;
    background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  button:hover:not(:disabled) { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  button:disabled { opacity: 0.5; cursor: default; }
  button.primary, button.primary:hover:not(:disabled) { color: #fff; background: var(--accent); }
  .choice { display: flex; align-items: center; gap: 0.85rem; width: 100%; margin-bottom: 0.6rem; padding: 0.7rem 0.85rem; border-radius: 14px; }
  .link { padding: 0.5rem 0 0; color: var(--muted); font-size: 0.78rem; font-weight: 400; text-decoration: underline; background: none; }
  .link:hover:not(:disabled) { color: var(--accent); background: none; }
  .link.inline { padding: 0; font-size: inherit; }
  input {
    width: 100%; box-sizing: border-box; margin-bottom: 0.5rem; padding: 0.65rem 0.85rem; border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--muted) 35%, transparent); background: transparent; color: var(--fg); font: inherit; font-size: 0.85rem;
  }
  input:focus { outline: none; border-color: var(--accent); }
  .wait { margin: 0.6rem 0 0; }
  .error { color: var(--accent); font-size: 0.82rem; margin: 0.6rem 0 0; }
</style>
