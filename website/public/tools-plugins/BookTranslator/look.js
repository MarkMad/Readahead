export const LOOK = `
  .ra-page.bt-start { padding: 0.75rem 2rem 3rem; gap: 1.15rem; }
  .bt-start h2 { font-size: 0.95rem; margin: 0.25rem 0 0; }
  .bt-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.7rem 1.2rem; }
  .bt-head p { flex: 1 1 18rem; color: var(--muted); margin: 0; }
  .bt-head-actions { display: flex; align-items: center; gap: 0.6rem; flex-shrink: 0; }
  .bt-find { position: relative; width: 240px; }
  .bt-find svg { position: absolute; left: 0.85rem; top: 50%; translate: 0 -50%; color: var(--muted); pointer-events: none; }
  .bt-find input[type='search'] { padding-left: 2.35rem; border-radius: 999px; width: 100%; }

  .bt-btn-ico { display: inline-flex; align-items: center; gap: 0.4rem; white-space: nowrap; }

  .bt-shelf { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 1.4rem 1rem; }
  .bt-start .bt-book { display: flex; flex-direction: column; gap: 0.55rem; min-width: 0; padding: 0; border: none; text-align: left; background: transparent; }
  .bt-start .bt-book:hover { color: inherit; }
  .bt-book > span:last-child { display: block; min-width: 0; }
  .bt-book .bt-name, .bt-book .bt-by { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bt-book .bt-name { font-weight: 600; font-size: 0.9rem; }
  .bt-book .bt-by { font-size: 0.78rem; color: var(--muted); }
  .bt-book .bt-fmt { display: inline-block; margin-top: 0.15rem; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }

  .bt-active { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr)); gap: 0.8rem; }
  .bt-start .bt-active .bt-book {
    flex-direction: row; align-items: center; gap: 0.95rem; width: 100%;
    padding: 0.75rem 0.95rem; border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--fg) 10%, transparent);
    background: color-mix(in srgb, var(--fg) 5%, transparent);
  }
  .bt-start .bt-active .bt-book:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); border-color: color-mix(in srgb, var(--fg) 18%, transparent); }
  .bt-start .bt-active .bt-face { width: 54px; border-radius: 6px; font-size: 0; }
  .bt-start .bt-active .bt-drawn-rule { display: none; }
  .bt-start .bt-active .bt-book > span:last-child { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.15rem; }
  .bt-so-far { display: flex; align-items: center; gap: 0.65rem; margin-top: 0.3rem; font-size: 0.8rem; color: var(--accent); font-variant-numeric: tabular-nums; }
  .bt-so-far .bt-bar { flex: 1; }

  .bt-face {
    position: relative; flex-shrink: 0; display: grid; place-items: center; width: 100%; aspect-ratio: 2 / 3; overflow: hidden; border-radius: 10px; font-size: 0.88rem;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.14), 0 6px 18px rgb(0 0 0 / 0.1); transition: transform 160ms ease, box-shadow 160ms ease;
  }
  .bt-face .bt-drawn {
    position: relative; display: flex; width: 100%; height: 100%; padding: 8% 8% 8% 11%;
    font-family: Georgia, 'Times New Roman', serif; color: rgb(255 252 246 / 0.96);
    background: linear-gradient(175deg, hsl(var(--h) 34% 37%), hsl(var(--h) 36% 29%));
    box-shadow: inset 7px 0 10px rgb(0 0 0 / 0.2), inset 2px 0 0 rgb(255 255 255 / 0.08);
  }
  .bt-drawn-frame {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.45em;
    width: 100%; height: 100%; padding: 10% 8%; text-align: center;
    border: 1px solid rgb(255 255 255 / 0.16); border-radius: 3px;
    overflow: hidden;
  }
  .bt-drawn-title {
    display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical;
    max-width: 100%; overflow: hidden; overflow-wrap: anywhere;
    font-weight: 600; line-height: 1.22;
  }
  .bt-drawn-rule { width: 28%; height: 1px; flex-shrink: 0; background: rgb(255 255 255 / 0.3); }
  .bt-drawn-author {
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    max-width: 100%; overflow: hidden; overflow-wrap: anywhere;
    font-size: 0.68em; line-height: 1.25; letter-spacing: 0.03em; color: rgb(255 252 246 / 0.78);
  }
  .bt-face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; background: var(--bg); }
  @media (hover: hover) { .bt-shelf .bt-book:hover .bt-face { transform: translateY(-3px); box-shadow: 0 2px 4px rgb(0 0 0 / 0.14), 0 12px 28px rgb(0 0 0 / 0.14); } }
  html.no-motion .bt-face { transition: none; }

  /* Translate desk: centered card with clear step progression */
  .ra-page.bt-desk { padding: 0.6rem 1.5rem 3rem; gap: 1rem; overflow-y: auto; }
  .bt-topbar { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; max-width: 680px; width: 100%; margin: 0 auto; }
  .bt-card {
    max-width: 680px; width: 100%; margin: 0 auto; padding: 1.4rem 1.5rem; border-radius: 16px;
    background: color-mix(in srgb, var(--fg) 4%, transparent);
    border: 1px solid color-mix(in srgb, var(--fg) 10%, transparent);
    display: flex; flex-direction: column; gap: 1.15rem;
  }
  .bt-hero { display: flex; align-items: center; gap: 1.1rem; }
  .bt-hero .bt-face { width: 74px; border-radius: 8px; font-size: 0.66rem; }
  .bt-hero-meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 0.25rem; }
  .bt-hero-meta h1 { margin: 0; font-size: 1.12rem; line-height: 1.25; overflow-wrap: anywhere; }
  .bt-hero-meta .bt-sub { color: var(--muted); font-size: 0.86rem; }
  .bt-hero-meta .bt-stats { color: var(--muted); font-size: 0.8rem; font-variant-numeric: tabular-nums; }

  .bt-lang-grid { display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; gap: 0.6rem; }
  .bt-lang-grid > * { min-width: 0; }
  .bt-lang-grid select { width: 100%; }
  .bt-swap-btn { margin-bottom: 0.1rem; }

  .bt-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 0.8rem; padding: 0.55rem 0.75rem; border-radius: 10px; background: color-mix(in srgb, var(--fg) 4%, transparent); }
  .bt-toggle-row label { flex: 1; font-size: 0.9rem; cursor: pointer; }

  .bt-status { display: flex; flex-direction: column; gap: 0.5rem; }
  .bt-banner { padding: 0.65rem 0.85rem; border-radius: 10px; font-size: 0.85rem; line-height: 1.4; display: flex; align-items: flex-start; gap: 0.6rem; }
  .bt-banner svg { flex-shrink: 0; margin-top: 0.1rem; }
  .bt-banner-body { display: flex; flex-direction: column; gap: 0.15rem; min-width: 0; }
  .bt-banner-sub { font-size: 0.8rem; opacity: 0.78; }
  .bt-banner.ok { background: color-mix(in srgb, #2e8b57 14%, transparent); }
  .bt-banner.info { background: color-mix(in srgb, var(--fg) 6%, transparent); color: var(--muted); }
  .bt-banner.warn { background: color-mix(in srgb, var(--accent) 12%, transparent); }

  .bt-bar { display: block; width: 100%; height: 6px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .bt-bar b { display: block; height: 100%; background: var(--accent); transition: width 180ms ease; }
  html.no-motion .bt-bar b { transition: none; }

  .bt-progress-meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 0.4rem 1rem; font-size: 0.84rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .bt-preview {
    height: 15.5rem;
    border-radius: 12px;
    font-size: 0.84rem;
    line-height: 1.45;
    background: color-mix(in srgb, var(--fg) 4%, transparent);
    border: 1px solid color-mix(in srgb, var(--fg) 9%, transparent);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .bt-prev-pair {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .bt-prev-col {
    min-width: 0;
    min-height: 0;
    padding: 0.75rem 0.9rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    overflow: hidden;
  }
  .bt-prev-col + .bt-prev-col {
    border-left: 1px solid color-mix(in srgb, var(--fg) 9%, transparent);
  }
  .bt-prev-label {
    font-size: 0.72rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    flex-shrink: 0;
  }
  .bt-prev-text {
    margin: 0;
    display: -webkit-box;
    -webkit-line-clamp: 5;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .bt-prev-text.bt-src { color: var(--muted); }
  .bt-prev-text.bt-dst { color: var(--fg); }
  .bt-curr-row {
    height: 4.5rem;
    flex-shrink: 0;
    padding: 0.55rem 0.9rem;
    border-top: 1px solid color-mix(in srgb, var(--fg) 9%, transparent);
    border-left: 3px solid var(--accent);
    background: color-mix(in srgb, var(--fg) 2.5%, transparent);
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    overflow: hidden;
  }
  .bt-curr-row .bt-prev-label { color: var(--accent); }
  .bt-curr-text {
    margin: 0;
    color: var(--muted);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  .bt-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 0.55rem; margin-top: 0.25rem; }
  .bt-actions .bt-spacer { flex: 1; }

  /* Models dialog */
  .bt-models { display: flex; flex-direction: column; gap: 0.85rem; }
  .bt-models-summary { font-size: 0.84rem; color: var(--muted); margin: 0; line-height: 1.45; }
  .bt-models-list { display: flex; flex-direction: column; gap: 0.35rem; max-height: 50vh; overflow-y: auto; padding-right: 0.2rem; }
  .bt-model-row { display: flex; align-items: center; gap: 0.6rem; padding: 0.5rem 0.65rem; border-radius: 10px; background: color-mix(in srgb, var(--fg) 4%, transparent); }
  .bt-model-row .bt-pair { font-weight: 600; font-size: 0.88rem; min-width: 0; flex: 1; }
  .bt-model-row .bt-meta { font-size: 0.78rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .bt-model-row .bt-row-btns { display: flex; align-items: center; gap: 0.3rem; flex-shrink: 0; }
  .bt-model-group { font-size: 0.78rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 0.4rem 0 0.1rem; }

  @media (max-width: 600px) {
    .ra-page.bt-start { padding: 0.6rem 1rem 2.5rem; }
    .bt-head-actions { flex-wrap: wrap; width: 100%; }
    .bt-find { flex: 1 1 160px; width: auto; }
    .ra-page.bt-desk { padding: 0.5rem 0.8rem 2.5rem; }
    .bt-card { padding: 1.05rem; }
    .bt-lang-grid { grid-template-columns: 1fr; }
    .bt-swap-btn { justify-self: center; }
    .bt-preview { height: 17.5rem; }
    .bt-prev-pair { grid-template-columns: 1fr; grid-template-rows: 1fr 1fr; }
    .bt-prev-col + .bt-prev-col { border-left: none; border-top: 1px solid color-mix(in srgb, var(--fg) 9%, transparent); }
    .bt-prev-text { -webkit-line-clamp: 2; }
  }
`
