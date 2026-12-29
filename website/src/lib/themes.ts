// The words and colours of /themes/. The CSS themes are in public/themes/, beside the preview they restyle
// (preview.html, made by the app's scripts/store/theme-preview.mjs).
// The menu and theme names are the app's own (src/lib/i18n in the app): keep them as it has them.
import type { Lang } from './site'

/** The themes to add: `id` is the name of its .css and screenshots. */
export const CSS_THEMES = [
  { id: 'e-ink', name: 'E-Ink' },
  { id: 'liquid-glass', name: 'Liquid Glass' },
  { id: 'netscape', name: 'Netscape Navigator' },
] as const
type CssThemeId = (typeof CSS_THEMES)[number]['id']

/** The themes the app comes with: its id there, page, text, secondary text, accent, and whether it is dark (settings.svelte.ts). */
export const BUILT_IN = [
  ['light', 'light', '#fbfaf7', '#1d1d1b', '#77756e', '#a4202a', false],
  ['dark', 'dark', '#121212', '#e6e4dd', '#8d8b84', '#d8434f', true],
  ['sepia', 'sepia', '#f4ecd8', '#433422', '#8a7a63', '#9c2a1f', false],
  ['book', 'book', '#f1e7d0', '#2b2118', '#7a6a53', '#8a3324', false],
  ['paper', 'paper', '#ffffff', '#202124', '#6b6f76', '#1a73e8', false],
  ['mint', 'mint', '#e6efe6', '#1f2d22', '#5e7a63', '#2e7d4f', false],
  ['solarized', 'solarized-light', '#fdf6e3', '#586e75', '#93a1a1', '#268bd2', false],
  ['solarDark', 'solarized-dark', '#002b36', '#93a1a1', '#657b83', '#2aa198', true],
  ['nord', 'nord', '#2e3440', '#d8dee9', '#8a93a6', '#88c0d0', true],
  ['gruvbox', 'gruvbox', '#282828', '#ebdbb2', '#a89984', '#fabd2f', true],
  ['dracula', 'dracula', '#282a36', '#f8f8f2', '#9aa0c0', '#bd93f9', true],
  ['midnight', 'midnight', '#0f172a', '#e2e8f0', '#8393ab', '#60a5fa', true],
  ['forest', 'forest', '#14201a', '#d9e6d6', '#84a08a', '#8fd18f', true],
  ['amber', 'amber', '#1a1208', '#ffb454', '#b07d3a', '#ffcc66', true],
  ['black', 'black', '#000000', '#d4d4d4', '#7d7d7d', '#ff6b6b', true],
] as const
type BuiltInId = (typeof BUILT_IN)[number][0]

const SAME = { solarized: 'Solarized', nord: 'Nord', gruvbox: 'Gruvbox', dracula: 'Dracula' }

export interface ThemeStrings {
  nav: string
  title: string
  description: string
  heading: string
  lead: string
  howLink: string
  previewLabel: string
  library: string
  settings: string
  light: string
  dark: string
  copy: string
  copied: string
  copyFailed: string
  download: string
  themes: Record<CssThemeId, string>
  howTitle: string
  /** `<b>` marks the app's own menu names. */
  steps: string[]
  notesTitle: string
  notes: string[]
  builtInTitle: string
  builtInSub: string
  names: Record<BuiltInId, string>
  ownTitle: string
  own: string[]
}

