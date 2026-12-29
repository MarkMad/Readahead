// Where a book can stand with sync: the icon on its cover (library/libraryView.ts), and what it means, told when the icon
// is pressed (library/BookCard.svelte) and in Settings → Sync.

export const SYNC_STATES = [
  { icon: 'cloudDone', name: 'card.synced', about: 'sync.aboutSynced' },
  { icon: 'cloudWait', name: 'card.waiting', about: 'sync.aboutWaiting' },
  { icon: 'cloudOff', name: 'card.thisDevice', about: 'sync.aboutOff' },
] as const
