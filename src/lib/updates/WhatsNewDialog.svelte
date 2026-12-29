<script lang="ts">
  import Dialog from '../ui/Dialog.svelte'
  import type { ReleaseNotes } from './changelog'
  import ReleaseNotesList from './ReleaseNotesList.svelte'
  import StarLink from './StarLink.svelte'

  // What changed, version by version. With an update waiting, its button (Update) is the dialog's main one; ✕ is
  // "later".
  let {
    title,
    releases,
    onClose,
    action = null,
  }: {
    title: string
    releases: ReleaseNotes[]
    onClose: () => void
    /** The main button, at the right of the bar (Update, for an update that is available). */
    action?: { label: string; run: () => void; disabled?: boolean } | null
  } = $props()
</script>

<Dialog {title} {onClose} action={action ?? undefined} width={480}>
  <StarLink />
  <ReleaseNotesList {releases} />
</Dialog>
