<script lang="ts">
  import { t, locale } from '../i18n'
  import type { ReleaseNotes } from './changelog'

  let { releases }: { releases: ReleaseNotes[] } = $props()

  // The notes themselves are in English, as CHANGELOG.md has them; their headings are in the reader's language.
  const GROUPS: Record<string, string> = { New: t('upd.groupNew'), Improved: t('upd.groupImproved'), Fixed: t('upd.groupFixed') }

  function when(date: string | null): string {
    if (!date) return ''
    const d = new Date(`${date}T12:00:00`)
    return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })
  }
</script>

<div class="notes">
  {#each releases as r (r.version)}
    <section>
      {#if releases.length > 1}
        <h3>{t('upd.version', { version: r.version })}{#if r.date}<span class="date">{when(r.date)}</span>{/if}</h3>
      {/if}
      {#each r.groups as g, i (i)}
        {#if g.title}<h4 class={g.title.toLowerCase()}>{GROUPS[g.title] ?? g.title}</h4>{/if}
        <ul>
          {#each g.items as item, j (j)}<li>{item}</li>{/each}
        </ul>
      {/each}
    </section>
  {/each}
</div>

<style>
  /* Each version a card of its own; what is new, improved and fixed in it under a small label in a colour of its own. */
  .notes { display: flex; flex-direction: column; gap: 0.8rem; text-align: left; font-size: 0.9rem; line-height: 1.5; }
  section { padding: 0.9rem 1rem 0.8rem; border-radius: 16px; background: color-mix(in srgb, var(--fg) 5%, transparent); }
  h3 { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0.2rem 0.6rem; margin: 0 0 0.4rem; font-size: 1rem; }
  .date { color: var(--muted); font-size: 0.8rem; font-weight: normal; }
  h4 {
    width: fit-content; margin: 0.8rem 0 0.35rem; padding: 0.15rem 0.6rem; border-radius: 999px;
    font-size: 0.72rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase;
    --tone: var(--accent); color: color-mix(in srgb, var(--tone) 80%, var(--fg)); background: color-mix(in srgb, var(--tone) 14%, transparent);
  }
  h4.improved { --tone: #3b82f6; }
  h4.fixed { --tone: #10a37f; }
  h3 + h4, section > h4:first-child { margin-top: 0.3rem; }
  ul { margin: 0; padding-left: 1.1rem; }
  li { margin: 0.3rem 0; }
  li::marker { color: var(--muted); }

  :global(html.mobile) .notes { font-size: 1rem; }
</style>
