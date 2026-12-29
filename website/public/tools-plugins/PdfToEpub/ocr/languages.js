// The languages scans can be read in.

/** By the name Tesseract has for it: the name in the language, and how a book says that it is in it. */
export const LANGUAGES = {
  eng: ['English', 'en'],
  fra: ['Français', 'fr'],
  deu: ['Deutsch', 'de'],
  spa: ['Español', 'es'],
  ita: ['Italiano', 'it'],
  por: ['Português', 'pt'],
  nld: ['Nederlands', 'nl'],
  pol: ['Polski', 'pl'],
  ron: ['Română', 'ro'],
  rus: ['Русский', 'ru'],
  ukr: ['Українська', 'uk'],
}
export const codeOf = (language) => Object.keys(LANGUAGES).find((k) => LANGUAGES[k][1] === String(language ?? '').toLowerCase().slice(0, 2))
