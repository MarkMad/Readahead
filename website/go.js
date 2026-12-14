// The site is in four languages, in en/, ru/, ro/ and fr/. The addresses at the top (the front page, privacy.html...)
// send you on to the same page in the language you picked last time, else the first of your browser's languages that
// the site has, else English. Without scripts, a <noscript> refresh goes to English.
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
  const page = location.pathname.split('/').pop().replace(/^index\.html$/, '')
  location.replace(`${lang}/${page}${location.search}${location.hash}`)
})()
