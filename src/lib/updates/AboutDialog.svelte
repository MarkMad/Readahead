<script lang="ts">
  import { onMount } from 'svelte'
  import { openLink } from '../platform/links'
  import { onPlay } from '../platform/platform'
  import logo from '../../assets/logo.png'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { updater, loadCurrentVersion } from './updater.svelte'
  import { changelog } from './changelog'
  import ReleaseNotesList from './ReleaseNotesList.svelte'

  // About the app: its name, version and what it is, then rows for what changed and where its code is. What changed
  // opens in its place, with ← back.
  let { onClose }: { onClose: () => void } = $props()

  const REPO = 'https://github.com/TimurCravtov/Readahead'
  const SPONSOR = 'https://github.com/sponsors/TimurCravtov'

  let showLog = $state(false)

  onMount(loadCurrentVersion)
</script>

<Dialog title={showLog ? "What's new" : 'About'} {onClose} onBack={showLog ? () => (showLog = false) : undefined} width={showLog ? 480 : 400}>
  {#if showLog}
    <ReleaseNotesList releases={changelog} />
  {:else}
    <div class="hero">
      <img src={logo} alt="" />
      <h3>Readahead</h3>
      <p class="version">{updater.currentVersion ? `Version ${updater.currentVersion}` : ' '}</p>
      <p class="about">An ebook reader for your computer and phone, with notes, highlights and sync through your own Google Drive.</p>
    </div>

    <div class="rows">
      {#if changelog.length}
        <button class="row" onclick={() => (showLog = true)}>
          <span class="round"><Icon name="info" size={19} /></span>
          <span class="words"><span>What's new</span><small>What changed in each version</small></span>
          <span class="end"><Icon name="chevron" size={18} /></span>
        </button>
      {/if}
      <a class="row" href={REPO} onclick={(e) => (e.preventDefault(), openLink(REPO))}>
        <span class="round"><Icon name="external" size={18} /></span>
        <span class="words"><span>Source code</span><small>github.com/TimurCravtov/Readahead</small></span>
      </a>
      {#if !onPlay}
        <a class="row" href={SPONSOR} onclick={(e) => (e.preventDefault(), openLink(SPONSOR))}>
          <span class="round"><Icon name="heart" size={18} /></span>
          <span class="words"><span>Support Readahead</span><small>Sponsor it on GitHub</small></span>
        </a>
      {/if}
    </div>
  {/if}
</Dialog>

<style>
  .hero { display: flex; flex-direction: column; align-items: center; text-align: center; padding-top: 0.4rem; }
  img { width: 72px; height: 72px; }
  h3 { margin: 0.6rem 0 0; font-size: 1.35rem; letter-spacing: -0.01em; }
  .version {
    margin: 0.35rem 0 0.9rem; padding: 0.15rem 0.7rem; min-height: 1.2em; border-radius: 999px; font-size: 0.8rem;
    color: var(--muted); background: var(--fill);
  }
  .about { margin: 0; max-width: 30ch; color: var(--muted); font-size: 0.92rem; line-height: 1.55; }

  /* Rows as in a phone's settings: a round icon, the words, and where it goes. */
  .rows { display: flex; flex-direction: column; overflow: hidden; border-radius: 18px; background: var(--fill); }
  .row {
    display: flex; align-items: center; gap: 0.9rem; width: 100%; padding: 0.75rem 0.9rem; border: none; border-radius: 0;
    text-align: left; text-decoration: none; font-size: 0.98rem; color: var(--fg); background: none;
  }
  .row + .row { border-top: 1px solid color-mix(in srgb, var(--muted) 18%, transparent); }
  .row:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .round {
    display: grid; place-items: center; flex-shrink: 0; width: 38px; height: 38px; border-radius: 50%;
    color: color-mix(in srgb, var(--accent) 85%, var(--fg)); background: color-mix(in srgb, var(--accent) 13%, transparent);
  }
  .words { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 0.1rem; }
  .words small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 0.8rem; }
  .end { display: grid; color: var(--muted); }

  :global(html.mobile) img { width: 88px; height: 88px; }
  :global(html.mobile) h3 { font-size: 1.5rem; }
  :global(html.mobile) .about { font-size: 1rem; }
  :global(html.mobile) .row { min-height: 64px; font-size: 1.05rem; }
</style>
