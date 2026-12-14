<script lang="ts">
  import { t } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import logo from '../../assets/logo.png'

  let { onAdd }: { onAdd: (e: MouseEvent) => void } = $props()
</script>

<div class="empty">
  <img class="mark" src={logo} alt="" />
  <h1>{t('empty.title')}</h1>
  <p>{t('empty.text')}</p>
  <button class="cta" onclick={onAdd}><Icon name="upload" /> {t('add.title')}</button>
</div>

<style>
  .empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 0.5rem; }
  .mark { width: 84px; height: 84px; margin-bottom: 0.5rem; }
  h1 { margin: 0; font-size: 1.3rem; }
  p { margin: 0 0 1rem; color: var(--muted); }
  .cta {
    display: inline-flex; align-items: center; gap: 0.4rem; height: 40px; padding: 0 1.2rem;
    font-size: 0.95rem; border: none; border-radius: 10px; background: var(--accent); color: #fff;
  }
  .cta:hover { color: #fff; filter: brightness(1.08); }
</style>
