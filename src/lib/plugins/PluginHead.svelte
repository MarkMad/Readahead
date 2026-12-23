<script lang="ts">
  import type { Snippet } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import About from './About.svelte'
  import { shortDescription } from './plugins'

  // The top of a plugin's card, in the settings and in the store: its banner, its name, what it does, and at the right
  // what can be done with it (`children`). On a phone only the name is beside the banner: the description goes under
  // both, with what can be done at its end.
  let {
    banner,
    name,
    readme,
    off = false,
    sub,
    children,
  }: {
    /** Where its picture is, if it has one. */
    banner?: string | null
    name: string
    readme: string
    /** It is turned off: paler. */
    off?: boolean
    /** The line under the name: the version, who made it. */
    sub?: Snippet
    children: Snippet
  } = $props()
</script>

<div class="head" class:off>
  <span class="picture">
    {#if banner}<img src={banner} alt="" loading="lazy" referrerpolicy="no-referrer" />{:else}<Icon name="puzzle" size={24} />{/if}
  </span>
  <span class="who">
    <strong>{name}</strong>
    {#if sub}<span class="sub">{@render sub()}</span>{/if}
    {#if shortDescription(readme).length}<span class="about"><About {readme} /></span>{/if}
  </span>
  <span class="control">{@render children()}</span>
</div>

<style>
  .head { display: flex; align-items: center; gap: 0.8rem; }
  .picture {
    display: grid; place-items: center; flex-shrink: 0; width: 84px; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden;
    background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--muted);
  }
  .picture img { width: 100%; height: 100%; object-fit: cover; }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
  .off .picture, .off .who > * { opacity: 0.6; }
  strong { font-weight: 600; }
  .sub { color: var(--muted); font-size: 0.8rem; line-height: 1.4; overflow-wrap: anywhere; }
  .about { font-size: 0.82rem; line-height: 1.4; }
  .control { display: flex; flex-shrink: 0; align-items: center; }

  :global(html.mobile) .head { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 0.1rem 0.8rem; }
  :global(html.mobile) .picture { grid-area: 1 / 1 / span 2; width: 112px; }
  :global(html.mobile) .who { display: contents; }
  :global(html.mobile) strong { grid-area: 1 / 2 / auto / -1; align-self: end; font-size: 1.05rem; line-height: 1.3; }
  :global(html.mobile) .sub { grid-area: 2 / 2 / auto / -1; align-self: start; font-size: 0.85rem; }
  :global(html.mobile) .about { grid-area: 3 / 1 / auto / 3; margin-top: 0.6rem; font-size: 0.92rem; line-height: 1.45; }
  :global(html.mobile) .control { grid-area: 3 / 3; margin-top: 0.6rem; }
</style>
