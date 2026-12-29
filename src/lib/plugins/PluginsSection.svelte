<script lang="ts">
  import { onMount } from 'svelte'
  import { open as pick } from '@tauri-apps/plugin-dialog'
  import { t } from '../i18n'
  import { openLink } from '../platform/links'
  import { settings, updateSettings } from '../settings/settings.svelte'
  import { syncSetUp } from '../sync/sync.svelte'
  import ConfirmDialog from '../ui/ConfirmDialog.svelte'
  import Dots from '../ui/Dots.svelte'
  import Icon from '../ui/Icon.svelte'
  import SearchBox from '../ui/SearchBox.svelte'
  import PluginCard from './PluginCard.svelte'
  import PluginDialog from './PluginDialog.svelte'
  import PluginStore from './PluginStore.svelte'
  import { findPlugins } from './find'
  import { download, placeOf, STORE, type Place } from './github'
  import { agreeToPlugin, foldersHere, fromStore, inspectPlugin, installPlugin, removePlugin, type Offer, type Plugin, type Source } from './plugins'
  import { plugins } from './plugins.svelte'

  const GUIDE = 'https://github.com/TimurCravtov/ReadaheadPluginStore#readme'

  let offer = $state<{ source: Source; what: Offer } | null>(null)
  let agreeing = $state<Plugin | null>(null)
  let removing = $state<Plugin | null>(null)
  /** Developer mode is about to be turned on: first what that can do. */
  let warning = $state(false)
  /** Why the last one could not be added. */
  let error = $state('')
  let link = $state('')
  /** What is searched for, in the plugins here and in the store. */
  let query = $state('')
  const found = $derived(findPlugins(plugins.list, query, (p) => ({ name: p.manifest?.name ?? p.id, author: p.manifest?.author ?? '', readme: p.readme })))
  let getting = $state(false)

  function setDeveloper(box: HTMLInputElement) {
    if (!box.checked) return updateSettings({ pluginDeveloper: false })
    box.checked = false // until it is agreed to
    warning = true
  }

  async function look(source: Source) {
    error = ''
    try {
      offer = { source, what: await inspectPlugin(source) }
    } catch (e) {
      error = String(e)
    }
  }

  async function addZip() {
    const path = await pick({ filters: [{ name: 'ZIP', extensions: ['zip'] }] })
    if (path) await look({ kind: 'zip', path })
  }
  async function addFolder() {
    const path = await pick({ directory: true })
    if (path) await look({ kind: 'folder', path })
  }

  async function fromGithub(place: Place) {
    error = ''
    try {
      await look({ kind: 'github', zip: await download(place), repo: place.repo })
    } catch (e) {
      error = String(e)
    }
  }
  async function addLink(e: SubmitEvent) {
    e.preventDefault()
    const place = placeOf(link)
    if (!place) return void (error = t('plug.notALink'))
    getting = true
    await fromGithub(place).finally(() => (getting = false))
    if (offer) link = ''
  }

  async function install() {
    if (!offer) return
    error = ''
    try {
      await installPlugin($state.snapshot(offer.source), $state.snapshot(offer.what.manifest.permissions))
      offer = null
    } catch (e) {
      error = String(e)
    }
  }
  function remove(p: Plugin, everywhere = false) {
    removing = null
    error = ''
    void removePlugin(p.id, everywhere).catch((e) => (error = String(e)))
  }
  async function agree() {
    if (!agreeing?.manifest) return
    await agreeToPlugin(agreeing.id, $state.snapshot(agreeing.manifest.permissions)).then(() => (agreeing = null), (e) => (error = String(e)))
  }

  // In a dev build, for tests that cannot use the system's file picker.
  onMount(() => {
    if (!import.meta.env.DEV) return
    const f = (e: Event) => void look((e as CustomEvent<Source>).detail)
    window.addEventListener('readahead-add-plugin', f)
    return () => window.removeEventListener('readahead-add-plugin', f)
  })
</script>

<div class="find"><SearchBox bind:query label={t('plug.search')} /></div>

