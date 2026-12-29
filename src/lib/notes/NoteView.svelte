<script lang="ts">
  import { loadedRenderer, loadRenderer } from './load'
  import { mayBeMarkdown } from './syntax'

  // A note as it reads: its Markdown and math rendered. A plain one is just its words.
  let {
    text,
    links = false,
  }: {
    text: string
    /** Whether its links can be pressed: not where the note is part of a button. */
    links?: boolean
  } = $props()

  function draw(el: HTMLElement) {
    const source = text
    el.textContent = source
    el.classList.add('plain')
    if (!mayBeMarkdown(source)) return
    let gone = false
    const show = (renderer: NonNullable<ReturnType<typeof loadedRenderer>>) => {
      if (gone) return
      el.replaceChildren(renderer.renderNote(source, links))
      el.classList.remove('plain')
    }
    const ready = loadedRenderer()
    if (ready) show(ready)
    else loadRenderer().then(show, (e) => console.error('Could not show the note formatted', e))
    return () => (gone = true)
  }

  // A link opens in the browser: followed here, it would put the page over the app.
  async function open(e: MouseEvent) {
    const link = (e.target as Element).closest('a')
    if (!link) return
    e.preventDefault()
    e.stopPropagation()
    const { openLink } = await import('../platform/links')
    openLink(link.getAttribute('href') ?? '')
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<span class="md" onclick={open} {@attach draw}></span>

<style>
  /* (:global, as the class is put on by script.) */
  :global(.md.plain) { white-space: pre-wrap; }
</style>
