<script lang="ts">
  import { t } from '../i18n'
  import { untrack } from 'svelte'
  import Icon from '../ui/Icon.svelte'
  import Sheet from '../ui/Sheet.svelte'
  import CharacterList from './CharacterList.svelte'
  import { isPassage, mentionedIn, type Character } from './characters'

  // Over a selection: who the selected words could be, found among the book's characters, with a new one a tap away.
  let {
    characters,
    words,
    pageOf,
    onAdd,
    onEdit,
    onAlias,
    onPassage,
    onJump,
    onClose,
  }: {
    characters: Character[]
    words: string
    pageOf: (progress: number | null) => string
    onAdd: (name: string) => void
    onEdit: (c: Character) => void
    onAlias: (c: Character, alias: string) => void
    onPassage: (c: Character) => void
    onJump: (cfi: string) => void
    onClose: () => void
  } = $props()

  // A name is looked for; a longer passage is not a name: everyone is listed, those it mentions first.
  const passage = untrack(() => isPassage(words))
  let query = $state(untrack(() => (passage ? '' : words)))
  const listed = $derived.by(() => {
    if (!passage) return characters
    const named = mentionedIn(words, characters)
    return [...named, ...characters.filter((c) => !named.includes(c))]
  })
</script>

<!-- Escape is the reader's: it closes what is on top. -->
<Sheet label={t('chr.characters')} {onClose} escape={false} layer={46} width={520}>
  <div class="body">
    <header>
      <Icon name="person" size={18} />
      <h2>{passage ? t('chr.addTo') : t('chr.characters')}</h2>
      <button class="close" aria-label={t('ui.close')} onclick={onClose}><Icon name="close" size={16} /></button>
    </header>
    {#if passage}<p class="quote">{words}</p>{/if}
    <div class="scroll">
      <CharacterList characters={listed} bind:query {words} {pageOf} {onAdd} {onEdit} {onAlias} {onPassage} {onJump} />
    </div>
  </div>
</Sheet>

<style>
  .body { display: flex; flex-direction: column; gap: 0.5rem; min-height: 0; padding: 0 0.8rem 0.7rem; }
  header { display: flex; align-items: center; gap: 0.5rem; padding-left: 0.3rem; color: var(--accent); }
  h2 { flex: 1; margin: 0; font-size: 1rem; color: var(--fg); }
  .close { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: none; border-radius: 50%; color: var(--muted); }
  .quote {
    margin: 0 0.3rem; padding-left: 0.6rem; border-left: 3px solid var(--accent); color: var(--muted); font-size: 0.85rem; line-height: 1.4;
    display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; flex-shrink: 0;
  }
  .scroll { min-height: 0; overflow-y: auto; }
</style>
