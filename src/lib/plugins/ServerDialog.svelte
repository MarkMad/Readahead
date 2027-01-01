<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../i18n'
  import { mayReach } from '../platform/homeNetwork'
  import Dialog from '../ui/Dialog.svelte'
  import { setPluginServer } from './plugins'

  // The address of the reader's own server for one plugin (`server:own`). The app asks for it, and not the plugin: what
  // is typed here is all that the plugin may then talk to.
  let { id, name, address, onDone }: { id: string; name: string; address: string | null; onDone: (address: string | null) => void } = $props()

  let url = $state(untrack(() => address ?? ''))
  /** What the address is now, however the dialog is closed. */
  let kept = untrack(() => address)
  let error = $state('')

  async function save() {
    try {
      kept = await setPluginServer(id, url)
      // Said, and saved all the same: a server at home that is reached through a VPN takes no permission.
      if (kept && !(await mayReach(kept, true))) return void (error = t('home.networkBlocked'))
      onDone(kept)
    } catch (e) {
      error = String(e)
    }
  }
</script>

<Dialog title={t('plug.serverTitle')} compact width={420} onClose={() => onDone(kept)} action={{ label: t('ui.save'), run: save }}>
  <form onsubmit={(e) => (e.preventDefault(), save())}>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="filled" type="text" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" bind:value={url} oninput={() => (error = '')} placeholder="http://192.168.1.5:7200" aria-label={t('plug.serverAddress')} autofocus />
  </form>
  <p>{t('plug.serverNote', { name })}</p>
  {#if /^\s*http:\/\//i.test(url)}<p>{t('plug.serverHttp')}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</Dialog>

<style>
  p { margin: 0.65rem 0 0; padding-left: 0.2rem; font-size: 0.82rem; line-height: 1.45; color: var(--muted); }
  .error { color: var(--danger); overflow-wrap: anywhere; }
</style>
