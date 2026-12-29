<script lang="ts" module>
  /** The id of the menu of a picture held (menuState). */
  export const PICTURE_MENU = 'picture'
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../i18n'
  import Icon from './Icon.svelte'
  import Menu from './Menu.svelte'
  import { bookMenu, closeBookMenu, menuAction } from './menuState.svelte'
  import { toBody } from './motion'

  // What can be done with a picture held on a phone. It is over dialogs and the picture viewer, which leave
  // Escape (a phone's Back) to it while it is open.
  let { onSave, onShare }: { onSave: () => void; /** Where there is a way to share. */ onShare?: () => void } = $props()

  onMount(() => () => {
    if (bookMenu.id === PICTURE_MENU) closeBookMenu()
  })
</script>

{#if bookMenu.id === PICTURE_MENU}
  <div class="picture-menu" {@attach toBody}>
    <Menu>
      <button role="menuitem" onclick={menuAction(onSave)}><Icon name="download" size={17} />{t('ui.savePicture')}</button>
      {#if onShare}<button role="menuitem" onclick={menuAction(onShare)}><Icon name="share" size={17} />{t('quote.share')}</button>{/if}
    </Menu>
  </div>
{/if}

<style>
  .picture-menu { display: contents; }
  .picture-menu :global(.popover) { z-index: 130; }
</style>
