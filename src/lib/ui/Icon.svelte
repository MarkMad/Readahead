<script lang="ts" module>
  // Rounded, 1.5px-stroke line icons on a 24px grid (round caps and joins).
  // The cloud the sync icons share.
  const CLOUD = '<path d="M7 19a4.5 4.5 0 0 1-.5-8.97 6 6 0 0 1 11.5 1.2A3.9 3.9 0 0 1 17 19z"/>'
  const paths = {
    minimize: '<path d="M6 12h12"/>',
    maximize: '<rect x="6" y="6" width="12" height="12" rx="3"/>',
    restore:
      '<rect x="5" y="8.5" width="10.5" height="10.5" rx="2.5"/><path d="M8.5 5.5h7a3 3 0 0 1 3 3v7"/>',
    close: '<path d="M7 7l10 10M17 7L7 17"/>',
    book: '<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5z"/><path d="M5 20.5A2.5 2.5 0 0 1 7.5 18H19v3H7.5A2.5 2.5 0 0 1 5 20.5z"/>',
    dictionary: '<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5z"/><path d="M5 20.5A2.5 2.5 0 0 1 7.5 18H19v3H7.5A2.5 2.5 0 0 1 5 20.5z"/><path d="M9.3 14l2.9-7 2.9 7M10.4 11.5h3.6"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>',
    widgets: '<rect x="4" y="4" width="16" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><path d="M17 13.7v6.6M13.7 17h6.6"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="0.6"/><circle cx="4.5" cy="12" r="0.6"/><circle cx="4.5" cy="18" r="0.6"/>',
    more: '<circle cx="6" cy="12" r="0.8"/><circle cx="12" cy="12" r="0.8"/><circle cx="18" cy="12" r="0.8"/>',
    image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20 16l-4.5-4.5L7 19"/>',
    video: '<rect x="3.5" y="6" width="12" height="12" rx="2.5"/><path d="M15.5 11l5-3v8l-5-3"/>',
    swap: '<path d="M7 5L4 8l3 3"/><path d="M4 8h13"/><path d="M17 13l3 3-3 3"/><path d="M20 16H7"/>',
    trash: '<path d="M5 7h14M10 4h4M7 7l.8 11.2A2 2 0 0 0 9.8 20h4.4a2 2 0 0 0 2-1.8L17 7"/><path d="M10 11v5M14 11v5"/>',
    font: '<path d="M3.5 19L8.5 6l5 13M5.2 14.5h6.6"/><circle cx="17.5" cy="15.5" r="2.5"/><path d="M20 13v6"/>',
    layoutScroll: '<rect x="6" y="3.5" width="12" height="17" rx="3"/><path d="M10 9h4M10 12h4M10 15h4"/>',
    autoScroll: '<path d="M5 5h14M5 9h14M5 13h5"/><path d="M16 12.5v7M12.8 16.5l3.2 3.2 3.2-3.2"/>',
    layoutSingle: '<rect x="7" y="4" width="10" height="16" rx="2.5"/>',
    layoutDouble: '<rect x="3.5" y="5" width="7.5" height="14" rx="2"/><rect x="13" y="5" width="7.5" height="14" rx="2"/>',
    panes: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M12 5v14"/>',
    minus: '<path d="M6 12h12"/>',
    moveTo: '<path d="M5 12h13.5M13 6.5l5.5 5.5-5.5 5.5"/>',
    grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    marker: '<path d="M14.5 4.5l5 5-9 9H5.5v-5z"/><path d="M4 21h9"/>',
    underline: '<path d="M7 4.5v7a5 5 0 0 0 10 0v-7"/><path d="M5 20h14"/>',
    squiggly: '<path d="M7 4.5v7a5 5 0 0 0 10 0v-7"/><path d="M4 20q2-2.6 4 0t4 0 4 0 4 0"/>',
    share: '<circle cx="6" cy="12" r="2.4"/><circle cx="17.5" cy="6" r="2.4"/><circle cx="17.5" cy="18" r="2.4"/><path d="M8.2 10.9l7.1-3.7M8.2 13.1l7.1 3.7"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 9V6.5a2 2 0 0 0-2-2H6.5a2 2 0 0 0-2 2V13a2 2 0 0 0 2 2H9"/>',
    bookmark: '<path d="M7.5 4.5h9a1.5 1.5 0 0 1 1.5 1.5v14l-6-4.2L6 20V6a1.5 1.5 0 0 1 1.5-1.5z"/>',
    notes: '<path d="M5 7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v8.5L14.5 20H8a3 3 0 0 1-3-3z"/><path d="M14.5 20v-2.5a2 2 0 0 1 2-2H19"/><path d="M9 9h6M9 12.5h3.5"/>',
    fullscreen: '<path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3"/>',
    exitFullscreen: '<path d="M9 4v3a2 2 0 0 1-2 2H4M20 9h-3a2 2 0 0 1-2-2V4M15 20v-3a2 2 0 0 1 2-2h3M4 15h3a2 2 0 0 1 2 2v3"/>',
    checkAll: '<path d="M3.5 7.5l2.2 2.2L10 5.5"/><path d="M3.5 15.5l2.2 2.2L10 13.5"/><path d="M13.5 8h7M13.5 16h7"/>',
    pencil: '<path d="M4.5 19.5l1-4.5L16 4.5a2.1 2.1 0 0 1 3 3L8.5 18z"/><path d="M14 6.5l3 3"/>',
    toc: '<path d="M9.5 6h10.5M9.5 12h10.5M9.5 18h10.5"/><circle cx="4.7" cy="6" r="0.9"/><circle cx="4.7" cy="12" r="0.9"/><circle cx="4.7" cy="18" r="0.9"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v3.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 4 17.5v-9A2.5 2.5 0 0 1 6.5 6H10"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
    gear: '<path d="M10.69 4.92L10.94 2.66L13.06 2.66L13.31 4.92L16.08 6.07L17.85 4.64L19.36 6.15L17.93 7.92L19.08 10.69L21.34 10.94L21.34 13.06L19.08 13.31L17.93 16.08L19.36 17.85L17.85 19.36L16.08 17.93L13.31 19.08L13.06 21.34L10.94 21.34L10.69 19.08L7.92 17.93L6.15 19.36L4.64 17.85L6.07 16.08L4.92 13.31L2.66 13.06L2.66 10.94L4.92 10.69L6.07 7.92L4.64 6.15L6.15 4.64L7.92 6.07z"/><circle cx="12" cy="12" r="3"/>',
    folder: '<path d="M4 7a2 2 0 0 1 2-2h3.5l2 2.5H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>',
    // A folder with two books standing in it: folders shown with their covers.
    folderTiles:
      '<path d="M4 7a2 2 0 0 1 2-2h3.5l2 2.5H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><rect x="8" y="11" width="3" height="5" rx="0.6"/><rect x="13" y="11" width="3" height="5" rx="0.6"/>',
    flatten: '<path d="M12 3.5v9M8 8.5l4 4 4-4"/><path d="M5 16.5h14M5 20.5h14"/>',
    merge: '<path d="M7 4v4.5a4 4 0 0 0 4 4h2a4 4 0 0 0 4-4V4M12 12.5V20M8.5 16.5L12 20l3.5-3.5"/>',
    unfold: '<path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4"/>',
    fold: '<path d="M8 5.5l4 4 4-4M8 18.5l4-4 4 4"/>',
    folderPlus: '<path d="M4 7a2 2 0 0 1 2-2h3.5l2 2.5H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M12 10.5v5M9.5 13h5"/>',
    tag: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11l8.6 8.6a1.5 1.5 0 0 1 0 2.1l-4.9 4.9a1.5 1.5 0 0 1-2.1 0L4 11z"/><circle cx="8.2" cy="8.2" r="1.1"/>',
    pin: '<path d="M9 4.5h6M10 4.5l-.5 5L6.5 12.5v1.2h11v-1.2l-3-3-.5-5"/><path d="M12 13.7v5.8"/>',
    palette:
      '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/>',
    screen: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>',
    code: '<path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>',
    // A page of a PDF with a gear on it: the tools for PDFs (a plugin's icon).
    pdfGear: '<path d="M9.5 21H7A2.5 2.5 0 0 1 4.5 18.5V5.5A2.5 2.5 0 0 1 7 3h5.5l5 5v1.2"/><path d="M12.5 3v3.5A1.5 1.5 0 0 0 14 8h3.5"/><path d="M15.42 13.17L15.6 11.48L17.4 11.48L17.58 13.17L18.84 13.9L20.4 13.21L21.3 14.77L19.92 15.77L19.92 17.23L21.3 18.23L20.4 19.79L18.84 19.1L17.58 19.83L17.4 21.52L15.6 21.52L15.42 19.83L14.16 19.1L12.6 19.79L11.7 18.23L13.08 17.23L13.08 15.77L11.7 14.77L12.6 13.21L14.16 13.9z"/><circle cx="16.5" cy="16.5" r="1.2"/>',
    puzzle: '<path d="M10 5.2a2 2 0 1 1 4 0V7h2.5A1.5 1.5 0 0 1 18 8.5V11h1.2a2 2 0 1 1 0 4H18v3.5a1.5 1.5 0 0 1-1.5 1.5H13v-1.2a2 2 0 1 0-4 0V20H5.5A1.5 1.5 0 0 1 4 18.5V15h1.2a2 2 0 1 0 0-4H4V8.5A1.5 1.5 0 0 1 5.5 7H10z"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    eye: '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    eyeOff: '<path d="M9.9 6a9.3 9.3 0 0 1 2.1-.2c6 0 9.5 6.2 9.5 6.2a17 17 0 0 1-2.6 3.3M6.2 7.5A16.5 16.5 0 0 0 2.5 12S6 18.2 12 18.2a9.6 9.6 0 0 0 4.3-1M4 4l16 16"/>',
    stats: '<path d="M5 19.5v-5M9.7 19.5V9M14.3 19.5v-7M19 19.5v-15"/>',
    star: '<path d="M12 3.8l2.5 5.100 5.600.8-4.1 4 1 5.600-5-2.700-5 2.700 1-5.600-4.1-4 5.600-.8z"/>',
    cloud: CLOUD,
    // Where a book stands with sync (sync/states.ts): a tick for synced, a dashed cloud while it waits, and a cloud
    // broken where it is struck through when it is left out.
    cloudDone: `${CLOUD}<path d="M9 13.8l2.2 2.2 4.1-4.2"/>`,
    cloudAlert: `${CLOUD}<path d="M12 12.2v3M12 17.2v.1"/>`,
    cloudOff:
      '<path d="M16 19H7a4.5 4.5 0 0 1-.5-8.97 6 6 0 0 1 1-1.63M9.5 6.8a6 6 0 0 1 8.5 4.43 3.9 3.9 0 0 1 2.9 5.87"/><path d="M4 4l16 16"/>',
    cloudWait: CLOUD.replace('<path ', '<path stroke-width="1.8" stroke-linecap="butt" stroke-dasharray="3 2.1" '),
    refresh: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/>',
    play: '<path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 8 5.5z"/>',
    pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
    listen: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><path d="M4 15.5a2 2 0 0 1 2-2h1a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2zM20 15.5a2 2 0 0 0-2-2h-1a1 1 0 0 0-1 1V19a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2z"/>',
    person: '<circle cx="12" cy="8" r="3.8"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    translate: '<path d="M4 6h9M8.5 4v2M11 6c-.8 3.5-3.4 6.4-6.5 8M6.5 9.5c1.2 2 3 3.4 5 4.3"/><path d="M12.5 20l4-9 4 9M14 17h5"/>',
    select: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.3l2.5 2.5 5-5.3"/>',
    expand: '<path d="M14 4h6v6"/><path d="M20 4l-6.5 6.5"/><path d="M10 20H4v-6"/><path d="M4 20l6.5-6.5"/>',
    download: '<path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5S14.4 18.1 12 20.5C9.6 18.1 8.4 15.3 8.4 12S9.6 5.9 12 3.5z"/>',
    heart: '<path d="M12 19.5s-7.5-4.4-7.5-9.7A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6c0 5.3-7.5 9.7-7.5 9.7z"/>',
    mic: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.8"/>',
    upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5"/><path d="M5 15v2.5A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5V15"/>',
    alignLeft: '<path d="M4 6h16M4 10.5h11M4 15h14M4 19.5h9"/>',
    alignCenter: '<path d="M4 6h16M6.5 10.5h11M5 15h14M7.5 19.5h9"/>',
    alignRight: '<path d="M4 6h16M9 10.5h11M6 15h14M11 19.5h9"/>',
    alignJustify: '<path d="M4 6h16M4 10.5h16M4 15h16M4 19.5h16"/>',
    listOrdered: '<path d="M11.5 6h9M11.5 12h9M11.5 18h9"/><path d="M4 5.2L6 4v6M3.8 15.7a1.8 1.8 0 0 1 3.5.5c0 1.5-3.5 2.3-3.5 4.3h3.7"/>',
    link: '<path d="M10 14l4-4M8.5 11.5l-2 2a3.5 3.5 0 0 0 5 5l2-2M15.5 12.5l2-2a3.5 3.5 0 0 0-5-5l-2 2"/>',
    rule: '<path d="M4 5h16M4 19h16"/><path stroke-width="2.6" d="M7.5 12h.01M12 12h.01M16.5 12h.01"/>',
    split: '<path d="M4 12h16M12 4v4.5M9.5 6.5L12 4l2.5 2.5M12 20v-4.5M9.5 17.5L12 20l2.5-2.5"/>',
    footnote: '<path d="M3.5 15.5L8 4.5l4.5 11M5.2 11.5h5.6"/><path d="M16 5.7L18.2 4v6.5"/><path d="M3.5 20h17"/>',
    clearFormat: '<path d="M5 7.5L5.6 5H18l-.6 2.5M12 5L8.5 19M6 19h5"/><path d="M15.5 14.5l4.5 4.5M20 14.5L15.5 19"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5"/><path d="M3.5 4v4.5H8"/><path d="M12 7.5V12l3 2"/>',
    save: '<path d="M5 4.5h11l3.5 3.5v11.5a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 19.5z"/><path d="M8.5 4.5v5h7v-5M8.5 21v-6.5h7V21"/>',
  } as const
  export type IconName = keyof typeof paths
  /** Its lines, for a picture drawn elsewhere. */
  export const linesOf = (name: IconName): string => paths[name]
  export const hasIcon = (name: string): name is IconName => Object.hasOwn(paths, name)
</script>

<script lang="ts">
  let { name, size = 16, filled = false }: { name: IconName; size?: number; filled?: boolean } = $props()
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={filled ? 'currentColor' : 'none'}
  stroke="currentColor"
  stroke-width="1.5"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {@html paths[name]}
</svg>