<!-- Without a match here only the store is left, but never without what went wrong. -->
{#if found.length || !query.trim() || (error && !offer && !agreeing)}
<section>
  <h3>{t('plug.mine')}</h3>
  {#if plugins.list.length}
    {#if !settings.pluginDeveloper && plugins.list.some((p) => !fromStore(p))}<p class="note">{t('plug.paused')}</p>{/if}
    <ul>
      {#each found as p (p.id)}
        <li><PluginCard plugin={p} onAgree={() => ((error = ''), (agreeing = p))} onRemove={() => (removing = p)} /></li>
      {/each}
    </ul>
  {:else if plugins.loaded}
    <p class="note">{t('plug.none')}</p>
  {:else}
    <Dots />
  {/if}
  {#if error && !offer && !agreeing}<p class="error" role="alert"><strong>{t('plug.couldNotAdd')}.</strong> {error}</p>{/if}
</section>
{/if}

<PluginStore {query} onPick={fromGithub} />

<section>
  <label class="switch">
    <h3>{t('plug.dev')}</h3>
    <input type="checkbox" role="switch" checked={settings.pluginDeveloper} onchange={(e) => setDeveloper(e.currentTarget)} />
  </label>
  <p class="note">{t('plug.devNote')}</p>
  {#if settings.pluginDeveloper}
    <div class="add">
      <button onclick={addZip}><Icon name="plus" size={16} />{t('plug.addZip')}</button>
      {#if foldersHere}<button onclick={addFolder}><Icon name="folder" size={16} />{t('plug.addFolder')}</button>{/if}
      <button class="link" onclick={() => openLink(GUIDE)}>{t('plug.guide')}<Icon name="external" size={14} /></button>
    </div>
    <form class="add" onsubmit={addLink}>
      <input type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" bind:value={link} placeholder="https://github.com/…" aria-label={t('plug.link')} />
      <button disabled={!link.trim() || getting} aria-busy={getting}>{#if getting}<Dots small />{:else}<Icon name="download" size={16} />{/if}{t('plug.addLink')}</button>
    </form>
    {#if foldersHere}<p class="note">{t('plug.addFolderNote')}</p>{/if}
  {/if}
</section>

{#if offer}
  {@const o = offer.what}
  <PluginDialog kind="install" manifest={o.manifest} readme={o.readme} banner={o.banner} installed={o.installed} granted={o.granted} store={offer.source.kind === 'github' && offer.source.repo === STORE} {error} onAccept={install} onClose={() => ((offer = null), (error = ''))} />
{/if}
{#if agreeing?.manifest}
  <PluginDialog kind="agree" manifest={agreeing.manifest} readme={agreeing.readme} granted={agreeing.granted} store={fromStore(agreeing)} {error} onAccept={agree} onClose={() => ((agreeing = null), (error = ''))} />
{/if}
{#if warning}
  <ConfirmDialog
    title={t('plug.devTitle')}
    message={t('plug.devWarning')}
    confirmLabel={t('plug.devOn')}
    wait={10}
    onConfirm={() => ((warning = false), updateSettings({ pluginDeveloper: true }))}
    onCancel={() => (warning = false)}
  />
{/if}
{#if removing}
  {@const p = removing}
  {@const synced = syncSetUp()}
  <ConfirmDialog
    title={t('plug.removeTitle', { name: p.manifest?.name ?? p.id })}
    message={t(synced ? 'plug.removeSynced' : 'plug.removeText')}
    confirmLabel={t(synced ? 'plug.removeAll' : 'plug.remove')}
    altLabel={synced ? t('plug.removeHere') : undefined}
    onAlt={() => remove(p)}
    onConfirm={() => remove(p, synced)}
    onCancel={() => (removing = null)}
  />
{/if}

<style>
  .find { display: flex; margin-bottom: 0.4rem; }
  .note { margin: 0 0 0.8rem; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
  section > .note:last-child { margin-bottom: 0; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.7rem; }
  .switch { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.6rem; cursor: pointer; }
  .switch h3 { margin: 0; }
  .add { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-bottom: 0.7rem; }
  .add button {
    display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.5rem 0.95rem; border: none; border-radius: 999px;
    font-size: 0.85rem; font-weight: 550; background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  .add button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .add input {
    flex: 1; min-width: 12rem; padding: 0.5rem 0.9rem; border: none; border-radius: 999px; font: inherit; font-size: 0.85rem;
    color: var(--fg); background: color-mix(in srgb, var(--fg) 6%, transparent);
  }
  .add button:disabled { opacity: 0.55; }
  .add button.link { background: none; color: var(--accent); font-weight: 500; }
  .error { margin: 0.6rem 0 0; color: var(--danger); font-size: 0.84rem; line-height: 1.45; overflow-wrap: anywhere; }
</style>