export const THEME_STRINGS: Record<Lang, ThemeStrings> = {
  en: {
    nav: 'Themes',
    title: 'Readahead Themes: E-Ink, Liquid Glass, Netscape and more',
    description: 'Open source themes for the Readahead ebook reader: an E-Ink theme, Liquid Glass and Netscape Navigator in CSS, with steps to add them, and the 15 built-in colour themes.',
    heading: 'Themes',
    lead: 'Change how Readahead looks. Copy a theme, paste it into the app, and it applies at once, with no download or restart.',
    howLink: 'How to add a theme',
    previewLabel: 'Readahead with this theme',
    library: 'Library',
    settings: 'Settings',
    light: 'Light',
    dark: 'Dark',
    copy: 'Copy CSS',
    copied: 'Copied',
    copyFailed: 'Could not copy. Download the file instead.',
    download: 'Download .css',
    themes: {
      'e-ink': 'Black on paper with hard lines, grey covers and no animations or blur. Made for Boox, Bigme and other e-ink screens.',
      'liquid-glass': 'Clear glass capsules and floating panels over a soft wash of colour. It takes its colours from the theme you have picked.',
      netscape: 'Grey toolbars and chiselled buttons, as browsers looked in 1997.',
    },
    howTitle: 'How to add a theme',
    steps: [
      'Press <b>Copy CSS</b> on a theme above.',
      'In Readahead, open <b>Settings → Advanced → Custom CSS</b>. While reading a book, it is in the reader’s settings under <b>Theme → Custom CSS</b>.',
      'Paste into the box named <b>App</b>. The theme applies at once.',
      'Pick a light or a dark theme under <b>Settings → Appearance → Theme</b> to get the light or the dark look.',
    ],
    notesTitle: 'Good to know',
    notes: [
      'These themes restyle the app: its library, bars, menus and settings. Book pages keep the colours of the theme picked in the app.',
      'To remove a theme, clear the <b>App</b> box.',
      'Themes are not synced. Add yours on each device.',
    ],
    builtInTitle: 'Already in the app',
    builtInSub: 'These need no copying: pick one under Settings → Appearance → Theme. They colour the book pages too.',
    names: { light: 'Light', dark: 'Dark', sepia: 'Sepia', book: 'Book', paper: 'Paper', mint: 'Mint', solarDark: 'Solar dark', midnight: 'Midnight', forest: 'Forest', amber: 'Amber', black: 'Black', ...SAME },
    ownTitle: 'Make your own',
    own: [
      'For your own colours, pick <b>Custom</b> under <b>Settings → Appearance → Theme</b> and choose the page, text and accent. Book pages take them too.',
      'To change shapes and spacing, start from one of the files above and edit it. Add <code>!important</code> where a rule must win over the theme.',
    ],
  },
  ru: {
    nav: 'Темы',
    title: 'Темы Readahead: E-Ink, Liquid Glass, Netscape и другие',
    description: 'Темы с открытым кодом для читалки Readahead: тема для E-Ink, Liquid Glass и Netscape Navigator на CSS с инструкцией по установке и 15 встроенных цветовых тем.',
    heading: 'Темы',
    lead: 'Измените вид Readahead. Скопируйте тему, вставьте в приложение — и она сразу применится, без скачивания и перезапуска.',
    howLink: 'Как добавить тему',
    previewLabel: 'Readahead с этой темой',
    library: 'Библиотека',
    settings: 'Настройки',
    light: 'Светлая',
    dark: 'Тёмная',
    copy: 'Скопировать CSS',
    copied: 'Скопировано',
    copyFailed: 'Не удалось скопировать. Скачайте файл.',
    download: 'Скачать .css',
    themes: {
      'e-ink': 'Чёрное на бумаге, чёткие линии, серые обложки, без анимаций и размытия. Для Boox, Bigme и других экранов E-Ink.',
      'liquid-glass': 'Прозрачные стеклянные капсулы и парящие панели на мягком цветном фоне. Цвета берёт из выбранной вами темы.',
      netscape: 'Серые панели и объёмные кнопки, как у браузеров 1997 года.',
    },
    howTitle: 'Как добавить тему',
    steps: [
      'Нажмите <b>Скопировать CSS</b> у темы выше.',
      'В Readahead откройте <b>Настройки → Дополнительно → Свой CSS</b>. Во время чтения это в настройках читалки: <b>Тема → Свой CSS</b>.',
      'Вставьте в поле <b>Приложение</b>. Тема применится сразу.',
      'Выберите светлую или тёмную тему в <b>Настройки → Оформление → Тема</b>, чтобы получить светлый или тёмный вид.',
    ],
    notesTitle: 'Полезно знать',
    notes: [
      'Эти темы меняют вид приложения: библиотеки, панелей, меню и настроек. Страницы книг сохраняют цвета темы, выбранной в приложении.',
      'Чтобы убрать тему, очистите поле <b>Приложение</b>.',
      'Темы не синхронизируются. Добавьте свою на каждом устройстве.',
    ],
    builtInTitle: 'Уже в приложении',
    builtInSub: 'Их не нужно копировать: выберите в «Настройки → Оформление → Тема». Они меняют и цвета страниц книг.',
    names: { light: 'Светлая', dark: 'Тёмная', sepia: 'Сепия', book: 'Книга', paper: 'Бумага', mint: 'Мята', solarDark: 'Solarized тёмная', midnight: 'Полночь', forest: 'Лес', amber: 'Янтарь', black: 'Чёрная', ...SAME },
    ownTitle: 'Сделайте свою',
    own: [
      'Для своих цветов выберите <b>Своя</b> в <b>Настройки → Оформление → Тема</b> и задайте цвет страницы, текста и акцента. Их получат и страницы книг.',
      'Чтобы изменить формы и отступы, возьмите один из файлов выше и отредактируйте. Добавьте <code>!important</code>, если правило должно быть сильнее темы.',
    ],
  },
  ro: {
    nav: 'Teme',
    title: 'Teme pentru Readahead: E-Ink, Liquid Glass, Netscape și altele',
    description: 'Teme open source pentru cititorul de cărți Readahead: o temă E-Ink, Liquid Glass și Netscape Navigator în CSS, cu pașii de instalare, și cele 15 teme de culori incluse.',
    heading: 'Teme',
    lead: 'Schimbă felul în care arată Readahead. Copiază o temă, lipește-o în aplicație și se aplică imediat, fără descărcare sau repornire.',
    howLink: 'Cum adaugi o temă',
    previewLabel: 'Readahead cu această temă',
    library: 'Bibliotecă',
    settings: 'Setări',
    light: 'Luminoasă',
    dark: 'Întunecată',
    copy: 'Copiază CSS',
    copied: 'Copiat',
    copyFailed: 'Nu s-a putut copia. Descarcă fișierul.',
    download: 'Descarcă .css',
    themes: {
      'e-ink': 'Negru pe hârtie, linii clare, coperți gri, fără animații sau estompare. Pentru Boox, Bigme și alte ecrane E-Ink.',
      'liquid-glass': 'Capsule de sticlă clară și panouri plutitoare peste un fundal colorat moale. Preia culorile temei alese.',
      netscape: 'Bare gri și butoane în relief, cum arătau browserele în 1997.',
    },
    howTitle: 'Cum adaugi o temă',
    steps: [
      'Apasă <b>Copiază CSS</b> la o temă de mai sus.',
      'În Readahead, deschide <b>Setări → Avansat → CSS personalizat</b>. În timpul citirii, îl găsești în setările cititorului, la <b>Temă → CSS personalizat</b>.',
      'Lipește în caseta <b>Aplicație</b>. Tema se aplică imediat.',
      'Alege o temă luminoasă sau întunecată la <b>Setări → Aspect → Temă</b> pentru varianta luminoasă sau întunecată.',
    ],
    notesTitle: 'Bine de știut',
    notes: [
      'Aceste teme schimbă aplicația: biblioteca, barele, meniurile și setările. Paginile cărților păstrează culorile temei alese în aplicație.',
      'Pentru a scoate o temă, golește caseta <b>Aplicație</b>.',
      'Temele nu se sincronizează. Adaug-o pe fiecare dispozitiv.',
    ],
    builtInTitle: 'Deja în aplicație',
    builtInSub: 'Nu trebuie copiate: alege una la Setări → Aspect → Temă. Colorează și paginile cărților.',
    names: { light: 'Luminoasă', dark: 'Întunecată', sepia: 'Sepia', book: 'Carte', paper: 'Hârtie', mint: 'Mentă', solarDark: 'Solarized închisă', midnight: 'Miezul nopții', forest: 'Pădure', amber: 'Chihlimbar', black: 'Neagră', ...SAME },
    ownTitle: 'Fă-ți propria temă',
    own: [
      'Pentru culorile tale, alege <b>Personalizată</b> la <b>Setări → Aspect → Temă</b> și stabilește pagina, textul și accentul. Le primesc și paginile cărților.',
      'Ca să schimbi formele și spațiile, pornește de la un fișier de mai sus și modifică-l. Adaugă <code>!important</code> unde o regulă trebuie să treacă peste temă.',
    ],
  },
  fr: {
    nav: 'Thèmes',
    title: 'Thèmes Readahead : E-Ink, Liquid Glass, Netscape et plus',
    description: 'Thèmes open source pour la liseuse Readahead : un thème E-Ink, Liquid Glass et Netscape Navigator en CSS, avec la marche à suivre, et les 15 thèmes de couleurs intégrés.',
    heading: 'Thèmes',
    lead: 'Changez l’apparence de Readahead. Copiez un thème, collez-le dans l’appli, et il s’applique aussitôt, sans téléchargement ni redémarrage.',
    howLink: 'Comment ajouter un thème',
    previewLabel: 'Readahead avec ce thème',
    library: 'Bibliothèque',
    settings: 'Réglages',
    light: 'Clair',
    dark: 'Sombre',
    copy: 'Copier le CSS',
    copied: 'Copié',
    copyFailed: 'Copie impossible. Téléchargez plutôt le fichier.',
    download: 'Télécharger le .css',
    themes: {
      'e-ink': 'Noir sur papier, traits nets, couvertures grises, sans animation ni flou. Pour les Boox, Bigme et autres écrans E-Ink.',
      'liquid-glass': 'Capsules de verre clair et panneaux flottants sur un doux fond de couleurs. Il reprend les couleurs du thème choisi.',
      netscape: 'Barres grises et boutons en relief, comme les navigateurs de 1997.',
    },
    howTitle: 'Comment ajouter un thème',
    steps: [
      'Appuyez sur <b>Copier le CSS</b> sous un thème ci-dessus.',
      'Dans Readahead, ouvrez <b>Réglages → Avancé → CSS personnalisé</b>. Pendant la lecture, c’est dans les réglages de la liseuse, sous <b>Thème → CSS personnalisé</b>.',
      'Collez dans la zone <b>Appli</b>. Le thème s’applique aussitôt.',
      'Choisissez un thème clair ou sombre dans <b>Réglages → Apparence → Thème</b> pour obtenir la version claire ou sombre.',
    ],
    notesTitle: 'Bon à savoir',
    notes: [
      'Ces thèmes habillent l’appli : bibliothèque, barres, menus et réglages. Les pages des livres gardent les couleurs du thème choisi dans l’appli.',
      'Pour retirer un thème, videz la zone <b>Appli</b>.',
      'Les thèmes ne sont pas synchronisés. Ajoutez le vôtre sur chaque appareil.',
    ],
    builtInTitle: 'Déjà dans l’appli',
    builtInSub: 'Rien à copier : choisissez-en un dans Réglages → Apparence → Thème. Ils colorent aussi les pages des livres.',
    names: { light: 'Clair', dark: 'Sombre', sepia: 'Sépia', book: 'Livre', paper: 'Papier', mint: 'Menthe', solarDark: 'Solarized sombre', midnight: 'Minuit', forest: 'Forêt', amber: 'Ambre', black: 'Noir', ...SAME },
    ownTitle: 'Créez le vôtre',
    own: [
      'Pour vos propres couleurs, choisissez <b>Personnalisé</b> dans <b>Réglages → Apparence → Thème</b> et réglez la page, le texte et l’accent. Les pages des livres les prennent aussi.',
      'Pour changer les formes et les espacements, partez d’un des fichiers ci-dessus et modifiez-le. Ajoutez <code>!important</code> quand une règle doit l’emporter sur le thème.',
    ],
  },
}
