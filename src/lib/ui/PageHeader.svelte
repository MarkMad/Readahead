<script lang="ts">
  import { headerMark } from '../appIcon/appIcon.svelte'

  let { bar = false }: { bar?: boolean } = $props()
</script>

<!-- The app's mark and name: at the top of the library page, or (a phone) in the title bar. -->
<header class="brand" class:bar>
  <img src={headerMark} alt="" />
  <span>Readahead</span>
</header>

<style>
  .brand { display: flex; align-items: center; gap: 0.75rem; margin-bottom: 1.4rem; user-select: none; }
  img { width: 38px; height: 38px; }
  span { font-size: 1.4rem; font-weight: 650; letter-spacing: -0.01em; }
  .bar, :global(html.mobile) .bar { gap: 0.55rem; margin: 0; }
  .bar img { width: 30px; height: 30px; }
  .bar span { font-size: 1.2rem; }
  /* The buttons beside it come first: a name that touches them goes. */
  @container (max-width: 9rem) { .bar span { display: none; } }
</style>
