<script lang="ts">
  import SettingsPanel from './SettingsPanel.svelte'

  // The library's settings, as a page of their own. (In a book they stay a panel over the page.)
  // The page's name and the way back are in the title bar (Home.svelte).
  /** Go to the library and arrange its widgets; none where it shows none. */
  let { onArrange }: { onArrange?: () => void } = $props()
</script>

<section class="settings">
  <SettingsPanel placement="page" {onArrange} />
</section>

<style>
  .settings { max-width: 920px; margin: 0 auto; }
</style>
