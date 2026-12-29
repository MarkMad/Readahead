<script lang="ts">
  import { t } from '../i18n'
  import { openLink } from '../platform/links'
  import Icon from '../ui/Icon.svelte'

  // The first line of What's new and of About. A request, and no more: nothing is given or held back for the star,
  // which GitHub's and the stores' rules would mind.
  const REPO = 'https://github.com/TimurCravtov/Readahead'
</script>

<a class="star" href={REPO} onclick={(e) => (e.preventDefault(), openLink(REPO))}>
  <Icon name="star" size={17} />
  <span>{t('upd.star')}</span>
  <Icon name="external" size={14} />
</a>

<style>
  .star {
    display: flex; flex-shrink: 0; align-items: center; gap: 0.6rem; margin-bottom: 1rem; padding: 0.7rem 0.9rem;
    border-radius: 14px; text-decoration: none; font-weight: 600; color: var(--accent);
    background: color-mix(in srgb, var(--accent) 13%, transparent);
  }
  .star span { flex: 1; }
  .star:hover { background: color-mix(in srgb, var(--accent) 20%, transparent); }
</style>
