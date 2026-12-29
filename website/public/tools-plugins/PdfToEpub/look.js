export const LOOK = `
  .ra-empty button { margin-top: 0.8rem; }

  /* The first page: the PDFs with their covers, where the library has its own. */
  .ra-page.start { padding: 0.6rem 2rem 3rem; gap: 1.1rem; }
  .start h2 { font-size: 0.95rem; }
  .start .over { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.7rem 1.5rem; }
  .start .over p { flex: 1 1 18rem; color: var(--muted); }
  .find { position: relative; flex: 0 1 320px; }
  .find svg { position: absolute; left: 0.85rem; top: 50%; translate: 0 -50%; color: var(--muted); pointer-events: none; }
  .find input[type='search'] { padding-left: 2.4rem; border-radius: 999px; }
  .going { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 0.8rem; }
  .start .going .book { flex-direction: row; align-items: center; gap: 0.9rem; padding: 0.7rem; border-radius: 14px; background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .start .going .book:hover { background: color-mix(in srgb, var(--fg) 9%, transparent); }
  .going .face { width: 52px; border-radius: 6px; font-size: 0; }
  .going .book > span:last-child { flex: 1; }
  .going .so-far { display: flex; align-items: center; gap: 0.6rem; margin-top: 0.35rem; font-size: 0.78rem; color: var(--accent); font-variant-numeric: tabular-nums; }
  .going .bar-of { flex: 1; max-width: 120px; }
  .shelf { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 1.4rem 1rem; }
  .start .book { display: flex; flex-direction: column; gap: 0.6rem; min-width: 0; padding: 0; border: none; text-align: left; }
  .start .book:hover { color: inherit; }
  .book > span:last-child { display: block; min-width: 0; }
  .book .name, .book .by { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .book .name { font-weight: 600; }
  .book .by { font-size: 0.8rem; color: var(--muted); }
  .face {
    position: relative; flex-shrink: 0; display: grid; place-items: center; width: 100%; aspect-ratio: 2 / 3; overflow: hidden; border-radius: 10px; font-size: 0.95rem;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.12), 0 6px 18px rgb(0 0 0 / 0.08); transition: transform 160ms ease, box-shadow 160ms ease;
  }
  .face .drawn { display: grid; place-items: center; width: 100%; height: 100%; padding: 12%; text-align: center; font-family: Georgia, 'Times New Roman', serif; line-height: 1.25; color: #fff; background: linear-gradient(160deg, hsl(var(--h) 45% 46%), hsl(calc(var(--h) + 40) 50% 30%)); }
  .face .drawn span { display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; max-width: 100%; overflow: hidden; overflow-wrap: anywhere; }
  .face img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #fff; }
  .face.new { border: 2px solid color-mix(in srgb, var(--fg) 24%, transparent); box-shadow: none; color: var(--muted); }
  .start .book:hover .face.new { border-color: var(--accent); color: var(--accent); }
  @media (hover: hover) { .shelf .book:hover .face:not(.new) { transform: translateY(-3px); box-shadow: 0 2px 4px rgb(0 0 0 / 0.14), 0 12px 28px rgb(0 0 0 / 0.14); } }
  .start .none { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 1rem; max-width: 24rem; padding: 2rem 0; text-align: center; color: var(--muted); }
  .start .none svg { color: var(--accent); }
  .start .none .ra-main { display: inline-flex; align-items: center; gap: 0.4rem; }
  .warn { padding: 0.55rem 0.75rem; border-radius: 10px; font-size: 0.85rem; background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.7rem; }
  .two > * { min-width: 0; }
  .formats { display: grid; grid-template-columns: 1fr 1fr; gap: 0.25rem; padding: 0.25rem; border-radius: 10px; background: color-mix(in srgb, var(--fg) 6%, transparent); }
  .formats button { border: none; border-radius: 8px; padding: 0.45rem 0.6rem; font-weight: 500; color: var(--muted); background: transparent; }
  .formats button:hover { color: var(--fg); }
  .formats button[aria-checked='true'] { color: var(--fg); background: var(--bg); box-shadow: 0 1px 3px rgb(0 0 0 / 0.14); }
  .pdf-note { font-size: 0.84rem; }
  .epub-only, .finish-foot { display: flex; flex-direction: column; gap: 0.75rem; }
  .epub-only[hidden], .pdf-note[hidden] { display: none; }
  form { display: flex; flex-direction: column; gap: 0.8rem; }
  input.secret { width: 100%; padding: 0.5rem 0.65rem; border: 1px solid transparent; border-radius: 10px; font: inherit; color: var(--fg); background: color-mix(in srgb, var(--fg) 6%, transparent); outline: none; }
  .bar-of { display: block; height: 4px; border-radius: 2px; overflow: hidden; background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .bar-of b { display: block; height: 100%; background: var(--accent); transition: width 200ms ease; }

  /* While a PDF is opened. The bar is the fuse, and the tip goes along it with the sparks. */
  /* Sparks fly past the edge of a phone: nothing is to be scrolled to there. */
  .ra-page.opens { overflow: hidden; }
  .opening { margin: auto; display: flex; flex-direction: column; align-items: center; width: min(100%, 340px); padding: 1rem 0 4rem; text-align: center; animation: comes 260ms ease-out; }
  .opening .face { width: 132px; }
  .opening h1 { margin: 1.1rem 0 1.5rem; max-width: 100%; font-size: 1rem; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
  .opening .ra-quiet { margin-top: 0.9rem; font-variant-numeric: tabular-nums; }
  .fuse { position: relative; width: 100%; height: 5px; }
  .fuse .track { position: absolute; inset: 0; overflow: hidden; border-radius: 3px; background: color-mix(in srgb, var(--fg) 12%, transparent); }
  .fuse b { display: block; height: 100%; transform-origin: 0 0; background: linear-gradient(90deg, var(--accent) 60%, #ffab3d); }
  .fuse b, .fuse .tip { transition: transform 420ms cubic-bezier(0.2, 0.7, 0.3, 1); will-change: transform; }
  .slowly .fuse b, .slowly .fuse .tip { transition: transform 5s cubic-bezier(0.1, 0.7, 0.3, 1); }
  .fuse .tip { position: absolute; inset: 0; pointer-events: none; }
  .fuse .tip::before { content: ''; position: absolute; left: -7px; top: 50%; width: 14px; height: 14px; margin-top: -7px; border-radius: 50%; background: radial-gradient(circle, #fff 0 18%, #ffd876 34%, color-mix(in srgb, #ff8a2f 55%, transparent) 55%, transparent 72%); animation: glows 260ms ease-in-out infinite alternate; }
  .sparks { position: absolute; left: 0; top: 50%; }
  .sparks i { position: absolute; left: -4px; top: -1px; width: 8px; height: 2px; border-radius: 1px; opacity: 0; will-change: transform, opacity; }
  .opening.done .tip::before { animation: bursts 460ms 160ms ease-out forwards; }
  html.no-motion .tip { display: none; }
  @keyframes comes { from { opacity: 0; transform: translateY(8px); } }
  @keyframes glows { from { transform: scale(0.85); } to { transform: scale(1.25); } }
  @keyframes bursts { 40% { transform: scale(4); opacity: 0.9; } to { transform: scale(6); opacity: 0; } }

  /* The desk has the whole window, and only its parts scroll. */
  .ra-page.desk { padding: 0; gap: 0; overflow: hidden; }
  .desk > * { animation: appears 220ms ease-out; }
  @keyframes appears { from { opacity: 0; } }
  .desk > .columns { flex: 1; min-height: 0; display: grid; grid-template-columns: 132px minmax(0, 1.05fr) minmax(0, 1fr); border-top: 1px solid var(--line); }
  .desk { --line: color-mix(in srgb, var(--fg) 11%, transparent); --text: #5b7fb8; --heading: var(--accent); --table: #b07a2a; --photo: #3f9467; --note: #8a6bb5; }
  .top { display: flex; align-items: center; gap: 0.5rem; padding: 0.4rem 0.9rem 0.6rem 0.5rem; }
  .top .all { flex-shrink: 0; color: var(--muted); }
  .top .about { flex: 1; min-width: 0; }
  .top h1 { font-size: 0.95rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .top .actions { display: flex; align-items: center; gap: 0.45rem; flex-shrink: 0; }
  .top .ra-main { flex-shrink: 0; white-space: nowrap; }
  .save-pdf { display: inline-flex; align-items: center; gap: 0.35rem; white-space: nowrap; }
  .save-pdf .short { display: none; }
  .status { display: flex; align-items: center; gap: 0.6rem; min-height: 1.2rem; font-size: 0.8rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .status span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .status .bar-of { flex: 0 1 140px; }
  .tabs { display: none; }

  .strip { position: relative; overflow-y: auto; display: flex; flex-direction: column; gap: 0.35rem; padding: 0.6rem 0.5rem; border-right: 1px solid var(--line); }
  .leaf { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; gap: 0.25rem; padding: 0.4rem; border: none; border-radius: 10px; font-size: 0.75rem; color: var(--muted); }
  .leaf:hover { background: color-mix(in srgb, var(--fg) 6%, transparent); color: var(--fg); }
  .leaf[aria-current] { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
  .paper { display: block; width: 86px; aspect-ratio: 0.707; overflow: hidden; border-radius: 3px; background: #fff; box-shadow: 0 0 0 1px color-mix(in srgb, #000 14%, transparent); }
  .paper img { display: block; width: 100%; height: 100%; }
  .leaf[data-state='skip'] .paper { opacity: 0.35; }
  .leaf .under { display: flex; gap: 0.35rem; font-variant-numeric: tabular-nums; }
  .leaf[data-state='failed'] .mark, .leaf[data-state='unsure'] .mark { color: var(--danger); font-weight: 700; }

  .side { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .side.text { border-left: 1px solid var(--line); }
  .tools, .cutbar { flex-shrink: 0; display: flex; align-items: center; gap: 0.15rem; min-height: 46px; padding: 0.35rem 0.6rem; border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: none; }
  .tools > *, .cutbar > * { flex-shrink: 0; }
  .tools .gap, .cutbar .gap { flex: 1; }
  .tools .of { padding-right: 0.2rem; font-size: 0.82rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .tools button:disabled { opacity: 0.3; }
  .desk input.number { width: 3.4rem; height: 30px; padding: 0 0.4rem; border-radius: 8px; text-align: center; font-size: 0.85rem; font-variant-numeric: tabular-nums; }
  .desk select.mode, .desk select.kind { width: auto; max-width: 13rem; height: 30px; padding: 0 0.4rem; border-radius: 8px; font-size: 0.82rem; }
  .cutter[aria-pressed='true'] { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
  .hint { padding: 0 0.3rem; font-size: 0.82rem; color: var(--muted); }
  .tools .hint { flex: 1; }
  .bold { font-weight: 700; }
  .italic { font-style: italic; font-family: Georgia, serif; }
  .cutbar { flex-wrap: wrap; gap: 0.4rem; overflow: visible; background: color-mix(in srgb, var(--accent) 6%, transparent); }
  .cutbar .line { flex: 1 0 100%; display: flex; align-items: center; gap: 0.4rem; }
  .cutbar label { display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.82rem; }
  .cutbar .ra-main { height: 32px; padding: 0 0.8rem; font-size: 0.85rem; }
  .busy { opacity: 0.5; pointer-events: none; animation: busy 1s ease-in-out infinite alternate; }
  @keyframes busy { to { opacity: 0.25; } }

  .room { position: relative; flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; padding: 12px; outline: none; background: color-mix(in srgb, var(--fg) 5%, transparent); }
  .holder { position: relative; margin: 0 auto; background: #fff; box-shadow: 0 1px 6px rgb(0 0 0 / 0.18); }
  .picture, .boxes, .cover { position: absolute; inset: 0; }
  .picture { color: #555; }
  .picture canvas { display: block; width: 100%; height: 100%; }
  .box { --of: var(--text); position: absolute; min-height: 0; padding: 0; border: none; border-radius: 3px; box-shadow: 0 0 0 1px color-mix(in srgb, var(--of) 38%, transparent); }
  .box:hover { background: color-mix(in srgb, var(--of) 14%, transparent); }
  .box[aria-pressed='true'] { background: color-mix(in srgb, var(--of) 20%, transparent); box-shadow: 0 0 0 2px var(--of); }
  .desk [data-kind='heading'] { --of: var(--heading); }
  .desk [data-kind='table'] { --of: var(--table); }
  .desk [data-kind='picture'] { --of: var(--photo); }
  .desk [data-kind='note'], .desk [data-kind='caption'] { --of: var(--note); }
  .cutting .boxes { opacity: 0.45; pointer-events: none; }
  .cover { overflow: hidden; cursor: crosshair; touch-action: none; user-select: none; -webkit-user-select: none; }
  .cut { position: absolute; cursor: move; outline: 1.5px solid #fff; box-shadow: 0 0 0 3px var(--accent), 0 0 0 9999px rgb(0 0 0 / 0.42); }
  .cut i { position: absolute; width: 22px; height: 22px; margin: -11px; }
  .cut i::after { content: ''; position: absolute; inset: 6px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1.5px var(--accent); }
  .cut i[data-side*='n'] { top: 0; }
  .cut i[data-side*='s'] { top: 100%; }
  .cut i[data-side*='w'] { left: 0; }
  .cut i[data-side*='e'] { left: 100%; }
  .cut i[data-side='n'], .cut i[data-side='s'] { left: 50%; cursor: ns-resize; }
  .cut i[data-side='e'], .cut i[data-side='w'] { top: 50%; cursor: ew-resize; }
  .cut i[data-side='nw'], .cut i[data-side='se'] { cursor: nwse-resize; }
  .cut i[data-side='ne'], .cut i[data-side='sw'] { cursor: nesw-resize; }
  html.mobile .cut i { width: 40px; height: 40px; margin: -20px; }
  html.mobile .cut i::after { inset: 13px; }

  .parts { position: relative; flex: 1; min-height: 0; overflow-y: auto; padding: 0.8rem 1rem 3rem; font-family: Georgia, 'Times New Roman', serif; font-size: 0.98rem; line-height: 1.5; }
  .part { --of: var(--text); position: relative; padding: 0.3rem 0.6rem 0.3rem 0.8rem; border-radius: 6px; }
  .part::before { content: ''; position: absolute; left: 0; top: 0.35rem; bottom: 0.35rem; width: 3px; border-radius: 2px; background: color-mix(in srgb, var(--of) 40%, transparent); }
  .part:hover { background: color-mix(in srgb, var(--of) 5%, transparent); }
  .part[aria-current] { background: color-mix(in srgb, var(--of) 10%, transparent); }
  .part[aria-current]::before { background: var(--of); }
  .words { margin: 0; outline: none; overflow-wrap: anywhere; }
  h2.words { font-size: 1.4rem; }
  h3.words { font-size: 1.15rem; }
  h4.words { font-size: 1rem; }
  blockquote.words { padding-left: 1.2rem; }
  pre.words { white-space: pre-wrap; font-family: ui-monospace, Consolas, monospace; font-size: 0.8rem; }
  .words sup, .words sub { line-height: 0; }
  .words code { font-size: 0.88em; }
  .words .link { color: var(--accent); }
  [data-kind='caption'] .words, [data-kind='note'] .words { font-size: 0.86rem; }
  .marked { display: flex; gap: 0.5rem; }
  .marked .words { flex: 1; min-width: 0; }
  .marked .mark { flex-shrink: 0; min-width: 0.8rem; color: var(--muted); }
  .photo { max-width: 100%; margin: 0.2rem auto; background: #fff; }
  .photo canvas { display: block; width: 100%; height: 100%; }
  .grid { overflow-x: auto; }
  .grid table { border-collapse: collapse; font-size: 0.84rem; line-height: 1.35; }
  .grid td, .grid th { padding: 0.2rem 0.45rem; border: 1px solid color-mix(in srgb, var(--fg) 22%, transparent); text-align: left; vertical-align: top; }
  .grid .words { min-width: 1.5rem; min-height: 1.2em; }
  .say { margin: 0 0 0.7rem; padding: 0.55rem 0.75rem; border-radius: 10px; font-family: system-ui, sans-serif; font-size: 0.85rem; color: var(--muted); background: color-mix(in srgb, var(--fg) 5%, transparent); }

  /* No room for all three: one at a time. */
  @media (max-width: 860px) {
    .desk > .columns { grid-template-columns: minmax(0, 1fr); }
    .tabs { display: flex; justify-content: center; gap: 0.3rem; padding: 0 0.6rem 0.4rem; }
    .tabs button { flex: 1; max-width: 11rem; justify-content: center; }
    .tabs [aria-selected='true'] { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
    .strip, .side { display: none; }
    .desk[data-tab='pages'] .strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); align-content: start; border: none; }
    .desk[data-tab='page'] .side.sheet, .desk[data-tab='text'] .side.text { display: flex; }
    .side.text { border: none; }
    /* Two rows: the way back and the book to make, then which PDF it is and its language. */
    .top { flex-wrap: wrap; row-gap: 0.2rem; }
    .top::after { content: ''; order: 1; flex-basis: 100%; }
    .top .actions { margin-left: auto; }
    .save-pdf .full { display: none; }
    .save-pdf .short { display: inline; }
    .top .about, .top select, .top .ghost:not(.all) { order: 2; }
    .top .about { flex: 1 1 0; padding-left: 0.6rem; }
    .top select { max-width: 42%; }
    .status .bar-of { display: none; }
    .ra-page.start { padding: 0.4rem 1rem 2.5rem; }
    .find { flex: 1 1 100%; }
    .start .over p { flex-basis: 100%; }
    .shelf { grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); }
    .side .tools { gap: 0; }
    .cutter span { display: none; }
    .cutbar button, .cutbar .to { white-space: nowrap; }
    .cutbar .line { flex-wrap: wrap; }
  }
  @media (max-width: 440px) {
    .top .all span { display: none; }
  }
  html.mobile .desk input.number, html.mobile .desk select.mode, html.mobile .desk select.kind { height: 40px; }
`
