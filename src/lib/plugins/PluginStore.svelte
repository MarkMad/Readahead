<script module lang="ts">
  import { listStore, type Listed } from './github'

  // What the store had, kept while the app runs: the settings are opened often, and GitHub counts the requests.
  const KEEP_MS = 10 * 60_000
  let kept: { list: Listed[]; at: number } | null = null
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../i18n'
  import { openLink } from '../platform/links'
  import Icon from '../ui/Icon.svelte'
  import { compareVersions } from '../updates/changelog'
  import About from './About.svelte'
  import Developer from './Developer.svelte'
  import { STORE } from './github'
  import { shortDescription } from './plugins'
  import { plugins } from './plugins.svelte'

  // The plugins in the store's repository on GitHub, to install or update.
  let { onPick }: { onPick: (plugin: Listed) => Promise<void> } = $props()

  let list = $state.raw(kept?.list ?? null)
  const elsewhere = $derived((list ?? []).filter((p) => plugins.elsewhere.includes(p.id)))
  const rest = $derived((list ?? []).filter((p) => !elsewhere.includes(p)))
  let error = $state('')
  /** The one being downloaded. */
  let getting = $state('')

  async function load() {
    error = ''
    if (kept && Date.now() - kept.at < KEEP_MS) return
    try {
      kept = { list: await listStore(), at: Date.now() }
      list = kept.list
    } catch (e) {
      error = String(e)
    }
  }
  onMount(load)

  function stateOf(p: Listed): 'new' | 'old' | 'here' {
    const mine = plugins.list.find((x) => x.id === p.id && x.origin === STORE)
    if (!mine?.manifest) return 'new'
    return compareVersions(mine.manifest.version, p.version) < 0 ? 'old' : 'here'
  }

  async function pick(p: Listed) {
    getting = p.id
    await onPick(p).finally(() => (getting = ''))
  }
</script>

{#snippet rows(listed: Listed[])}
  <ul>
    {#each listed as p (p.id)}
      {@const state = stateOf(p)}
      <li>
        <span class="picture">{#if p.banner}<img src={p.banner} alt="" loading="lazy" referrerpolicy="no-referrer" />{:else}<Icon name="puzzle" size={24} />{/if}</span>
        <span class="who">
          <strong>{p.name}</strong>
          <span class="sub">{p.version}{#if p.author}{' · '}<Developer author={p.author} url={p.authorUrl} store />{/if}</span>
          {#if shortDescription(p.readme).length}<span class="about"><About readme={p.readme} /></span>{/if}
        </span>
        {#if state === 'here'}<span class="sub">{t('plug.installed')}</span>
        {:else}<button class="get" disabled={!!getting} aria-busy={getting === p.id} aria-label={`${t(state === 'old' ? 'plug.update' : 'plug.install')}: ${p.name}`} onclick={() => pick(p)}>{t(state === 'old' ? 'plug.update' : 'plug.install')}</button>{/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#if elsewhere.length}
  <section>
    <h3>{t('plug.elsewhere')}</h3>
    <p class="note">{t('plug.elsewhereNote')}</p>
    {@render rows(elsewhere)}
  </section>
{/if}

<section>
  <h3>{t('plug.store')}</h3>
  <p class="note">
    {t('plug.storeNote')}
    <button class="link" onclick={() => openLink(`https://github.com/${STORE}`)}>GitHub<Icon name="external" size={13} /></button>
  </p>
  {#if list}
    {@render rows(rest)}
  {:else if !error}
    <p class="note" aria-busy="true">{t('cat.loading')}</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}. <button class="link" onclick={load}>{t('cat.tryAgain')}</button></p>{/if}
</section>

<style>
  .note { margin: 0 0 0.8rem; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
  .link { display: inline-flex; align-items: center; gap: 0.25rem; min-height: 0; padding: 0; border: none; background: none; color: var(--accent); font-size: inherit; }
  .link:hover { text-decoration: underline; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.7rem; }
  li { display: flex; align-items: center; gap: 0.8rem; padding: 0.75rem 0.85rem; border-radius: 12px; background: color-mix(in srgb, var(--fg) 4.5%, transparent); }
  .picture {
    display: grid; place-items: center; flex-shrink: 0; width: 84px; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden;
    background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--muted);
  }
  .picture img { width: 100%; height: 100%; object-fit: cover; }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
  .who strong { font-weight: 600; }
  .sub { flex-shrink: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.4; overflow-wrap: anywhere; }
  .about { font-size: 0.82rem; line-height: 1.4; }
  .get {
    flex-shrink: 0; padding: 0.4rem 0.95rem; border: none; border-radius: 999px; font-size: 0.82rem; font-weight: 550;
    color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  .get:hover:not(:disabled) { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .get:disabled { opacity: 0.55; }
  .error { margin: 0.6rem 0 0; color: var(--danger); font-size: 0.84rem; line-height: 1.45; overflow-wrap: anywhere; }
</style>
