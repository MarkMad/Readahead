/** A phone or tablet (the Android build; iOS is listed for when it gets one). */
export const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

/** The web version (`vite --mode web`): the app in a browser, with no Tauri behind it (see src/lib/backend/web). */
export const isWeb = import.meta.env.MODE === 'web'

/** A store build, Google Play's or the Microsoft Store's: the store updates it, and allows no other way. */
export const fromStore = !!import.meta.env.VITE_READAHEAD_STORE
/** Google Play's build: Play allows no payments but its own, so it links to no sponsoring. */
export const onPlay = import.meta.env.VITE_READAHEAD_STORE === 'play'
/** The store this build comes from, which updates it: Google Play (play.yml) or the Microsoft Store (msix.mjs). */
export const storeName = import.meta.env.VITE_READAHEAD_STORE === 'microsoft' ? 'the Microsoft Store' : 'Google Play'

// Styles for phones hang off this class on <html> (see `html.mobile` rules).
if (isMobile) document.documentElement.classList.add('mobile')
