<script lang="ts">
  import { onMount } from 'svelte'
  import { t, lang, locale } from '../i18n'
  import Icon from '../ui/Icon.svelte'
  import PillSelect from '../ui/PillSelect.svelte'
  import {
    baseLang,
    hasAndroidEngines,
    androidEngines,
    setAndroidEngine,
    openAndroidSpeechSettings,
    type AndroidEngine,
  } from '../reader/speech'
  import { settings, updateSettings } from './settings.svelte'
  import {
    packs,
    voicesHere,
    loadPacks,
    downloadPack,
    cancelPack,
    deletePack,
    engineName,
    voiceName,
    localSpeaker,
    LOCAL,
    type VoicePack,
  } from '../reader/voices.svelte'

  const speaker = voicesHere ? localSpeaker() : null
  let engines = $state<AndroidEngine[]>([])

  onMount(() => {
    if (voicesHere) void loadPacks()
    if (hasAndroidEngines) void androidEngines().then((list) => (engines = list))
    return () => speaker?.stop()
  })

  const engineOptions = $derived([
    { id: '', label: t('voices.androidDefault') },
    ...engines.map((e) => ({ id: e.id, label: e.name })),
  ])

  function pickEngine(pkg: string) {
    updateSettings({ speechEngine: pkg })
    setAndroidEngine(pkg)
  }

  const names = new Intl.DisplayNames([locale], { type: 'language' })
  const langName = (tag: string) => {
    try {
      return names.of(tag) ?? tag
    } catch {
      return tag
    }
  }

  /** Packs that speak the app's language first, multi-voice packs before single Piper voices. */
  const sorted = $derived(
    [...packs.list].sort((a, b) => {
      const speaksApp = (p: VoicePack) =>
        p.langs.includes(lang) || p.voices.some((v) => baseLang(v.lang) === lang)
      const rank = (p: VoicePack) => {
        if (p.engine === 'piper') return speaksApp(p) ? 2 : 3
        return speaksApp(p) && !p.langs.length ? 0 : 1
      }
      return rank(a) - rank(b) || langName(a.voices[0]!.lang).localeCompare(langName(b.voices[0]!.lang), locale)
    }),
  )

  const languages = (p: VoicePack) =>
    p.langs.length
      ? t('voices.languages', { n: p.langs.length })
      : [...new Set(p.voices.map((v) => langName(baseLang(v.lang))))].join(', ')
  /** A voice of many languages says its sample in the app's language. */
  const sampleLang = (p: VoicePack, v: { lang: string }) =>
    p.langs.length ? (p.langs.includes(lang) ? lang : 'en') : v.lang

  const SAMPLES: Record<string, string> = {
    en: 'Once upon a time, in a quiet town by the sea, there lived a girl who loved to read.',
    fr: 'Il était une fois, dans une petite ville au bord de la mer, une fille qui adorait lire.',
    ru: 'Жила-была в тихом городке у моря девочка, которая очень любила читать.',
    ro: 'A fost odată, într-un orășel liniștit de lângă mare, o fată care iubea să citească.',
    de: 'Es war einmal in einer stillen Stadt am Meer ein Mädchen, das sehr gern las.',
    es: 'Había una vez, en un pueblo tranquilo junto al mar, una niña a la que le encantaba leer.',
    it: "C'era una volta, in una tranquilla città sul mare, una ragazza che amava leggere.",
    pl: 'Dawno temu, w cichym miasteczku nad morzem, żyła dziewczyna, która uwielbiała czytać.',
    pt: 'Era uma vez, numa cidade tranquila à beira-mar, uma menina que adorava ler.',
    hi: 'एक समय की बात है, समुद्र के किनारे एक शांत शहर में एक लड़की रहती थी जिसे पढ़ना बहुत पसंद था।',
  }

  let trying = $state<string | null>(null)
  let tryFailed = $state('')

  function listen(p: VoicePack, voice: { id: string; lang: string }) {
    if (!speaker) return
    if (trying === voice.id) {
      speaker.stop()
      trying = null
      return
    }
    tryFailed = ''
    trying = voice.id
    speaker.onDone = () => (trying = null)
    speaker.onError = (message) => {
      tryFailed = message
      trying = null
    }
    const said = sampleLang(p, voice)
    const text = SAMPLES[baseLang(said)] ?? SAMPLES.en!
    speaker.speak([{ id: 'sample', text }], { rate: 1, pitch: 1, voice: LOCAL + voice.id, lang: said })
  }
</script>

