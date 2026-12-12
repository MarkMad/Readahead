<script lang="ts">
  import { openLink } from '../platform/links'
  import { onMount } from 'svelte'
  import { updater, loadCurrentVersion, checkForUpdates, installUpdate } from './updater.svelte'
  import { updateNotes } from './changelog'
  import { fromStore, storeName } from '../platform/platform'
  import ReleaseNotesList from './ReleaseNotesList.svelte'

  // What the update brings: the notes of every version since this one.
  const notes = $derived(updater.available ? updateNotes(updater.available) : [])

  onMount(() => {
    loadCurrentVersion()
  })

  const installLabel = $derived(
    updater.installing
      ? updater.progress !== null
        ? `Downloading… ${updater.progress}%`
        : updater.available?.mode === 'in-app'
          ? 'Installing…'
          : 'Opening download…'
      : updater.available?.mode === 'in-app'
        ? `Update to v${updater.available.version}`
        : `Download v${updater.available?.version ?? ''}`,
  )
</script>

<section>
  <h3>Updates</h3>
  <p class="note">
    Current version: <strong>{updater.currentVersion ? `v${updater.currentVersion}` : '—'}</strong>
  </p>

  {#if fromStore}
    <p class="note">Updates come from {storeName}.</p>
  {:else if updater.available}
    <p class="line">
      <strong>v{updater.available.version}</strong> is available.
    </p>
    {#if notes.length}
      <div class="notes"><ReleaseNotesList releases={notes} /></div>
    {/if}
    <div class="actions">
      <button class="primary" onclick={installUpdate} disabled={updater.installing}>
        {installLabel}
      </button>
      <a class="btn-link" href={updater.available.releaseUrl} onclick={(e) => (e.preventDefault(), openLink(updater.available!.releaseUrl))}>
        Release notes
      </a>
    </div>
  {:else}
    <div class="actions">
      <button onclick={() => checkForUpdates()} disabled={updater.checking}>
        {updater.checking ? 'Checking…' : 'Check for updates'}
      </button>
    </div>
    {#if updater.upToDate}
      <p class="note">You’re on the latest version.</p>
    {/if}
  {/if}

  {#if updater.error}
    <p class="error" role="alert">{updater.error}</p>
  {/if}
</section>

<style>
  p { margin: 0 0 0.5rem; }
  .line { font-size: 0.85rem; }
  .note { color: var(--muted); font-size: 0.78rem; line-height: 1.4; }
  .notes {
    max-height: 14rem; overflow-y: auto; margin: 0 0 0.6rem; padding: 0.6rem 0.75rem; border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--muted) 30%, transparent);
  }
  .actions { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; margin-bottom: 0.5rem; }
  button, .btn-link {
    padding: 0.55rem 1.1rem; border: none; border-radius: 999px; font-size: 0.9rem; font-weight: 550;
    background: color-mix(in srgb, var(--fg) 8%, transparent); text-decoration: none; color: inherit;
  }
  button.primary { background: var(--accent, currentColor); color: #fff; }
  button:disabled { opacity: 0.55; cursor: default; }
  .error { color: #c44; font-size: 0.78rem; }
</style>
