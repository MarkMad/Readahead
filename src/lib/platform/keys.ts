/**
 * Whether a key press is the letter `l` (lower case), for Ctrl shortcuts, on any keyboard layout. A non-Latin layout
 * types another letter on the key (a Russian one "ф" on A): then the key's place on a Latin keyboard counts. A Latin
 * layout goes by the letter typed, so on a French keyboard A is where it is printed.
 */
export const isLetter = (e: KeyboardEvent, l: string) =>
  e.key.toLowerCase() === l || (!/^[a-z]$/i.test(e.key) && e.code === `Key${l.toUpperCase()}`)
