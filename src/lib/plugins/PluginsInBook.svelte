<script lang="ts">
  import Icon from '../ui/Icon.svelte'
  import PluginSettings from './PluginSettings.svelte'
  import { valuesOf } from './plugins'
  import { iconOf, inBook, runCommand, setSetting } from './plugins.svelte'

  // The plugins' tab in the settings over a book: each one's settings, so they can be changed with the page in sight,
  // and what it can do here.
</script>

{#each inBook() as { plugin: p, things } (p.id)}
  <section>
    <h3>{p.manifest!.name}</h3>
    <div class="settings">
      <PluginSettings settings={p.manifest!.settings} values={valuesOf(p)} onchange={(key, value) => setSetting(p, key, value)} />
    </div>
    {#if things.length}
      <div class="things">
        {#each things as c (`${c.id}/${c.hotkey}/${c.name}`)}
          <button onclick={() => runCommand(c)}><Icon name={iconOf(c)} size={15} /><span>{c.name}</span></button>
        {/each}
      </div>
    {/if}
  </section>
{/each}

<style>
  .settings { display: flex; flex-direction: column; gap: 0.85rem; }
  .things { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .settings:not(:empty) + .things { margin-top: 0.95rem; }
  button {
    display: inline-flex; align-items: center; gap: 0.45rem; max-width: 100%; padding: 0.45rem 0.8rem; border: none; border-radius: 999px;
    font-size: 0.8rem; font-weight: 550; text-align: left; background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  button > :global(svg) { flex-shrink: 0; color: var(--muted); }
  button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
</style>
