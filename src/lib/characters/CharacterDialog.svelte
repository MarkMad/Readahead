<script lang="ts">
  import { t } from '../i18n'
  import { onMount, untrack } from 'svelte'
  import Dialog from '../ui/Dialog.svelte'
  import Icon from '../ui/Icon.svelte'
  import { hueOf, initials, quotesOf, withoutQuote, type Character } from './characters'

  // Adding a character, or changing one: their name, who they are, the other names they go by (as chips), and the
  // quotes kept for them (in ui/Dialog: the whole screen on a phone, a card on a computer).
  let {
    character,
    isNew,
    quote = '',
    onSave,
    onDelete,
    onCancel,
  }: {
    character: Character
    isNew: boolean
    /** The words they were added from, shown for context. */
    quote?: string
    onSave: (c: Character) => void
    onDelete?: () => void
    onCancel: () => void
  } = $props()

  const start = untrack(() => character)
  let name = $state(start.name)
  let about = $state(start.about)
  let others = $state(start.aliases.split('\n').map((a) => a.trim()).filter(Boolean))
  let typed = $state('')
  let kept = $state(start)
  let first: HTMLInputElement
  let second: HTMLTextAreaElement

  const badge = $derived(initials(name))
  const hue = $derived(hueOf(name))

  // A name already in from the selection: straight on to who they are, at the end of what is written (where an added
  // passage is).
  onMount(() => {
    // (Without scrolling: the dialog is still coming in, and the page under it would scroll to the field.)
    if (!start.name) return first.focus({ preventScroll: true })
    second.focus({ preventScroll: true })
    second.setSelectionRange(about.length, about.length)
    second.scrollTop = second.scrollHeight
  })

  /** The name typed in the chips' field becomes a chip (Enter, a comma, or leaving the field). */
  function addOther() {
    const n = typed.replace(/,/g, ' ').trim()
    typed = ''
    if (n && n !== name.trim() && !others.some((o) => o.toLowerCase() === n.toLowerCase())) others = [...others, n]
  }

  function save() {
    if (!name.trim()) return first.focus()
    addOther()
    onSave({ ...kept, name: name.trim(), aliases: others.join('\n'), about: about.trim() })
  }

  function chipKey(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addOther()
    } else if (e.key === 'Backspace' && !typed && others.length) others = others.slice(0, -1)
  }
</script>

