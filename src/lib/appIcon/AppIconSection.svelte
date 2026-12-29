<script lang="ts">
  import { t } from '../i18n'
  import { isMobile, isWeb } from '../platform/platform'
  import { settings, updateSettings } from '../settings/settings.svelte'
  import { appIconChoices, applyAppIcon, customPicture, iconUrl, pickOwn } from './appIcon.svelte'
  import type { AppIconName } from './art'

  let file: HTMLInputElement
  let failed = $state(false)

  function pick(name: AppIconName) {
    failed = false
    // The first press with no picture yet, and a press on the one in use, ask for a picture.
    if (name === 'custom' && (!customPicture() || settings.appIcon === 'custom')) return file.click()
    updateSettings({ appIcon: name })
    void applyAppIcon()
  }

  async function picked() {
    const chosen = file.files?.[0]
    file.value = ''
    if (chosen) await pickOwn(chosen).catch(() => (failed = true))
  }
</script>

<section>
  <h3>{t('icon.title')}</h3>
  <div class="icons">
    {#each appIconChoices as name (name)}
      <button class="choice" class:active={settings.appIcon === name} aria-pressed={settings.appIcon === name} onclick={() => pick(name)}>
        {#if iconUrl(name)}<img src={iconUrl(name)} alt="" />{:else}<span class="add">+</span>{/if}
        <span>{t(`icon.${name}`)}</span>
      </button>
    {/each}
  </div>
  <input bind:this={file} type="file" accept="image/*" onchange={picked} hidden />
  {#if failed}<p class="note" role="alert">{t('icon.badPicture')}</p>{/if}
  <p class="note">{t(isWeb ? 'icon.noteWeb' : isMobile ? 'icon.notePhone' : 'icon.noteComputer')}</p>
</section>

<style>
  .icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(5rem, 1fr)); gap: 0.4rem; }
  .choice {
    display: flex; flex-direction: column; align-items: center; gap: 0.35rem; padding: 0.5rem 0.25rem; border: none;
    border-radius: 12px; background: transparent; color: var(--fg); font-size: 0.72rem; text-align: center; cursor: pointer;
  }
  .choice:hover { color: var(--accent); }
  .choice.active { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  img, .add { width: 3rem; height: 3rem; }
  img { object-fit: contain; }
  .add {
    display: grid; place-items: center; border-radius: 12px; font-size: 1.4rem; color: var(--muted);
    border: 1.5px dashed color-mix(in srgb, var(--muted) 55%, transparent);
  }
  .note { margin: 0.6rem 0 0; color: var(--muted); font-size: 0.78rem; }
</style>
