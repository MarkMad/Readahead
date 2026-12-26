export const LOOK = `
  .ra-page.full { display: block; padding: 0; overflow: hidden; position: relative; }
  .room { position: absolute; inset: 0; overflow: hidden; user-select: none; -webkit-user-select: none; background: #0d0b0a; }
  .room canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
  .glass { background: color-mix(in srgb, var(--bg) 80%, transparent); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); box-shadow: 0 2px 16px rgb(0 0 0 / 0.26); }
  .bar, .tools, .dock { position: absolute; display: flex; gap: 0.15rem; padding: 0.25rem; border-radius: 12px; transition: opacity 200ms; }
  .bar { top: 0.8rem; left: 0.9rem; max-width: calc(100% - 8rem); }
  .tools { top: 0.8rem; right: 0.9rem; }
  .dock { bottom: calc(0.9rem + var(--card, 0px)); left: 50%; transform: translateX(-50%); }
  .room .tool { display: grid; place-items: center; width: 34px; height: 32px; min-height: 0; padding: 0; border: none; border-radius: 9px; color: var(--fg); }
  .room .tool:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
  .room .tool[aria-pressed='true'], .room .tool[aria-expanded='true'] { color: var(--accent); background: color-mix(in srgb, var(--accent) 15%, transparent); }
  html.mobile .room .tool { width: 44px; height: 42px; }
  .bar input[type='search'] { width: 11.5rem; padding: 0.3rem 0.6rem; border-radius: 8px; font-size: 0.85rem; background: none; }
  .bar select { width: auto; max-width: 11rem; padding: 0.3rem 0.4rem; border-radius: 8px; font-size: 0.85rem; background: none; cursor: pointer; text-overflow: ellipsis; }
  .bar select:hover { background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .bar label { display: flex; align-items: center; min-width: 0; }
  .bar label span { padding-left: 0.6rem; font-size: 0.78rem; color: var(--muted); white-space: nowrap; }
  .count { align-self: center; padding: 0 0.5rem; white-space: nowrap; }
  .tip { position: absolute; left: 0; top: 0; max-width: 17rem; padding: 0.35rem 0.65rem; border-radius: 9px; font-size: 0.82rem; line-height: 1.3; text-align: center; pointer-events: none; }
  .tip span { display: block; color: var(--muted); font-size: 0.76rem; }
  .card { position: absolute; right: 1.4rem; top: 50%; width: min(300px, 40%); max-height: calc(100% - 2rem); overflow-y: auto; transform: translateY(-50%); display: flex; flex-direction: column; gap: 0.65rem; padding: 1.2rem; border-radius: 16px; transition: opacity 200ms; animation: card 320ms 500ms ease-out backwards; }
  @keyframes card { from { opacity: 0; transform: translate(14px, -50%); } }
  .card h1 { padding-right: 2rem; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; }
  .room .close { position: absolute; top: 0.7rem; right: 0.7rem; width: 32px; min-height: 0; height: 32px; padding: 0; justify-content: center; font-size: 1rem; }
  .card .about { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 5; overflow: hidden; }
  .going { height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--fg) 14%, transparent); overflow: hidden; }
  .going i { display: block; height: 100%; background: var(--accent); }
  .card .buttons { display: flex; gap: 0.5rem; margin-top: 0.2rem; }
  .card .ra-main { flex: 1; background: var(--accent); color: var(--bg); }
  .card .ra-main:hover { background: color-mix(in srgb, var(--accent) 88%, var(--fg)); color: var(--bg); }
  .card .burn { display: grid; place-items: center; width: 38px; min-height: 0; padding: 0; color: var(--muted); }
  .card .burn:hover { color: #e85a2a; border-color: color-mix(in srgb, #e85a2a 55%, transparent); background: color-mix(in srgb, #e85a2a 14%, transparent); }
  .panel { position: absolute; top: 3.7rem; right: 0.9rem; width: min(290px, calc(100% - 1.8rem)); max-height: calc(100% - 7.5rem); overflow-y: auto; padding: 1rem 1.1rem 1.1rem; border-radius: 16px; display: flex; flex-direction: column; gap: 0.6rem; animation: panel 160ms ease-out; }
  @keyframes panel { from { opacity: 0; transform: translateY(-6px); } }
  .panel h2 { font-size: 0.78rem; font-weight: 600; color: var(--muted); margin-top: 0.35rem; }
  .panel h2:first-child { margin-top: 0; }
  .panel label.line { display: flex; align-items: center; gap: 0.7rem; font-size: 0.87rem; min-height: 1.7rem; cursor: pointer; }
  .panel label.line > span { flex: 1; min-width: 0; }
  .panel label.line select { width: auto; max-width: 9.5rem; padding: 0.25rem 0.4rem; border-radius: 8px; font-size: 0.85rem; }
  .panel label.line input[type='range'] { flex: 1.1; min-width: 0; }
  .stick { position: absolute; left: 1.1rem; bottom: 4.6rem; width: 104px; height: 104px; border-radius: 50%; touch-action: none; opacity: 0.72; transition: opacity 200ms; }
  .stick i { position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px; border-radius: 50%; background: color-mix(in srgb, var(--fg) 34%, transparent); }
  .note { position: absolute; left: 50%; bottom: 4.6rem; transform: translateX(-50%); width: max-content; max-width: min(34rem, calc(100% - 2rem)); padding: 0.5rem 0.95rem; border-radius: 14px; font-size: 0.82rem; text-align: center; pointer-events: none; transition: opacity 500ms; }
  .prompt { position: absolute; left: 50%; bottom: calc(4.4rem + var(--card, 0px)); transform: translateX(-50%); display: flex; align-items: center; gap: 0.2rem; padding: 0.24rem; border-radius: 12px; font-size: 0.82rem; white-space: nowrap; transition: opacity 180ms; max-width: calc(100% - 1.6rem); overflow-x: auto; }
  .prompt .act { display: flex; align-items: center; gap: 0.42rem; min-height: 0; padding: 0.26rem 0.62rem 0.26rem 0.34rem; border: none; border-radius: 8px; background: none; color: var(--fg); font-size: 0.82rem; line-height: 1.2; cursor: pointer; }
  .prompt .act:hover { background: color-mix(in srgb, var(--fg) 11%, transparent); color: var(--fg); }
  .prompt .act.burn { color: color-mix(in srgb, #f2743b 86%, var(--fg)); }
  .prompt .act.burn:hover { background: color-mix(in srgb, #e85a2a 18%, transparent); color: #ff8c52; }
  .prompt .act.burn kbd { border-color: color-mix(in srgb, #e85a2a 55%, transparent); }
  .prompt kbd { display: grid; place-items: center; min-width: 1.45rem; height: 1.45rem; padding: 0 0.28rem; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--fg) 38%, transparent); border-bottom-width: 2px; font: 600 0.74rem/1 inherit; font-family: inherit; }
  .note:not(.gone) ~ .prompt { opacity: 0; pointer-events: none; }
  html.mobile .prompt kbd { display: none; }
  html.mobile .prompt .act { padding: 0.38rem 0.72rem; }
  .veil { position: absolute; inset: 0; background: var(--bg); opacity: 0; pointer-events: none; transition: opacity 420ms ease-in; }
  .veil.on { opacity: 1; }
  .veil.dark { background: #0d0b0a; transition: opacity 900ms ease-out; }
  .gone { opacity: 0 !important; pointer-events: none !important; }
  .narrow .card { left: 0; right: 0; top: auto; bottom: 0; width: auto; max-height: 48%; transform: none; padding: 1.1rem 1.1rem calc(1.1rem + env(safe-area-inset-bottom)); border-radius: 18px 18px 0 0; animation-name: sheet; }
  .narrow .card .about { -webkit-line-clamp: 2; }
  @keyframes sheet { from { transform: translateY(100%); } }
  .narrow .dock { transition: opacity 200ms, bottom 200ms; }
  .narrow .bar { left: 0.6rem; max-width: calc(100% - 7.8rem); }
  .narrow .tools { right: 0.6rem; }
  .narrow .bar label span { display: none; }
  .narrow .bar input[type='search'] { flex: 1; width: 6rem; min-width: 4rem; }
  .narrow .bar label { flex: 0 1 auto; max-width: 48%; }
  .narrow .bar select { width: 100%; min-width: 0; }
  html.mobile .narrow .note { bottom: 12rem; }
`
