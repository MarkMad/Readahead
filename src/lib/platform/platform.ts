/**
 * An iPhone or iPad. Most iPads say they are a Mac, so that websites give them their full pages; what tells them apart is
 * the touch screen.
 */
export const isIos =
  /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/** A Mac (an iPad that says it is one has a touch screen). */
export const isMac = !isIos && /Macintosh/i.test(navigator.userAgent)

/** A phone or tablet (Android or iOS). */
export const isMobile = isIos || /Android/i.test(navigator.userAgent)

/** The web version (`vite --mode web`): the app in a browser, with no Tauri behind it (see src/lib/backend/web). */
export const isWeb = import.meta.env.MODE === 'web'

/** A store build, Google Play's, the App Store's or the Microsoft Store's: the store updates it, and allows no other way. */
export const fromStore = !!import.meta.env.VITE_READAHEAD_STORE
/** The store this build comes from, which updates it: Google Play (play.yml), the App Store (ios.yml) or the Microsoft Store (msix.mjs). */
export const store = import.meta.env.VITE_READAHEAD_STORE as 'play' | 'appstore' | 'microsoft' | undefined
/** Google and Apple allow no payments but their own, so those builds link to no sponsoring. */
export const noSponsoring = store === 'play' || store === 'appstore'

// Styles for phones hang off this class on <html> (see `html.mobile` rules).
if (isMobile) document.documentElement.classList.add('mobile')
