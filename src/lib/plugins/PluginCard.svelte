<script lang="ts">
  import { slide } from 'svelte/transition'
  import { invoke } from '@tauri-apps/api/core'
  import { t } from '../i18n'
  import type { Key } from '../i18n/en'
  import Icon from '../ui/Icon.svelte'
  import { animDuration } from '../ui/motion'
  import { settings } from '../settings/settings.svelte'
  import { inWords } from './permissions'
  import PluginSettings from './PluginSettings.svelte'
  import { missing, pluginUrl, setPluginEnabled, shortDescription, valuesOf, type Plugin } from './plugins'
  import { iconOf, plugins, restartPlugin, setSetting } from './plugins.svelte'

  // One plugin in the settings: what it is, whether it is on, and, opened, its settings and what it may do.
  let { plugin: p, onAgree, onRemove }: { plugin: Plugin; onAgree: () => void; onRemove: () => void } = $props()

  let open = $state(false)
  const m = $derived(p.manifest)
  const status = $derived(plugins.status[p.id])
  const errors = $derived(plugins.errors[p.id] ?? [])
  const about = $derived(p.builtin ? t(`plug.own.${p.id}.about` as Key) : shortDescription(p.readme))
  /** One of the app's own shows the icon of what it adds. */
  const icon = $derived.by(() => {
    const page = p.builtin && plugins.pages.find((x) => x.plugin === p.id)
    return page ? iconOf(page) : 'puzzle'
  })
  const more = $derived(missing(p).length > 0)
  const usesFolder = $derived(p.granted.includes('fs:folder'))
</script>

<div class="card" class:off={!p.enabled}>
  <div class="head">
    <span class="picture">
      {#if p.banner}<img src={pluginUrl(p, `banner.png?${m?.version}`)} alt="" />{:else}<Icon name={icon} size={24} />{/if}
    </span>
    <span class="who">
      <strong>{m?.name ?? p.id}</strong>
      {#if m}<span class="sub">{m.version}{#if m.author}{' · '}{m.author}{/if}{#if status === 'starting'}{' · '}{t('plug.starting')}{/if}</span>{/if}
      {#if about}<span class="about">{about}</span>{/if}
    </span>
    <button class="ghost nav" class:turned={open} aria-expanded={open} title={t('plug.settings')} aria-label={t('plug.settings')} onclick={() => (open = !open)}>
      <Icon name="chevron" size={18} />
    </button>
    <input type="checkbox" role="switch" aria-label={m?.name ?? p.id} checked={p.enabled} disabled={!m} onchange={(e) => void setPluginEnabled(p.id, e.currentTarget.checked)} />
  </div>

  {#if p.error}
    <p class="error">{p.error}</p>
  {:else if more && p.enabled}
    <p class="ask">{t('plug.wantsMore')} <button class="small" onclick={onAgree}>{t('plug.review')}</button></p>
  {:else if status === 'failed'}
    <p class="ask error"><strong>{t('plug.failed')}.</strong> <button class="small" onclick={() => restartPlugin(p.id)}>{t('plug.restart')}</button></p>
  {/if}
  {#if errors.length}
    <details class="errors">
      <summary>{t('plug.problems', { n: errors.length })}</summary>
      <pre>{errors.join('\n\n')}</pre>
    </details>
  {/if}

  {#if open}
    <div class="more" transition:slide={{ duration: animDuration(200) }}>
      {#if m?.settings.length}
        <PluginSettings settings={m.settings} values={valuesOf(p)} onchange={(key, value) => setSetting(p, key, value)} />
      {/if}
      {#if usesFolder}
        <div class="folder">
          <span class="who"><span>{t('plug.folder')}</span><span class="sub">{p.folder ?? t('plug.noFolder')}</span></span>
          <button class="small" disabled={!p.enabled} onclick={() => void invoke('plugin_choose_folder', { id: p.id }).catch(console.error)}>{t('plug.pickFolder')}</button>
        </div>
      {/if}
      <div class="may">
        {#if p.builtin}<span class="sub">{t(`plug.own.${p.id}.note` as Key)}</span>
        {:else if p.granted.length}
          <span class="sub">{t('plug.can')}</span>
          <ul>
            {#each p.granted as g (g)}
              {@const words = inWords(g)}
              <li><Icon name={words.icon} size={15} /><span>{words.text}</span></li>
            {/each}
          </ul>
        {:else}<span class="sub">{t('plug.canNothing')}</span>{/if}
      </div>
      {#if !p.builtin}<div class="foot">
        {#if p.devPath}<span class="sub path" title={p.devPath}><Icon name="folder" size={14} />{p.devPath}</span>{/if}
        <button class="small danger" onclick={onRemove}><Icon name="trash" size={15} />{t('plug.remove')}</button>
      </div>{/if}
    </div>
  {/if}
</div>

<style>
  .card { padding: 0.75rem 0.85rem; border-radius: 12px; background: color-mix(in srgb, var(--fg) 4.5%, transparent); }
  .head { display: flex; align-items: center; gap: 0.8rem; }
  .picture {
    display: grid; place-items: center; flex-shrink: 0; width: 84px; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden;
    background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--muted);
  }
  .picture img { width: 100%; height: 100%; object-fit: cover; }
  .off .picture, .off .who { opacity: 0.6; }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
  .who strong { font-weight: 600; }
  .sub { color: var(--muted); font-size: 0.8rem; line-height: 1.4; overflow-wrap: anywhere; }
  .about { font-size: 0.82rem; line-height: 1.4; }
  .head .nav { flex-shrink: 0; width: 32px; padding: 0; justify-content: center; color: var(--muted); }
  .head .nav > :global(svg) { transition: rotate 200ms ease; }
  .head .nav.turned > :global(svg) { rotate: 90deg; }
  .ask, .card > .error { margin: 0.65rem 0 0; font-size: 0.84rem; line-height: 1.5; }
  .error { color: var(--danger); overflow-wrap: anywhere; }
  .errors { margin-top: 0.55rem; font-size: 0.8rem; color: var(--muted); }
  .errors summary { cursor: pointer; }
  .errors pre {
    margin: 0.4rem 0 0; padding: 0.6rem 0.7rem; max-height: 180px; overflow: auto; border-radius: 8px; font-size: 0.75rem; white-space: pre-wrap;
    overflow-wrap: anywhere; color: var(--fg); background: color-mix(in srgb, var(--fg) 6%, transparent); user-select: text;
  }
  .more { display: flex; flex-direction: column; gap: 0.95rem; margin-top: 0.8rem; padding-top: 0.85rem; border-top: 1px solid color-mix(in srgb, var(--muted) 18%, transparent); }
  .folder { display: flex; align-items: center; gap: 0.75rem; }
  .may { display: flex; flex-direction: column; gap: 0.4rem; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.3rem; }
  li { display: flex; gap: 0.5rem; font-size: 0.82rem; line-height: 1.4; }
  li > :global(svg) { flex-shrink: 0; margin-top: 0.1rem; color: var(--muted); }
  .foot { display: flex; align-items: center; gap: 0.75rem; }
  .path { display: flex; align-items: center; gap: 0.35rem; min-width: 0; }
  .path > :global(svg) { flex-shrink: 0; }
  .small {
    display: inline-flex; align-items: center; gap: 0.35rem; flex-shrink: 0; padding: 0.35rem 0.8rem; border: none; border-radius: 999px;
    font-size: 0.8rem; font-weight: 550; color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  .small:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  .small.danger { margin-left: auto; background: none; color: var(--muted); }
  .small.danger:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 14%, transparent); }
</style>
