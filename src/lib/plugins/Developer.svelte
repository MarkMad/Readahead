<script lang="ts">
  import { t } from '../i18n'
  import { openLink } from '../platform/links'
  import { isOfficial } from './plugins'

  // Who made a plugin: their name, which leads to their website, and whether that is Readahead.
  let { author, url, store }: { author: string; url?: string; store: boolean } = $props()
</script>

{#if url}<button class="link" title={url} onclick={() => openLink(url)}>{author}</button>{:else}{author}{/if}{#if isOfficial(store, author)}<span class="official">{t('plug.official')}</span>{/if}

<style>
  .link { display: inline; min-height: 0; padding: 0; border: none; background: none; font: inherit; color: inherit; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 40%, transparent); text-underline-offset: 2px; }
  .link:hover { color: var(--accent); }
  .official {
    display: inline-block; margin-left: 0.45rem; padding: 0 0.5rem; border-radius: 999px; font-size: 0.72rem; font-weight: 600; white-space: nowrap;
    background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent);
  }
</style>
