<script lang="ts">
  import { t } from '../i18n'
  import { open } from '@tauri-apps/plugin-dialog'
  import {
    sync,
    syncByHand,
    syncProblem,
    connectFolder,
    connectGoogleDrive,
    connectWebdav,
    cancelSignIn,
    disconnectSync,
    setSyncPaused,
    setSyncNew,
    placeNames,
    loadSyncStatus,
    restoreExcluded,
    activePlaces,
    placeName,
    ago,
    type SyncPlace,
  } from './sync.svelte'
  import { onMount } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import Reveal from '../ui/Reveal.svelte'
  import { SYNC_STATES } from './states'
  import { isMobile, isWeb } from '../platform/platform'
  import { openHomeSettings } from '../platform/homeNetwork'

  /** Adding a place: choosing its kind, or filling in what a kind needs. */
  let adding = $state<'choose' | 'own' | 'webdav' | null>(null)
  let clientId = $state('')
  let clientSecret = $state('')
  let address = $state('')
  let user = $state('')
  let password = $state('')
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
  const places = $derived(st?.places ?? [])
  /** There is one Google sign-in, so one Drive. The web version has nothing else. */
  const canAddDrive = $derived(!places.some((p) => p.kind === 'gdrive'))
  const canAdd = $derived(!isWeb || canAddDrive)

  /** Where in the service it is, under its name. */
  function where(p: SyncPlace): string {
    if (p.kind === 'folder') return p.path
    if (p.kind === 'gdrive') return ''
    const path = p.url.replace(/^https:\/\//, '').replace(/\/$/, '')
    return p.user ? `${p.user} · ${path}` : path
  }

  async function pickFolder() {
    const dir = await open({ directory: true, title: t('sync.chooseFolder') })
    if (typeof dir === 'string' && (await connectFolder(dir))) adding = null
  }

  async function connectDrive(own: boolean) {
    if (!(await connectGoogleDrive(own ? clientId : undefined, own ? clientSecret : undefined))) return
    adding = null
    clientSecret = ''
  }

  async function connectServer(e: SubmitEvent) {
    e.preventDefault()
    // What was typed stays while something is wrong with it.
    if (!(await connectWebdav(address, user, password))) return
    adding = null
    address = user = password = ''
  }

  function back() {
    sync.error = ''
    adding = adding === 'choose' ? null : 'choose'
  }
</script>

<section>
  {#if adding === 'own'}
    <p class="note">{t('sync.ownNote')}</p>
    <input placeholder={t('sync.clientId')} aria-label={t('sync.clientId')} bind:value={clientId} spellcheck="false" autocomplete="off" />
    <Reveal><input placeholder={t('sync.clientSecret')} aria-label={t('sync.clientSecret')} type="password" bind:value={clientSecret} autocomplete="off" /></Reveal>
    <div class="actions">
      <button class="primary" onclick={() => connectDrive(true)} disabled={sync.busy || !clientId.trim() || !clientSecret.trim()}>
        {signingIn ? t('sync.waiting', { left: timeLeft }) : t('sync.signIn')}
      </button>
      {#if signingIn}
        <button onclick={cancelSignIn}>{t('ui.cancel')}</button>
      {:else}
        <button onclick={back} disabled={sync.busy}>{t('ui.back')}</button>
      {/if}
    </div>
  {:else if adding === 'webdav'}
    <form onsubmit={connectServer}>
      <p class="note">{t('sync.webdavNote')}</p>
      <input
        placeholder={t('sync.address')} aria-label={t('sync.address')} bind:value={address}
        inputmode="url" spellcheck="false" autocapitalize="off" autocomplete="off"
      />
      {#if /^\s*http:\/\//i.test(address)}<p class="note warn">{t('sync.http')}</p>{/if}
      <input
        placeholder={t('sync.user')} aria-label={t('sync.user')} bind:value={user}
        spellcheck="false" autocapitalize="off" autocomplete="off"
      />
      <Reveal><input placeholder={t('sync.password')} aria-label={t('sync.password')} type="password" bind:value={password} autocomplete="off" /></Reveal>
      <div class="actions">
        <button class="primary" type="submit" disabled={sync.busy || !address.trim()}>
          {sync.busy ? t('sync.connecting') : t('sync.connect')}
        </button>
        <button type="button" onclick={back} disabled={sync.busy}>{t('ui.back')}</button>
      </div>
    </form>
  {:else if adding === 'choose' || !places.length}
    <p class="note">{places.length ? t('sync.several') : t('sync.intro')}</p>
    {#if canAddDrive}
      <button class="choice" onclick={() => (st?.gdriveBuiltin ? connectDrive(false) : (adding = 'own'))} disabled={sync.busy}>
        <span class="badge"><Icon name="cloud" size={22} /></span>
        <span class="who">
          <strong>Google Drive</strong>
          <span class="sub">{signingIn ? t('sync.waiting', { left: timeLeft }) : t('sync.driveSub')}</span>
        </span>
        <Icon name="chevron" size={16} />
      </button>
    {/if}
    {#if signingIn}
      <div class="actions"><button onclick={cancelSignIn}>{t('ui.cancel')}</button></div>
      <p class="note wait">{t('sync.finishInBrowser', { left: timeLeft })}</p>
    {:else}
      {#if !isWeb}
        <button class="choice" onclick={() => (adding = 'webdav')} disabled={sync.busy}>
          <span class="badge"><Icon name="globe" size={22} /></span>
          <span class="who">
            <strong>WebDAV</strong>
            <span class="sub">{t('sync.webdavSub')}</span>
          </span>
          <Icon name="chevron" size={16} />
        </button>
        <!-- A phone has no way to pick a folder (tauri-plugin-dialog). -->
        {#if !isMobile}
          <button class="choice" onclick={pickFolder} disabled={sync.busy}>
            <span class="badge"><Icon name="folder" size={22} /></span>
            <span class="who">
              <strong>{t('sync.aFolder')}</strong>
              <span class="sub">{t('sync.folderSub')}</span>
            </span>
            <Icon name="chevron" size={16} />
          </button>
        {/if}
      {/if}
      {#if places.length}
        <div class="actions"><button onclick={back} disabled={sync.busy}>{t('ui.back')}</button></div>
      {/if}
      {#if st?.gdriveBuiltin && canAddDrive && !isWeb}
        <button class="link" onclick={() => (adding = 'own')} disabled={sync.busy}>{t('sync.ownClient')}</button>
      {/if}
    {/if}
  {:else}
    <ul>
      {#each places as p (p.id)}
        <li class="place" class:off={p.paused}>
          <span class="badge"><Icon name={p.kind === 'folder' ? 'folder' : p.kind === 'webdav' ? 'globe' : 'cloud'} size={22} /></span>
          <span class="who">
            <strong title={placeName(p)}>{placeName(p)}</strong>
            {#if where(p)}<span class="sub path" title={where(p)}>{where(p)}</span>{/if}
            {#if p.error && !p.paused}<span class="error" role="alert">{p.error}</span>{/if}
            <span class="sub state">
              <span>{p.paused ? t('sync.isOff') : p.lastSync ? t('sync.synced', { ago: ago(p.lastSync) }) : t('sync.notYet')}</span>
              <button class="link inline" onclick={() => disconnectSync(p.id)} disabled={sync.busy}>{t('sync.disconnect')}</button>
            </span>
          </span>
          <input type="checkbox" role="switch" aria-label={t('sync.turnOn', { place: placeName(p) })} checked={!p.paused} disabled={sync.busy}
            onchange={(e) => setSyncPaused(p.id, !e.currentTarget.checked)} />
        </li>
      {/each}
    </ul>
    <p class="note">{activePlaces().length ? t('sync.onNote') : t('sync.offNote')}{places.length > 1 ? ` ${t('sync.several')}` : ''}</p>
    <label class="new">
      <span>{t('sync.new')}</span>
      <input type="checkbox" role="switch" checked={st!.syncNew} disabled={sync.busy} onchange={(e) => setSyncNew(e.currentTarget.checked)} />
    </label>
    <p class="note">{st!.syncNew ? t('sync.newOn') : t('sync.newOff')}</p>
    <dl>
      {#each SYNC_STATES as state (state.icon)}
        <dt><Icon name={state.icon} size={16} /> {t(state.name)}</dt>
        <dd>{t(state.about, { place: placeNames() })}</dd>
      {/each}
    </dl>
    {#if st?.excluded}
      <p class="note">
        {t('sync.excluded', { n: st.excluded })}
        <button class="link inline" onclick={restoreExcluded} disabled={sync.busy}>{t('sync.downloadAgain', { n: st.excluded })}</button>
      </p>
    {/if}
    <div class="actions">
      {#if activePlaces().length}
        <button class="primary" onclick={syncByHand} disabled={sync.busy}>{sync.busy ? t('sync.syncing') : t('sync.now')}</button>
      {/if}
      {#if canAdd}
        <button onclick={() => (adding = 'choose')} disabled={sync.busy}>{t('sync.addPlace')}</button>
      {/if}
    </div>
    {#if sync.summary && !sync.busy}<p class="note wait" role="status">{sync.summary}</p>{/if}
  {/if}
  {#if sync.error}<p class="error" role="alert">{sync.error}</p>{/if}
  {#if syncProblem().includes(t('home.networkBlocked'))}<button class="link" onclick={openHomeSettings}>{t('home.networkSettings')}</button>{/if}
</section>

<style>
  p { margin: 0 0 0.8rem; }
  .note { color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
  .new { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 2.4rem; cursor: pointer; }
  .new input { flex-shrink: 0; }
  dl { margin: 0 0 0.9rem; font-size: 0.82rem; line-height: 1.45; }
  dt { display: flex; align-items: center; gap: 0.45rem; font-weight: 600; }
  dd { margin: 0.1rem 0 0.55rem calc(16px + 0.45rem); color: var(--muted); }
  .warn { margin: 0 0 0.6rem; color: var(--accent); }
  ul { margin: 0 0 0.9rem; padding: 0; list-style: none; }
  .place { display: flex; align-items: flex-start; gap: 0.85rem; padding: 0.75rem 0; }
  .place:first-child { padding-top: 0; }
  .place + .place { border-top: 1px solid color-mix(in srgb, var(--muted) 20%, transparent); }
  .place input { flex-shrink: 0; margin: 0.7rem 0 0; }
  .badge {
    flex-shrink: 0; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 15%, transparent);
  }
  .off .badge { color: var(--muted); background: color-mix(in srgb, var(--muted) 15%, transparent); }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.15rem; text-align: left; }
  .who strong { font-size: 1rem; font-weight: 600; }
  .place strong, .path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { color: var(--muted); font-size: 0.8rem; line-height: 1.35; }
  .state { display: flex; flex-wrap: wrap; align-items: center; column-gap: 0.75rem; }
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
  input:not([type='checkbox']) {
    width: 100%; box-sizing: border-box; margin-bottom: 0.5rem; padding: 0.65rem 0.85rem; border-radius: 12px;
    border: 1px solid color-mix(in srgb, var(--muted) 35%, transparent); background: transparent; color: var(--fg); font: inherit; font-size: 0.85rem;
  }
  section :global(.reveal) { margin-bottom: 0.5rem; }
  input:not([type='checkbox']):focus { outline: none; border-color: var(--accent); }
  .wait { margin: 0.6rem 0 0; }
  .error { color: var(--accent); font-size: 0.82rem; line-height: 1.4; overflow-wrap: anywhere; }
  p.error { margin: 0.6rem 0 0; }
</style>
