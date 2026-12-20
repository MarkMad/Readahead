<script lang="ts">
  import { t } from '../i18n'
  import { onMount, untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'

  // Naming a folder (or something else with a short name): one field, so a phone docks it at the bottom, over the
  // keyboard (ui/Dialog's compact).
  let {
    title,
    confirmLabel,
    initial = '',
    label = t('lib.folderName'),
    maxlength = 60,
    onSave,
    onCancel,
  }: {
    title: string
    confirmLabel: string
    initial?: string
    /** What is being named. */
    label?: string
    maxlength?: number
    /** Rejects with the reason when the name is not accepted. */
    onSave: (name: string) => Promise<unknown>
    onCancel: () => void
  } = $props()

  let name = $state(untrack(() => initial))
  let error = $state('')
  let input: HTMLInputElement

  // Focused without scrolling: the dialog is still coming in (from below the screen, on a phone) and the page under it
  // would scroll to bring the field into view.
  onMount(() => {
    input.focus({ preventScroll: true })
    input.select()
  })

  async function save() {
    try {
      await onSave(name)
    } catch (e) {
      error = String(e)
    }
  }
</script>

<Dialog {title} compact width={400} onClose={onCancel} action={{ label: confirmLabel, run: save, disabled: !name.trim() }}>
  <div class="field">
    <input
      class="filled"
      class:bad={error}
      type="text"
      bind:this={input}
      bind:value={name}
      oninput={() => (error = '')}
      onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), name.trim() && save())}
      {maxlength}
      placeholder={label}
      aria-label={label}
      enterkeyhint="done"
    />
    {#if error}<p role="alert">{error}</p>{/if}
  </div>
</Dialog>

<style>
  .field { display: flex; flex-direction: column; gap: 0.45rem; }
  .field .filled.bad { box-shadow: inset 0 -2px 0 var(--danger); }
  p { margin: 0; padding-left: 0.2rem; font-size: 0.82rem; color: var(--danger); }
</style>
