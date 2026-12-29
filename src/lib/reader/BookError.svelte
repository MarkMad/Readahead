<script module lang="ts">
  declare const __APP_VERSION__: string
</script>

<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'

  // Why a book did not open, with a way to pass it on: the copy also says which Readahead and which system it was.
  let { error }: { error: string } = $props()

  let copied = $state(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${error}\nReadahead ${__APP_VERSION__}, ${navigator.userAgent}`)
    } catch (e) {
      return console.error(e) // the message can still be selected
    }
    copied = true
    clearTimeout(timer)
    timer = setTimeout(() => (copied = false), 2000)
  }
  $effect(() => () => clearTimeout(timer))
</script>

<div class="error" role="alert">
  <p>{error}</p>
  <button onclick={copy}><Icon name={copied ? 'check' : 'copy'} size={15} /> {t(copied ? 'reader.errorCopied' : 'reader.copyError')}</button>
</div>

<style>
  .error {
    position: absolute; top: 50%; left: 50%; translate: -50% -50%; z-index: 5; width: min(30rem, calc(100% - 2rem));
    display: grid; justify-items: center; gap: 0.9rem; text-align: center;
  }
  p { margin: 0; color: var(--danger); overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  button {
    display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.5rem 0.9rem; border: 0; border-radius: 10px; font: inherit; font-size: 0.9rem;
    background: color-mix(in srgb, var(--fg) 8%, transparent); color: var(--fg); cursor: pointer;
  }
  button:hover { background: color-mix(in srgb, var(--fg) 13%, transparent); }
</style>
