// The site is in four languages, in en/, ru/, ro/ and fr/. The addresses at the top (the front page, privacy.html,
// /cozy/, /speed-test/, /how-long/...) send you on to the same page in the language you picked last time, else the
// first of your browser's languages that the site has, else English. Without scripts, a <noscript> refresh goes to English.
;(() => {
  const langs = ['en', 'ru', 'ro', 'fr']
  let lang = null
  try {
    lang = localStorage.getItem('lang')
  } catch {}
  if (!langs.includes(lang))
    lang =
      (navigator.languages || [navigator.language]).map((l) => String(l).slice(0, 2).toLowerCase()).find((l) => langs.includes(l)) ||
      'en'
  const ds = document.currentScript && document.currentScript.dataset
  const prefix = (ds && ds.prefix) || ''
  const page = ds && 'target' in ds ? ds.target : location.pathname.split('/').pop().replace(/^index\.html$/, '')
  location.replace(`${prefix}${lang}/${page}${location.search}${location.hash}`)
})()
