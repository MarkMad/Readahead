<script lang="ts">
  import type { Snippet } from 'svelte'
  import { t } from '../i18n'
  import Icon from './Icon.svelte'

  // Around a password's <input>: a button that shows what is typed. The one Windows' web view puts there by itself moves
  // the cursor to the end and takes the focus away, and other systems have none.
  let { children }: { children: Snippet } = $props()

  let box: HTMLElement
  let shown = $state(false)

  function toggle() {
    const input = box.querySelector('input')!
    const typing = document.activeElement === input
    const { selectionStart, selectionEnd, selectionDirection } = input
    shown = !shown
    input.type = shown ? 'text' : 'password'
    if (!typing) return
    input.focus()
    input.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? 'none')
  }
</script>

<div class="reveal" bind:this={box}>
  {@render children()}
  <!-- Pressing it leaves the focus where it is, so a phone's keyboard stays open too. -->
  <button type="button" title={shown ? t('ui.conceal') : t('ui.reveal')} aria-label={shown ? t('ui.conceal') : t('ui.reveal')} onmousedown={(e) => e.preventDefault()} onclick={toggle}>
    <Icon name={shown ? 'eyeOff' : 'eye'} size={18} />
  </button>
</div>

<style>
  .reveal { position: relative; display: flex; width: 100%; }
  .reveal :global(input) { flex: 1; min-width: 0; margin: 0 !important; padding-right: 2.7rem !important; }
  .reveal :global(input::-ms-reveal) { display: none; }
  button {
    position: absolute; top: 0; bottom: 0; right: 0; display: grid; place-items: center; width: 2.6rem; padding: 0;
    border: none; background: none; color: var(--muted);
  }
  button:hover { background: none; color: var(--fg); }
  /* Nothing to show yet. */
  .reveal:has(:global(input:placeholder-shown)) button { display: none; }
</style>