{#if hasAndroidEngines}
  <section>
    <h3>{t('voices.androidTitle')}</h3>
    {#if engines.length > 0}
      <div class="pick">
        <span>{t('voices.androidEngine')}</span>
        <PillSelect value={settings.speechEngine} options={engineOptions} label={t('voices.androidEngine')} onchange={pickEngine} />
      </div>
    {/if}
    <p class="note">{t('voices.androidNote')}</p>
    <button class="action" onclick={openAndroidSpeechSettings}>{t('voices.androidSettings')}</button>
  </section>
{/if}

{#if voicesHere}
  <section>
    <h3>{t('voices.title')}</h3>
    <p class="note">{t('voices.intro')}</p>
    <ul>
      {#each sorted as p (p.id)}
        {@const progress = packs.progress[p.id]}
        <li>
          <div class="head">
            <span class="who">
              <strong>
                {p.engine === 'piper'
                  ? p.voices[0]!.name
                  : p.id.startsWith('kokoro-ru')
                    ? `${engineName(p)} · ${p.voices.map((v) => v.name).join(', ')}`
                    : engineName(p)}
              </strong>
              <span class="sub">
                {languages(p)} · {p.engine === 'piper' ? t('voices.piper') : t('voices.count', { n: p.voices.length })}
                {#if p.engine === 'kokoro'}· {p.id.includes('fp32') || p.id === 'kokoro-multi-lang-v1_0' ? t('voices.fullSize') : t('voices.small')}{/if}
                · {t('voices.mb', { n: p.size })}
              </span>
            </span>
            {#if progress !== undefined}
              <span class="bar" style:--done="{Math.round(progress * 100)}%" aria-label={t('voices.downloading')}></span>
              <button onclick={() => cancelPack(p.id)}>{t('ui.cancel')}</button>
            {:else if p.installed}
              <button class="quiet" onclick={() => deletePack(p.id)} title={t('ui.delete')} aria-label={t('ui.delete')}>
                <Icon name="trash" size={16} />
              </button>
            {:else}
              <button class="primary" onclick={() => downloadPack(p.id)}>{t('voices.download')}</button>
            {/if}
          </div>
          {#if p.installed}
            <div class="voices">
              {#each p.voices as v (v.id)}
                <button class="voice" class:on={trying === v.id} onclick={() => listen(p, v)} title={t('voices.listen')}>
                  <Icon name={trying === v.id ? 'pause' : 'play'} size={12} />
                  {voiceName(v.name)}{#if p.engine === 'kokoro'}<span class="lang">{langName(v.lang)}</span>{/if}
                </button>
              {/each}
            </div>
          {/if}
          {#if packs.failed[p.id]}<p class="error" role="alert">{t('voices.failed', { reason: packs.failed[p.id]! })}</p>{/if}
        </li>
      {/each}
    </ul>
    {#if tryFailed}<p class="error" role="alert">{tryFailed}</p>{/if}
  </section>
{/if}

<style>
  .pick { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.55rem; }
  .pick > span:first-child { flex-shrink: 0; }
  /* An engine's long name ends in "…" instead of running off the card. */
  .pick :global(.select) { min-width: 0; }
  .action { margin-top: 0.25rem; }
  .note { margin: 0 0 0.8rem; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.35rem; }
  li { padding: 0.55rem 0; border-top: 1px solid color-mix(in srgb, var(--muted) 18%, transparent); }
  li:first-child { border-top: none; }
  .head { display: flex; align-items: center; gap: 0.75rem; }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1rem; }
  .who strong { font-weight: 600; }
  .sub { color: var(--muted); font-size: 0.8rem; line-height: 1.35; }
  .bar {
    width: 90px; height: 6px; border-radius: 3px; flex-shrink: 0;
    background: linear-gradient(to right, var(--accent) var(--done), color-mix(in srgb, var(--fg) 10%, transparent) var(--done));
  }
  button {
    flex-shrink: 0; padding: 0.45rem 0.95rem; border: none; border-radius: 999px; font-size: 0.85rem; font-weight: 550;
    background: color-mix(in srgb, var(--fg) 8%, transparent);
  }
  button:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 13%, transparent); }
  button.primary, button.primary:hover { color: #fff; background: var(--accent); }
  button.quiet { display: grid; place-items: center; width: 34px; height: 34px; padding: 0; background: none; color: var(--muted); }
  button.quiet:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 14%, transparent); }
  .voices { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.5rem; }
  .voice { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.7rem; font-size: 0.8rem; font-weight: 500; }
  .voice.on { color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); }
  .lang { color: var(--muted); font-weight: 400; }
  .error { margin: 0.4rem 0 0; color: var(--danger); font-size: 0.8rem; }
</style>