<Dialog title={isNew ? t('chr.new') : t('chr.edit')} onClose={onCancel} action={{ label: t('ui.save'), run: save }}>
  <div class="who" style="--h: {hue}">
    <span class="badge" class:blank={!badge}>{#if badge}{badge}{:else}<Icon name="person" size={28} />{/if}</span>
    <input
      bind:this={first}
      class="name"
      type="text"
      bind:value={name}
      maxlength="200"
      placeholder={t('chr.name')}
      aria-label={t('chr.name')}
      enterkeyhint="next"
      onkeydown={(e) => e.key === 'Enter' && !e.ctrlKey && (e.preventDefault(), second.focus())}
    />
    {#if quote && quote !== name}<p class="from">from “{quote}”</p>{/if}
  </div>

  <label class="field">
    <span class="field-label">{t('chr.who')}</span>
    <textarea class="filled" bind:this={second} bind:value={about} rows="5" maxlength="5000" placeholder={t('chr.whoExample')}></textarea>
  </label>

  <div class="field">
    <label class="field-label" for="also-called">{t('chr.alsoCalled')}</label>
    <div class="chips filled">
      {#each others as o, i (o)}
        <span class="chip">
          {o}
          <button type="button" aria-label={t('chr.removeName', { name: o })} onclick={() => (others = others.filter((_, j) => j !== i))}><Icon name="close" size={13} /></button>
        </span>
      {/each}
      <input
        id="also-called"
        type="text"
        bind:value={typed}
        maxlength="200"
        placeholder={others.length ? t('chr.anotherName') : t('chr.aliasExample')}
        enterkeyhint="done"
        onkeydown={chipKey}
        onblur={addOther}
      />
    </div>
  </div>

  {#if quotesOf(kept).length}
    <div class="field">
      <span class="field-label">{t('chr.quotes')}</span>
      <ul class="quotes">
        {#each quotesOf(kept) as q (q.cfi)}
          <li>
            <span class="q">{q.text}</span>
            <button type="button" aria-label={t('chr.removeQuote')} title={t('chr.removeQuote')} onclick={() => (kept = withoutQuote(kept, q.cfi))}>
              <Icon name="close" size={14} />
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if onDelete}
    <button type="button" class="delete" onclick={onDelete}><Icon name="trash" size={17} /> {t('chr.delete')}</button>
  {/if}
</Dialog>

<style>
  /* Their badge, in a colour of their own, and the name under it, large. */
  .who { display: flex; flex-direction: column; align-items: center; gap: 0.6rem; }
  .badge {
    display: grid; place-items: center; width: 76px; height: 76px; border-radius: 50%; font-size: 1.7rem; font-weight: 600; letter-spacing: 0.02em;
    color: color-mix(in srgb, hsl(var(--h) 65% 55%) 80%, var(--fg)); background: color-mix(in srgb, hsl(var(--h) 60% 50%) 20%, transparent);
    transition: background 300ms ease, color 300ms ease;
  }
  .badge.blank { color: var(--muted); background: var(--fill); }
  .name {
    width: 100%; box-sizing: border-box; padding: 0.35rem 0.5rem; border: none; border-bottom: 2px solid transparent; border-radius: 0;
    font: inherit; font-size: 1.4rem; font-weight: 600; text-align: center; color: var(--fg); background: none; outline: none;
    transition: border-color 200ms ease;
  }
  .name:focus { border-bottom-color: var(--accent); }
  .name::placeholder { color: color-mix(in srgb, var(--muted) 70%, transparent); }
  .from {
    margin: -0.3rem 0 0; max-width: 100%; color: var(--muted); font-size: 0.8rem; font-style: italic; text-align: center;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }

  /* The fields are ui/Dialog's filled ones. */
  .field { display: flex; flex-direction: column; gap: 0.4rem; }
  textarea { min-height: 7.5em; resize: none; line-height: 1.55; }

  .chips.filled { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; padding: 0.5rem 0.6rem; min-height: 48px; }
  .chip {
    display: inline-flex; align-items: center; gap: 0.15rem; padding: 0.3rem 0.25rem 0.3rem 0.7rem; border-radius: 999px;
    font-size: 0.88rem; background: color-mix(in srgb, var(--fg) 9%, var(--bg));
    border: 1px solid color-mix(in srgb, var(--muted) 25%, transparent); animation: pop 180ms ease-out;
  }
  @keyframes pop { from { scale: 0.85; opacity: 0; } }
  .chip button { display: grid; place-items: center; width: 22px; height: 22px; min-height: 0; padding: 0; border: none; border-radius: 50%; color: var(--muted); background: none; }
  .chip button:hover { color: var(--fg); background: var(--fill); }
  .chips input { flex: 1; min-width: 8rem; padding: 0.3rem 0.2rem; border: none; font: inherit; font-size: 0.95rem; color: var(--fg); background: none; outline: none; }

  .quotes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; }
  .quotes li {
    display: flex; align-items: flex-start; gap: 0.4rem; padding: 0.55rem 0.35rem 0.55rem 0.8rem; border-radius: 14px;
    background: var(--fill); border-left: 3px solid color-mix(in srgb, var(--accent) 70%, transparent);
  }
  .q {
    flex: 1; min-width: 0; font-size: 0.88rem; font-style: italic; line-height: 1.45; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  }
  .quotes button { display: grid; place-items: center; flex-shrink: 0; width: 28px; height: 28px; min-height: 0; padding: 0; border: none; border-radius: 50%; color: var(--muted); background: none; }

  .delete {
    display: flex; align-items: center; justify-content: center; gap: 0.5rem; margin-top: 0.3rem; padding: 0.75rem; border: none;
    border-radius: 14px; font-size: 0.92rem; color: var(--danger); background: color-mix(in srgb, var(--danger) 9%, transparent);
  }
  .delete:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 15%, transparent); }

  :global(html.mobile) .badge { width: 88px; height: 88px; font-size: 2rem; }
  :global(html.mobile) .name { font-size: 1.6rem; }
  :global(html.mobile) .chips input, :global(html.mobile) .chip { font-size: 1rem; }
  :global(html.mobile) .chip button { width: 28px; height: 28px; }
  :global(html.mobile) .quotes button { width: 36px; height: 36px; }
  :global(html.mobile) .delete { min-height: 50px; font-size: 1rem; }
</style>
