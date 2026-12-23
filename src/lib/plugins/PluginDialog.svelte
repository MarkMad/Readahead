<script lang="ts">
  import { t } from '../i18n'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import About from './About.svelte'
  import Developer from './Developer.svelte'
  import { inWords } from './permissions'
  import { shortDescription, type Manifest } from './plugins'

  // Before a plugin is added (or gets to do more): who made it, and everything it will be able to do.
  let {
    manifest,
    readme,
    banner = null,
    installed = null,
    granted = [],
    kind,
    store = false,
    error = '',
    onAccept,
    onClose,
  }: {
    manifest: Manifest
    readme: string
    banner?: string | null
    /** The version it replaces. */
    installed?: string | null
    /** What was allowed before: the rest is marked as new. */
    granted?: string[]
    kind: 'install' | 'agree'
    /** It is from the store. */
    store?: boolean
    error?: string
    onAccept: () => Promise<void>
    onClose: () => void
  } = $props()

  let busy = $state(false)
  const title = $derived(t(kind === 'agree' ? 'plug.agreeTitle' : installed ? 'plug.updateTitle' : 'plug.installTitle', { name: manifest.name }))
  const about = $derived(shortDescription(readme).length > 0)
  const known = $derived(!!installed || kind === 'agree')

  async function accept() {
    busy = true
    await onAccept().finally(() => (busy = false))
  }
</script>

<Dialog
  {title}
  {onClose}
  width={460}
  action={{ label: t(kind === 'agree' ? 'plug.allow' : installed ? 'plug.update' : 'plug.install'), run: accept, disabled: busy }}
>
  <div class="offer">
    {#if banner}<img src={banner} alt="" />{/if}
    <p class="who">{t('plug.version', { version: manifest.version })}{#if manifest.author}{' · '}<Developer author={manifest.author} url={manifest.authorUrl} {store} />{/if}</p>
    {#if about}<p><About {readme} /></p>{/if}
    {#if manifest.permissions.length}
      <h3>{t('plug.can')}</h3>
      <ul>
        {#each manifest.permissions as p (p)}
          {@const words = inWords(p)}
          <li>
            <Icon name={words.icon} size={18} />
            <span>{words.text}</span>
            {#if known && !granted.includes(p)}<em>{t('plug.newPermission')}</em>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t('plug.canNothing')}</p>
    {/if}
    {#if installed}<p class="quiet">{t('plug.replaces', { version: installed })}</p>{/if}
    {#if !store}<p class="warn"><Icon name="info" size={18} /><span>{t('plug.unreviewed')}</span></p>{/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </div>
</Dialog>

<style>
  .offer { display: flex; flex-direction: column; gap: 0.8rem; font-size: 0.9rem; line-height: 1.45; }
  p, h3 { margin: 0; }
  img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 12px; }
  .who, .quiet { color: var(--muted); font-size: 0.82rem; }
  h3 { font-size: 0.9rem; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.6rem; }
  li { display: flex; align-items: flex-start; gap: 0.65rem; }
  li > :global(svg) { flex-shrink: 0; margin-top: 0.1rem; color: var(--accent); }
  li span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  em {
    flex-shrink: 0; padding: 0.05rem 0.5rem; border-radius: 999px; font-style: normal; font-size: 0.72rem; font-weight: 600;
    background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent);
  }
  .warn {
    display: flex; gap: 0.65rem; padding: 0.7rem 0.8rem; border-radius: 10px; font-size: 0.84rem;
    background: color-mix(in srgb, var(--danger) 10%, transparent);
  }
  .warn > :global(svg) { flex-shrink: 0; color: var(--danger); }
  .error { color: var(--danger); overflow-wrap: anywhere; }
</style>
