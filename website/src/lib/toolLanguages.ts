// SEO catalog of all 22 BookTranslator languages and 11 PdfToEpub OCR languages, with natural localized names,
// grammatical phrases in EN/RU/RO/FR, model sizes, and structured-data builders for /tools/.
import type { Lang } from './site'

export interface TranslateLanguage {
  code: string
  slug: string
  native: string
  featured?: boolean
  /** Approximate compact model size in MB (en->lang or lang->en). */
  modelMb: number
  /** Display name in each website language. */
  name: Record<Lang, string>
  /** Natural target phrase: EN "Spanish", RU "испанский" (на ...), RO "spaniolă" (în ...), FR "espagnol" (en ...). */
  toName: Record<Lang, string>
}

export interface OcrLanguage {
  ocrCode: string
  code: string
  slug: string
  native: string
  name: Record<Lang, string>
  /** Natural phrase: EN "Russian", RU "на русском", RO "în rusă", FR "en russe". */
  inPhrase: Record<Lang, string>
}

export const TRANSLATE_LANGUAGES: readonly TranslateLanguage[] = [
  { code: 'en', slug: 'english', native: 'English', featured: true, modelMb: 20, name: { en: 'English', ru: 'Английский', ro: 'Engleză', fr: 'Anglais' }, toName: { en: 'English', ru: 'английский', ro: 'engleză', fr: 'anglais' } },
  { code: 'es', slug: 'spanish', native: 'Español', featured: true, modelMb: 21, name: { en: 'Spanish', ru: 'Испанский', ro: 'Spaniolă', fr: 'Espagnol' }, toName: { en: 'Spanish', ru: 'испанский', ro: 'spaniolă', fr: 'espagnol' } },
  { code: 'fr', slug: 'french', native: 'Français', featured: true, modelMb: 25, name: { en: 'French', ru: 'Французский', ro: 'Franceză', fr: 'Français' }, toName: { en: 'French', ru: 'французский', ro: 'franceză', fr: 'français' } },
  { code: 'de', slug: 'german', native: 'Deutsch', featured: true, modelMb: 21, name: { en: 'German', ru: 'Немецкий', ro: 'Germană', fr: 'Allemand' }, toName: { en: 'German', ru: 'немецкий', ro: 'germană', fr: 'allemand' } },
  { code: 'ru', slug: 'russian', native: 'Русский', featured: true, modelMb: 20, name: { en: 'Russian', ru: 'Русский', ro: 'Rusă', fr: 'Russe' }, toName: { en: 'Russian', ru: 'русский', ro: 'rusă', fr: 'russe' } },
  { code: 'ro', slug: 'romanian', native: 'Română', featured: true, modelMb: 21, name: { en: 'Romanian', ru: 'Румынский', ro: 'Română', fr: 'Roumain' }, toName: { en: 'Romanian', ru: 'румынский', ro: 'română', fr: 'roumain' } },
  { code: 'it', slug: 'italian', native: 'Italiano', featured: true, modelMb: 21, name: { en: 'Italian', ru: 'Итальянский', ro: 'Italiană', fr: 'Italien' }, toName: { en: 'Italian', ru: 'итальянский', ro: 'italiană', fr: 'italien' } },
  { code: 'pt', slug: 'portuguese', native: 'Português', featured: true, modelMb: 21, name: { en: 'Portuguese', ru: 'Португальский', ro: 'Portugheză', fr: 'Portugais' }, toName: { en: 'Portuguese', ru: 'португальский', ro: 'portugheză', fr: 'portugais' } },
  { code: 'uk', slug: 'ukrainian', native: 'Українська', modelMb: 20, name: { en: 'Ukrainian', ru: 'Украинский', ro: 'Ucraineană', fr: 'Ukrainien' }, toName: { en: 'Ukrainian', ru: 'украинский', ro: 'ucraineană', fr: 'ukrainien' } },
  { code: 'pl', slug: 'polish', native: 'Polski', modelMb: 21, name: { en: 'Polish', ru: 'Польский', ro: 'Poloneză', fr: 'Polonais' }, toName: { en: 'Polish', ru: 'польский', ro: 'poloneză', fr: 'polonais' } },
  { code: 'nl', slug: 'dutch', native: 'Nederlands', modelMb: 21, name: { en: 'Dutch', ru: 'Нидерландский', ro: 'Olandeză', fr: 'Néerlandais' }, toName: { en: 'Dutch', ru: 'нидерландский', ro: 'olandeză', fr: 'néerlandais' } },
  { code: 'cs', slug: 'czech', native: 'Čeština', modelMb: 21, name: { en: 'Czech', ru: 'Чешский', ro: 'Cehă', fr: 'Tchèque' }, toName: { en: 'Czech', ru: 'чешский', ro: 'cehă', fr: 'tchèque' } },
  { code: 'tr', slug: 'turkish', native: 'Türkçe', modelMb: 21, name: { en: 'Turkish', ru: 'Турецкий', ro: 'Turcă', fr: 'Turc' }, toName: { en: 'Turkish', ru: 'турецкий', ro: 'turcă', fr: 'turc' } },
  { code: 'bg', slug: 'bulgarian', native: 'Български', modelMb: 20, name: { en: 'Bulgarian', ru: 'Болгарский', ro: 'Bulgară', fr: 'Bulgare' }, toName: { en: 'Bulgarian', ru: 'болгарский', ro: 'bulgară', fr: 'bulgare' } },
  { code: 'hu', slug: 'hungarian', native: 'Magyar', modelMb: 21, name: { en: 'Hungarian', ru: 'Венгерский', ro: 'Maghiară', fr: 'Hongrois' }, toName: { en: 'Hungarian', ru: 'венгерский', ro: 'maghiară', fr: 'hongrois' } },
  { code: 'el', slug: 'greek', native: 'Ελληνικά', modelMb: 21, name: { en: 'Greek', ru: 'Греческий', ro: 'Greacă', fr: 'Grec' }, toName: { en: 'Greek', ru: 'греческий', ro: 'greacă', fr: 'grec' } },
  { code: 'sv', slug: 'swedish', native: 'Svenska', modelMb: 20, name: { en: 'Swedish', ru: 'Шведский', ro: 'Suedeză', fr: 'Suédois' }, toName: { en: 'Swedish', ru: 'шведский', ro: 'suedeză', fr: 'suédois' } },
  { code: 'fi', slug: 'finnish', native: 'Suomi', modelMb: 21, name: { en: 'Finnish', ru: 'Финский', ro: 'Finlandeză', fr: 'Finnois' }, toName: { en: 'Finnish', ru: 'финский', ro: 'finlandeză', fr: 'finnois' } },
  { code: 'da', slug: 'danish', native: 'Dansk', modelMb: 20, name: { en: 'Danish', ru: 'Датский', ro: 'Daneză', fr: 'Danois' }, toName: { en: 'Danish', ru: 'датский', ro: 'daneză', fr: 'danois' } },
  { code: 'sk', slug: 'slovak', native: 'Slovenčina', modelMb: 21, name: { en: 'Slovak', ru: 'Словацкий', ro: 'Slovacă', fr: 'Slovaque' }, toName: { en: 'Slovak', ru: 'словацкий', ro: 'slovacă', fr: 'slovaque' } },
  { code: 'sl', slug: 'slovenian', native: 'Slovenščina', modelMb: 21, name: { en: 'Slovenian', ru: 'Словенский', ro: 'Slovenă', fr: 'Slovène' }, toName: { en: 'Slovenian', ru: 'словенский', ro: 'slovenă', fr: 'slovène' } },
  { code: 'hr', slug: 'croatian', native: 'Hrvatski', modelMb: 21, name: { en: 'Croatian', ru: 'Хорватский', ro: 'Croată', fr: 'Croate' }, toName: { en: 'Croatian', ru: 'хорватский', ro: 'croată', fr: 'croate' } },
] as const

export const OCR_LANGUAGES: readonly OcrLanguage[] = [
  { ocrCode: 'eng', code: 'en', slug: 'english', native: 'English', name: { en: 'English', ru: 'Английский', ro: 'Engleză', fr: 'Anglais' }, inPhrase: { en: 'English', ru: 'на английском', ro: 'în engleză', fr: 'en anglais' } },
  { ocrCode: 'rus', code: 'ru', slug: 'russian', native: 'Русский', name: { en: 'Russian', ru: 'Русский', ro: 'Rusă', fr: 'Russe' }, inPhrase: { en: 'Russian', ru: 'на русском', ro: 'în rusă', fr: 'en russe' } },
  { ocrCode: 'fra', code: 'fr', slug: 'french', native: 'Français', name: { en: 'French', ru: 'Французский', ro: 'Franceză', fr: 'Français' }, inPhrase: { en: 'French', ru: 'на французском', ro: 'în franceză', fr: 'en français' } },
  { ocrCode: 'deu', code: 'de', slug: 'german', native: 'Deutsch', name: { en: 'German', ru: 'Немецкий', ro: 'Germană', fr: 'Allemand' }, inPhrase: { en: 'German', ru: 'на немецком', ro: 'în germană', fr: 'en allemand' } },
  { ocrCode: 'spa', code: 'es', slug: 'spanish', native: 'Español', name: { en: 'Spanish', ru: 'Испанский', ro: 'Spaniolă', fr: 'Espagnol' }, inPhrase: { en: 'Spanish', ru: 'на испанском', ro: 'în spaniolă', fr: 'en espagnol' } },
  { ocrCode: 'ron', code: 'ro', slug: 'romanian', native: 'Română', name: { en: 'Romanian', ru: 'Румынский', ro: 'Română', fr: 'Roumain' }, inPhrase: { en: 'Romanian', ru: 'на румынском', ro: 'în română', fr: 'en roumain' } },
  { ocrCode: 'ita', code: 'it', slug: 'italian', native: 'Italiano', name: { en: 'Italian', ru: 'Итальянский', ro: 'Italiană', fr: 'Italien' }, inPhrase: { en: 'Italian', ru: 'на итальянском', ro: 'în italiană', fr: 'en italien' } },
  { ocrCode: 'por', code: 'pt', slug: 'portuguese', native: 'Português', name: { en: 'Portuguese', ru: 'Португальский', ro: 'Portugheză', fr: 'Portugais' }, inPhrase: { en: 'Portuguese', ru: 'на португальском', ro: 'în portugheză', fr: 'en portugais' } },
  { ocrCode: 'nld', code: 'nl', slug: 'dutch', native: 'Nederlands', name: { en: 'Dutch', ru: 'Нидерландский', ro: 'Olandeză', fr: 'Néerlandais' }, inPhrase: { en: 'Dutch', ru: 'на нидерландском', ro: 'în olandeză', fr: 'en néerlandais' } },
  { ocrCode: 'pol', code: 'pl', slug: 'polish', native: 'Polski', name: { en: 'Polish', ru: 'Польский', ro: 'Poloneză', fr: 'Polonais' }, inPhrase: { en: 'Polish', ru: 'на польском', ro: 'în poloneză', fr: 'en polonais' } },
  { ocrCode: 'ukr', code: 'uk', slug: 'ukrainian', native: 'Українська', name: { en: 'Ukrainian', ru: 'Украинский', ro: 'Ucraineană', fr: 'Ukrainien' }, inPhrase: { en: 'Ukrainian', ru: 'на украинском', ro: 'în ucraineană', fr: 'en ukrainien' } },
] as const

export const TRANSLATE_LANG_PAGES = TRANSLATE_LANGUAGES.map((l) => `tools/translate-epub/to-${l.slug}`)
export const OCR_LANG_PAGES = OCR_LANGUAGES.map((l) => `tools/pdf-to-epub/${l.slug}`)

export interface SeoFaq {
  q: string
  a: string
}

export interface ToolSeoContent {
  title: string
  description: string
  h1: string
  lead: string
  eyebrow: string
  howToTitle: string
  steps: { title: string; text: string }[]
  featuresTitle: string
  features: { title: string; text: string }[]
  languagesTitle: string
  languagesSub: string
  allLanguagesLabel: string
  faqTitle: string
  faqs: SeoFaq[]
  crossToolLabel: string
  crossToolTitle: string
  crossToolText: string
  crossToolCta: string
  ctaTitle: string
  ctaBody: string
  ctaWeb: string
  ctaDownload: string
  breadcrumbHome: string
  breadcrumbTools: string
  breadcrumbParent?: string
  breadcrumbCurrent: string
}

export function buildTranslateSeo(lang: Lang, target?: TranslateLanguage): ToolSeoContent {
  const to = target?.toName[lang]
  const name = target?.name[lang]
  const native = target?.native
  const mb = target?.modelMb ?? 20

  if (lang === 'ru') {
    return {
      title: target
        ? `Перевести EPUB на ${to} офлайн, с открытым кодом · Readahead`
        : 'Офлайн-переводчик EPUB и книг с открытым кодом (22 языка, билингва) · Readahead',
      description: target
        ? `Переводите книги EPUB, FB2, TXT и Markdown на ${to} (${native}) прямо в браузере без загрузки на сервер. Офлайн-нейросети Mozilla, сохранение верстки и двуязычный режим.`
        : 'Переводите книги EPUB, FB2, TXT и Markdown на 22 языка прямо в браузере без загрузки на сервер. Офлайн-нейросети Mozilla Firefox Translations, двуязычный режим и чтение в Readahead.',
      h1: target ? `Перевод EPUB на ${to} прямо в браузере` : 'Офлайн-переводчик книг EPUB с открытым кодом',
      lead: target
        ? `Переведите любую книгу EPUB, FB2, TXT или Markdown на ${to} (${native}) целиком в своём браузере. Нейросетевая модель Mozilla (~${mb} МБ) скачивается один раз и работает полностью локально — текст книги никуда не отправляется.`
        : 'Переводите книги EPUB, FB2, TXT и Markdown целиком на 22 языка прямо в браузере с помощью офлайн-моделей Mozilla Firefox Translations. Обложка, оглавление, иллюстрации и сноски сохраняются.',
      eyebrow: target ? `Перевод книг · ${name} (${native})` : 'Офлайн-переводчик книг · 22 языка',
      howToTitle: target ? `Как перевести EPUB на ${to}` : 'Как перевести книгу EPUB',
      steps: [
        { title: 'Выберите или перетащите книгу', text: 'Поддерживаются EPUB, FB2, FBZ, TXT и Markdown без DRM. Файл остаётся на вашем устройстве.' },
        { title: target ? `Язык перевода — ${name}` : 'Выберите язык перевода', text: target ? `Язык оригинала определяется автоматически, а ${to} уже выбран целью. При желании включите двуязычный режим.` : 'Язык оригинала определяется автоматически; выберите любой из 22 целевых языков и при желании включите двуязычный режим.' },
        { title: 'Дождитесь офлайн-перевода', text: `Языковой пакет Mozilla (~${mb} МБ) кэшируется в браузере один раз. Перевод идёт в фоновых потоках с живым предпросмотром абзацев.` },
        { title: 'Скачайте EPUB или откройте в Readahead', text: 'Сохраните готовый переведённый EPUB на устройство или сразу читайте его в Readahead.' },
      ],
      featuresTitle: 'Что сохраняется и как это работает',
      features: [
        { title: 'Оригинальная вёрстка и картинки', text: 'EPUB переводится «на месте»: стили CSS, обложка, иллюстрации, ссылки, сноски и оглавление остаются нетронутыми.' },
        { title: 'Двуязычные книги (билингва)', text: 'Включите двуязычный режим, чтобы видеть каждый абзац оригинала вместе с переводом — удобно для изучения языков.' },
        { title: '100% приватно в браузере', text: 'Никаких облачных API и лимитов символов. После загрузки модели перевод работает даже без интернета.' },
        { title: 'Прямой перевод и через английский', text: 'Любая пара из 22 языков работает автоматически: неанглоязычные пары переводятся локально через английский.' },
      ],
      languagesTitle: 'Перевести EPUB на другой язык',
      languagesSub: 'Выберите целевой язык — переводчик откроется с готовой настройкой для этого направления.',
      allLanguagesLabel: 'Все 22 языка',
      faqTitle: 'Частые вопросы',
      faqs: [
        { q: target ? `Открыт ли код переводчика EPUB на ${to}?` : 'Открыт ли код переводчика книг EPUB?', a: 'Да, код открыт, без регистрации, лимита страниц и платных API-ключей. Работает на открытых моделях Mozilla Firefox Translations (MPL-2.0).' },
        { q: 'Отправляется ли моя книга на сервер?', a: 'Нет. Из сети загружается только языковая модель Mozilla с проверкой SHA-256 и кэшируется в IndexedDB вашего браузера. Текст книги никогда не покидает устройство.' },
        { q: 'Какие форматы поддерживаются кроме EPUB?', a: 'Можно переводить EPUB, FB2, FBZ, TXT и Markdown — результат всегда сохраняется как чистый EPUB 3. Если у вас PDF, сначала конвертируйте его в EPUB.' },
        { q: 'Можно ли сделать двуязычную книгу?', a: 'Да. Перед запуском включите переключатель «Двуязычное издание», и каждый оригинальный абзац останется над переводом.' },
      ],
      crossToolLabel: 'Нужно перевести PDF?',
      crossToolTitle: 'Сначала конвертируйте PDF в EPUB',
      crossToolText: 'Превратите обычный или отсканированный PDF в EPUB с OCR на 11 языках, а затем в один клик отправьте его в переводчик.',
      crossToolCta: 'Открыть PDF → EPUB',
      ctaTitle: 'Читайте и переводите книги прямо в Readahead',
      ctaBody: 'Readahead — читалка с открытым кодом для Windows, Mac, Linux, Android, iOS и веба со встроенным каталогом плагинов.',
      ctaWeb: 'Открыть Readahead Web',
      ctaDownload: 'Скачать Readahead',
      breadcrumbHome: 'Главная',
      breadcrumbTools: 'Инструменты',
      breadcrumbParent: target ? 'Переводчик EPUB' : undefined,
      breadcrumbCurrent: target ? `На ${to}` : 'Переводчик EPUB',
    }
  }

  if (lang === 'ro') {
    return {
      title: target
        ? `Traduce EPUB în ${to} offline, open source · Readahead`
        : 'Traducător EPUB și cărți gratuit offline (22 de limbi, bilingv) · Readahead',
      description: target
        ? `Traduce cărți EPUB, FB2, TXT și Markdown în ${to} (${native}) direct în browser, fără încărcare pe server. Modele neuronale offline Mozilla, aspect păstrat și mod bilingv.`
        : 'Traduce cărți EPUB, FB2, TXT și Markdown în 22 de limbi offline direct în browser cu Mozilla Firefox Translations, mod bilingv și citire în Readahead.',
      h1: target ? `Traduce EPUB în ${to} open source, direct în browser` : 'Traducător EPUB și cărți offline în browser',
      lead: target
        ? `Traduce orice carte EPUB, FB2, TXT sau Markdown în ${to} (${native}) 100% local. Modelul neuronal Mozilla (~${mb} MB) se descarcă o singură dată și traduce fără ca fișierul tău să părăsească dispozitivul.`
        : 'Traduce cărți întregi EPUB, FB2, TXT și Markdown în 22 de limbi direct în browser cu modelele neuronale offline Mozilla Firefox Translations, păstrând coperta, imaginile și cuprinsul.',
      eyebrow: target ? `Traducere cărți · ${name} (${native})` : 'Traducător offline · 22 de limbi',
      howToTitle: target ? `Cum traduci un EPUB în ${to}` : 'Cum traduci o carte EPUB',
      steps: [
        { title: 'Încarcă sau trage cartea', text: 'Acceptă fișiere EPUB, FB2, FBZ, TXT și Markdown fără DRM. Cartea rămâne local în browserul tău.' },
        { title: target ? `Limba țintă: ${name}` : 'Alege limba țintă', text: target ? `Limba cărții este detectată automat, iar ${to} este deja selectată. Poți activa și ediția bilingvă.` : 'Limba originală se detectează automat; alege oricare dintre cele 22 de limbi și activează opțional modul bilingv.' },
        { title: 'Traducere neuronală offline', text: `Modelul Mozilla (~${mb} MB) este păstrat în cache-ul local al browserului, iar paragrafele se traduc pe fire de fundal.` },
        { title: 'Descarcă EPUB sau citește în Readahead', text: 'Salvează EPUB-ul tradus pe dispozitiv sau deschide-l imediat în Readahead.' },
      ],
      featuresTitle: 'De ce să traduci cărțile local în browser',
      features: [
        { title: 'Aspect și imagini păstrate', text: 'Fișierele EPUB sunt traduse pe loc: stilurile CSS, coperta, imaginile, notele de subsol și cuprinsul rămân intacte.' },
        { title: 'Ediție bilingvă opțională', text: 'Păstrează fiecare paragraf original deasupra traducerii — ideal pentru învățarea limbilor străine.' },
        { title: '100% privat, fără upload', text: 'Nicio propoziție din carte nu este trimisă la un server. După descărcarea modelului, traducerea merge și offline.' },
        { title: '22 de limbi, orice combinație', text: 'Combinațiile fără engleză pivotează automat local prin engleză folosind două modele în cache.' },
      ],
      languagesTitle: 'Traduce EPUB în altă limbă',
      languagesSub: 'Alege limba dorită pentru a deschide traducătorul preconfigurat.',
      allLanguagesLabel: 'Toate cele 22 de limbi',
      faqTitle: 'Întrebări frecvente',
      faqs: [
        { q: target ? `Este open source traducătorul de EPUB în ${to}?` : 'Este open source acest traducător de EPUB?', a: 'Da, open source, fără cont, fără limită de pagini și fără chei API. Folosește modelele Mozilla Firefox Translations (MPL-2.0).' },
        { q: 'Este încărcată cartea mea pe un server?', a: 'Nu. Se descarcă doar modelul de limbă de la Mozilla (verificat SHA-256) în cache-ul browserului; cartea nu părăsește dispozitivul.' },
        { q: 'Ce alte formate sunt suportate?', a: 'EPUB, FB2, FBZ, TXT și Markdown — toate sunt salvate ca EPUB 3 curat. Pentru PDF-uri, convertește-le mai întâi în EPUB.' },
        { q: 'Pot crea o carte bilingvă?', a: 'Da. Activează comutatorul „Ediție bilingvă” înainte de a porni traducerea pentru a păstra textul original lângă traducere.' },
      ],
      crossToolLabel: 'Ai un PDF de tradus?',
      crossToolTitle: 'Convertește mai întâi PDF în EPUB',
      crossToolText: 'Transformă PDF-uri și cărți scanate în EPUB cu OCR în 11 limbi, apoi trimite EPUB-ul direct la traducător cu un clic.',
      crossToolCta: 'Deschide PDF → EPUB',
      ctaTitle: 'Citește și traduce cărți direct în Readahead',
      ctaBody: 'Readahead este un cititor open source pentru Windows, Mac, Linux, Android, iOS și Web, cu toate pluginurile instalabile rapid.',
      ctaWeb: 'Deschide Readahead Web',
      ctaDownload: 'Descarcă Readahead',
      breadcrumbHome: 'Acasă',
      breadcrumbTools: 'Unelte',
      breadcrumbParent: target ? 'Traducător EPUB' : undefined,
      breadcrumbCurrent: target ? `În ${to}` : 'Traducător EPUB',
    }
  }

  if (lang === 'fr') {
    return {
      title: target
        ? `Traduire un EPUB en ${to} hors ligne, en open source · Readahead`
        : 'Traducteur EPUB et livres gratuit hors ligne (22 langues, bilingue) · Readahead',
      description: target
        ? `Traduisez des livres EPUB, FB2, TXT et Markdown en ${to} (${native}) directement dans votre navigateur, sans envoi sur serveur. Modèles neuronaux Mozilla hors ligne et mode bilingue.`
        : 'Traduisez des livres EPUB, FB2, TXT et Markdown en 22 langues hors ligne dans votre navigateur avec Mozilla Firefox Translations, mode bilingue et lecture dans Readahead.',
      h1: target ? `Traduire un EPUB en ${to} dans votre navigateur, en open source` : 'Traducteur EPUB et livres hors ligne dans le navigateur',
      lead: target
        ? `Traduisez n’importe quel livre EPUB, FB2, TXT ou Markdown en ${to} (${native}) entièrement en local. Le modèle neuronal Mozilla (~${mb} Mo) est mis en cache une seule fois — votre livre ne quitte jamais votre appareil.`
        : 'Traduisez des livres entiers EPUB, FB2, TXT et Markdown en 22 langues directement dans votre navigateur grâce aux modèles neuronaux hors ligne Mozilla Firefox Translations.',
      eyebrow: target ? `Traduction de livres · ${name} (${native})` : 'Traducteur hors ligne · 22 langues',
      howToTitle: target ? `Comment traduire un EPUB en ${to}` : 'Comment traduire un livre EPUB',
      steps: [
        { title: 'Déposez ou choisissez votre livre', text: 'Prend en charge EPUB, FB2, FBZ, TXT et Markdown sans DRM. Le fichier reste dans votre navigateur.' },
        { title: target ? `Langue cible : ${name}` : 'Choisissez la langue cible', text: target ? `La langue d’origine est détectée automatiquement et ${to} est déjà sélectionné. Activez le mode bilingue si besoin.` : 'La langue source est détectée automatiquement ; sélectionnez l’une des 22 langues et activez le mode bilingue en option.' },
        { title: 'Traduction neuronale hors ligne', text: `Le pack Mozilla (~${mb} Mo) est téléchargé une fois dans le cache local puis la traduction tourne en arrière-plan.` },
        { title: 'Téléchargez l’EPUB ou lisez dans Readahead', text: 'Enregistrez le nouvel EPUB sur votre appareil ou ouvrez-le immédiatement dans Readahead.' },
      ],
      featuresTitle: 'Ce qui est préservé et pourquoi c’est privé',
      features: [
        { title: 'Mise en page et images intactes', text: 'Les EPUB sont traduits sur place : feuilles de style CSS, couverture, images, notes et table des matières sont conservées.' },
        { title: 'Édition bilingue intégrée', text: 'Gardez chaque paragraphe original au-dessus de sa traduction pour apprendre une langue en lisant.' },
        { title: '100 % local et sans limite', text: 'Aucun texte n’est envoyé à un service cloud. Une fois le modèle en cache, la traduction fonctionne même hors ligne.' },
        { title: '22 langues combinables librement', text: 'Les paires sans anglais passent automatiquement en local par l’anglais grâce à deux modèles en cache.' },
      ],
      languagesTitle: 'Traduire un EPUB dans une autre langue',
      languagesSub: 'Choisissez une langue cible pour ouvrir le traducteur déjà configuré.',
      allLanguagesLabel: 'Toutes les 22 langues',
      faqTitle: 'Questions fréquentes',
      faqs: [
        { q: target ? `Le traducteur d’EPUB en ${to} est-il open source ?` : 'Ce traducteur EPUB est-il open source ?', a: 'Oui, entièrement open source, sans compte ni limite de caractères. Il utilise les modèles Mozilla Firefox Translations (MPL-2.0).' },
        { q: 'Mon livre est-il envoyé sur un serveur ?', a: 'Non. Seul le modèle linguistique Mozilla est téléchargé (vérifié par SHA-256) dans votre navigateur ; votre livre reste sur votre appareil.' },
        { q: 'Quels formats de livres fonctionnent ?', a: 'EPUB, FB2, FBZ, TXT et Markdown — tous exportés en EPUB 3 propre. Pour un PDF, convertissez-le d’abord en EPUB.' },
        { q: 'Puis-je créer une édition bilingue ?', a: 'Oui. Activez l’option « Édition bilingue » avant de lancer la traduction pour garder l’original au-dessus de chaque paragraphe traduit.' },
      ],
      crossToolLabel: 'Vous avez un PDF à traduire ?',
      crossToolTitle: 'Convertissez d’abord votre PDF en EPUB',
      crossToolText: 'Transformez vos PDF et livres scannés en EPUB avec OCR en 11 langues, puis envoyez l’EPUB au traducteur en un clic.',
      crossToolCta: 'Ouvrir PDF → EPUB',
      ctaTitle: 'Lisez et traduisez vos livres directement dans Readahead',
      ctaBody: 'Readahead est une liseuse open source pour Windows, Mac, Linux, Android, iOS et Web avec extensions installables en un clic.',
      ctaWeb: 'Ouvrir Readahead Web',
      ctaDownload: 'Télécharger Readahead',
      breadcrumbHome: 'Accueil',
      breadcrumbTools: 'Outils',
      breadcrumbParent: target ? 'Traducteur EPUB' : undefined,
      breadcrumbCurrent: target ? `En ${to}` : 'Traducteur EPUB',
    }
  }

  // English (default)
  return {
    title: target
      ? `Translate EPUB to ${to}: Open Source & Offline (Browser Tool) · Readahead`
      : 'Open Source Offline EPUB & Book Translator (22 Languages, Bilingual Mode) · Readahead',
    description: target
      ? `Translate EPUB, FB2, TXT, and Markdown ebooks to ${to} (${native}) right in your browser—100% locally with Mozilla Firefox Translations neural models, preserved layout, and optional bilingual mode.`
      : 'Translate EPUB, FB2, TXT, and Markdown ebooks offline in your browser across 22 languages using Mozilla Firefox Translations neural models, with bilingual mode and instant reading in Readahead.',
    h1: target ? `Translate EPUB books to ${to} right in your browser` : 'Open source offline EPUB & ebook translator',
    lead: target
      ? `Translate full EPUB, FB2, TXT, or Markdown books into ${to} (${native}) locally on your device. Mozilla’s compact neural model (~${mb} MB) downloads once into your browser cache and translates completely offline—your book is never uploaded.`
      : 'Translate full EPUB, FB2, TXT, and Markdown books across 22 languages directly in your browser using Mozilla Firefox Translations offline neural models. Original styles, cover, images, footnotes, and table of contents stay intact.',
    eyebrow: target ? `Offline EPUB translator · ${name} (${native})` : 'Offline ebook translator · 22 languages',
    howToTitle: target ? `How to translate an EPUB to ${to}` : 'How to translate an EPUB book offline',
    steps: [
      { title: 'Drop or pick your book', text: 'Upload any DRM-free EPUB, FB2, FBZ, TXT, or Markdown file—or try the sample chapter. Everything stays in your browser.' },
      { title: target ? `Target language set to ${name}` : 'Pick source and target languages', text: target ? `The book’s source language is auto-detected and ${to} is pre-selected. Optionally turn on Bilingual edition.` : 'Source language is detected automatically; choose any of 22 target languages and optionally turn on Bilingual edition.' },
      { title: 'Translate offline in background threads', text: `Mozilla’s neural language pack (~${mb} MB) caches locally once, then paragraphs translate privately with live side-by-side preview.` },
      { title: 'Download EPUB or read in Readahead', text: 'Save the finished EPUB 3 file to your device, or open it straight inside Readahead with one click.' },
    ],
    featuresTitle: 'What stays intact & why it is private',
    features: [
      { title: 'Preserves layout, images & TOC', text: 'EPUB books are translated in place so original CSS stylesheets, cover art, illustrations, footnotes, links, and chapters stay intact.' },
      { title: 'Optional bilingual editions', text: 'Keep every original paragraph right above its translation—ideal for language learners reading side-by-side.' },
      { title: 'Zero uploads, zero word limits', text: 'Powered by Mozilla Firefox Translations (Bergamot/Marian) models under MPL-2.0. No cloud translation API and no page or character caps.' },
      { title: 'Any pair across 22 languages', text: 'Direct models run for English pairs, and non-English pairs automatically pivot locally through English using two cached models.' },
    ],
    languagesTitle: 'Translate EPUB into any of 22 languages',
    languagesSub: 'Pick a target language below to open the translator pre-configured for that language.',
    allLanguagesLabel: 'All 22 languages',
    faqTitle: 'Frequently asked questions',
    faqs: [
      { q: target ? `Is translating an EPUB to ${to} open source?` : 'Is this EPUB translator open source and unlimited?', a: 'Yes. Both Readahead and the BookTranslator plugin are open source, with no account, subscription, or word limit. Models come from Mozilla Firefox Translations (MPL-2.0).' },
      { q: 'Does my book get uploaded to a server?', a: 'No. Only the official Mozilla translation model is downloaded once (verified with SHA-256) into your browser’s IndexedDB cache. Your book text never leaves your device.' },
      { q: 'Which ebook formats can I translate?', a: 'EPUB, FB2, FBZ, TXT, and Markdown books—always exported as a clean EPUB 3 file. If you have a PDF, convert it to EPUB first with our PDF to EPUB tool.' },
      { q: 'Can I make a bilingual parallel-text EPUB?', a: 'Yes. Toggle “Bilingual edition” before translating to keep each original paragraph directly above its translation.' },
    ],
    crossToolLabel: 'Have a PDF instead of an EPUB?',
    crossToolTitle: 'Convert PDF to EPUB first',
    crossToolText: 'Turn digital or scanned PDFs into clean flowing EPUBs with 11-language OCR, then send the finished EPUB straight to the translator in one click.',
    crossToolCta: 'Open PDF → EPUB',
    ctaTitle: 'Read and translate books right inside Readahead',
    ctaBody: 'Readahead is an open-source ebook reader for Windows, Mac, Linux, Android, iOS, and Web—with BookTranslator and PdfToEpub installable in one click.',
    ctaWeb: 'Open Readahead Web',
    ctaDownload: 'Download Readahead',
    breadcrumbHome: 'Home',
    breadcrumbTools: 'Tools',
    breadcrumbParent: target ? 'EPUB Translator' : undefined,
    breadcrumbCurrent: target ? `To ${to}` : 'EPUB Translator',
  }
}

export function buildPdfSeo(lang: Lang, ocr?: OcrLanguage): ToolSeoContent {
  const phrase = ocr?.inPhrase[lang]
  const name = ocr?.name[lang]
  const native = ocr?.native

  if (lang === 'ru') {
    return {
      title: ocr
        ? `Конвертер PDF ${phrase} в EPUB с OCR (офлайн, открытый код) · Readahead`
        : 'Конвертер PDF в EPUB с OCR с открытым кодом (локально в браузере) · Readahead',
      description: ocr
        ? `Превратите обычный или отсканированный PDF ${phrase} (${native}) в EPUB с перетекающим текстом или PDF с текстовым слоем прямо в браузере. Офлайн-OCR без загрузки на сервер.`
        : 'Превратите PDF и отсканированные книги в EPUB с перетекающим текстом или PDF с текстовым слоем прямо в браузере — без загрузки, без лимита страниц, OCR на 11 языках.',
      h1: ocr ? `Конвертер PDF ${phrase} в EPUB с офлайн-OCR` : 'Конвертер PDF в EPUB с OCR с открытым кодом',
      lead: ocr
        ? `Конвертируйте текстовые и отсканированные PDF ${phrase} (${native}) в удобный EPUB или PDF с текстовым слоем прямо в браузере. Язык OCR уже настроен на ${name}, а файл никогда не покидает ваше устройство.`
        : 'Превратите любой PDF или скан в EPUB с перетекающим текстом или в PDF с текстовым слоем прямо в браузере. Редактируйте абзацы, вырезайте иллюстрации и запускайте OCR на 11 языках полностью локально.',
      eyebrow: ocr ? `PDF в EPUB · OCR ${name} (${native})` : 'Конвертер PDF в EPUB · 11 языков OCR',
      howToTitle: 'Как конвертировать PDF в EPUB',
      steps: [
        { title: 'Загрузите или перетащите PDF', text: 'Добавьте любой PDF без DRM (или откройте пример). Файл обрабатывается локально в вашем браузере.' },
        { title: 'Проверьте страницы и распознавание', text: ocr ? `Текстовые страницы извлекаются точно, а сканы автоматически распознаются с языком OCR «${name}».` : 'Текстовые страницы берутся напрямую, а сканы автоматически распознаются с помощью встроенного офлайн-OCR.' },
        { title: 'Поправьте абзацы или вырежьте картинки', text: 'При желании объедините или разделите блоки, поверните страницу, выберите обложку или вырежьте любую иллюстрацию.' },
        { title: 'Сохраните EPUB или PDF с текстом', text: 'Нажмите «Сделать EPUB» (или «Сохранить как PDF»), скачайте файл, откройте в Readahead или переведите в один клик.' },
      ],
      featuresTitle: 'Возможности конвертера',
      features: [
        { title: 'Умная сборка текста и колонок', text: 'Склеивает переносы слов, разбирает многоколоночные страницы, заголовки, списки, таблицы, сноски и убирает колонтитулы.' },
        { title: 'Встроенный офлайн-OCR на 11 языках', text: 'Выравнивает перекошенные сканы, распознаёт текст без отправки картинок в облако и сохраняет иллюстрации.' },
        { title: 'Поиск по сканам (Searchable PDF)', text: 'Хотите оставить исходный вид страниц? Сохраните скан как PDF с невидимым текстовым слоем для поиска и выделения.' },
        { title: 'Без ограничений и загрузки', text: 'Всё работает на базе pdf.js и Tesseract прямо в вашем браузере — без лимита страниц и водяных знаков.' },
      ],
      languagesTitle: 'Языки распознавания сканов (OCR)',
      languagesSub: 'Выберите язык книги для преднастроенного офлайн-распознавания сканов.',
      allLanguagesLabel: 'Автоопределение (все 11 языков)',
      faqTitle: 'Частые вопросы',
      faqs: [
        { q: 'Нужно ли загружать PDF на сервер?', a: 'Нет. Вся обработка PDF и распознавание сканов выполняются на 100% локально в вашем браузере.' },
        { q: 'Есть ли ограничение на размер или число страниц?', a: 'Нет искусственных лимитов и платных подписок — можно конвертировать целые книги.' },
        { q: 'Что делать со сканированным PDF?', a: 'Конвертер сам определяет страницы-картинки, выравнивает их и распознаёт текст на 11 языках, либо делает Searchable PDF.' },
        { q: 'Можно ли сразу перевести полученный EPUB?', a: 'Да. Как только EPUB готов, нажмите «Перевести EPUB» в верхней панели — книга откроется прямо в офлайн-переводчике.' },
      ],
      crossToolLabel: 'Хотите перевести получившийся EPUB?',
      crossToolTitle: 'Переводчик EPUB на 22 языка',
      crossToolText: 'Переведите только что сконвертированный EPUB офлайн с сохранением вёрстки и возможностью сделать двуязычную книгу.',
      crossToolCta: 'Открыть переводчик EPUB',
      ctaTitle: 'Конвертируйте и читайте книги прямо в Readahead',
      ctaBody: 'Readahead — читалка с открытым кодом для Windows, Mac, Linux, Android, iOS и веба со встроенным плагином PDF to EPUB.',
      ctaWeb: 'Открыть Readahead Web',
      ctaDownload: 'Скачать Readahead',
      breadcrumbHome: 'Главная',
      breadcrumbTools: 'Инструменты',
      breadcrumbParent: ocr ? 'PDF в EPUB' : undefined,
      breadcrumbCurrent: ocr ? `OCR: ${name}` : 'PDF в EPUB',
    }
  }

  if (lang === 'ro') {
    return {
      title: ocr
        ? `Convertor PDF ${phrase} în EPUB cu OCR (offline, open source) · Readahead`
        : 'Convertor PDF în EPUB open source cu OCR (100% local în browser) · Readahead',
      description: ocr
        ? `Convertește PDF-uri și cărți scanate ${phrase} (${native}) în EPUB cu text adaptabil sau PDF căutabil direct în browser. OCR offline fără încărcare pe server.`
        : 'Convertește PDF-uri și cărți scanate în EPUB cu text adaptabil sau PDF căutabil direct în browser — fără upload, fără limită de pagini, OCR în 11 limbi.',
      h1: ocr ? `Convertor PDF ${phrase} în EPUB cu OCR offline` : 'Convertor PDF în EPUB open source cu OCR',
      lead: ocr
        ? `Transformă PDF-uri digitale sau scanate ${phrase} (${native}) într-un EPUB curat sau PDF cu text selectabil direct în browser. Limba OCR este preselectată pe ${name}, iar fișierul nu părăsește dispozitivul.`
        : 'Transformă orice PDF sau carte scanată în EPUB cu text adaptabil sau PDF căutabil direct în browser. Verifică paginile, decupează imagini și rulează OCR în 11 limbi 100% local.',
      eyebrow: ocr ? `PDF în EPUB · OCR ${name} (${native})` : 'Convertor PDF în EPUB · 11 limbi OCR',
      howToTitle: 'Cum convertești un PDF în EPUB',
      steps: [
        { title: 'Încarcă sau trage un PDF', text: 'Alege orice PDF fără DRM (sau încearcă exemplul). Totul rulează local în browser.' },
        { title: 'Verifică paginile și OCR-ul', text: ocr ? `Paginile cu text sunt preluate exact, iar scanările folosesc automat OCR pentru ${name}.` : 'Paginile cu text sunt preluate direct, iar scanările sunt recunoscute automat cu OCR offline.' },
        { title: 'Corectează textul sau decupează imagini', text: 'Poți edita paragrafe, roti pagini, alege coperta sau decupa orice figură.' },
        { title: 'Salvează EPUB sau PDF căutabil', text: 'Descarcă fișierul, deschide-l în Readahead sau trimite EPUB-ul direct la traducător.' },
      ],
      featuresTitle: 'Ce face convertorul',
      features: [
        { title: 'Text curat și coloane ordonate', text: 'Unește cuvintele despărțite la capăt de rând, citește coloanele în ordine și elimină anteturile și numerele de pagină.' },
        { title: 'OCR offline în 11 limbi', text: 'Îndreaptă paginile scanate, recunoaște textul fără cloud și păstrează ilustrațiile.' },
        { title: 'Export ca PDF căutabil', text: 'Păstrează aspectul original al scanării cu un strat invizibil de text pe care îl poți căuta și evidenția.' },
        { title: 'Fără limite și fără upload', text: 'Construit pe pdf.js și Tesseract în browser — open source, fără cont și fără limită de pagini.' },
      ],
      languagesTitle: 'Limbi suportate pentru OCR',
      languagesSub: 'Alege limba cărții scanate pentru a deschide convertorul preconfigurat.',
      allLanguagesLabel: 'Detectare automată (toate 11 limbile)',
      faqTitle: 'Întrebări frecvente',
      faqs: [
        { q: 'Este încărcat PDF-ul meu pe un server?', a: 'Nu. Atât analiza PDF-ului, cât și OCR-ul rulează 100% local în browser.' },
        { q: 'Există o limită de pagini?', a: 'Nu există limite artificiale sau abonamente; poți converti cărți întregi.' },
        { q: 'Funcționează și pentru PDF-uri scanate?', a: 'Da. Detectează paginile scanate, le îndreaptă și aplică OCR în 11 limbi pentru EPUB sau PDF căutabil.' },
        { q: 'Pot traduce EPUB-ul rezultat?', a: 'Da. După conversie, apasă „Traduce EPUB” pentru a-l deschide direct în traducătorul offline.' },
      ],
      crossToolLabel: 'Vrei să traduci EPUB-ul rezultat?',
      crossToolTitle: 'Traducător EPUB în 22 de limbi',
      crossToolText: 'Traduce EPUB-ul proaspăt convertit offline în browser, inclusiv cu opțiune de ediție bilingvă.',
      crossToolCta: 'Deschide traducătorul EPUB',
      ctaTitle: 'Convertește și citește cărți direct în Readahead',
      ctaBody: 'Readahead este un cititor open source pentru Windows, Mac, Linux, Android, iOS și Web cu pluginul PDF to EPUB inclus.',
      ctaWeb: 'Deschide Readahead Web',
      ctaDownload: 'Descarcă Readahead',
      breadcrumbHome: 'Acasă',
      breadcrumbTools: 'Unelte',
      breadcrumbParent: ocr ? 'PDF în EPUB' : undefined,
      breadcrumbCurrent: ocr ? `OCR: ${name}` : 'PDF în EPUB',
    }
  }

  if (lang === 'fr') {
    return {
      title: ocr
        ? `Convertir un PDF ${phrase} en EPUB avec OCR (hors ligne, open source) · Readahead`
        : 'Convertisseur PDF vers EPUB open source avec OCR (100 % local) · Readahead',
      description: ocr
        ? `Convertissez des PDF et livres scannés ${phrase} (${native}) en EPUB fluide ou PDF consultable dans votre navigateur. OCR hors ligne sans envoi sur serveur.`
        : 'Convertissez vos PDF et livres scannés en EPUB fluide ou PDF consultable directement dans le navigateur — sans envoi, sans limite de pages, OCR en 11 langues.',
      h1: ocr ? `Convertir un PDF ${phrase} en EPUB avec OCR hors ligne` : 'Convertisseur PDF vers EPUB open source avec OCR',
      lead: ocr
        ? `Transformez vos PDF texte ou scannés ${phrase} (${native}) en EPUB fluide ou en PDF consultable dans votre navigateur. L’OCR est déjà réglé sur « ${name} » et votre fichier ne quitte jamais votre appareil.`
        : 'Transformez n’importe quel PDF ou livre scanné en EPUB au texte fluide ou en PDF consultable dans votre navigateur. Inspectez les pages, recadrez les images et lancez l’OCR en 11 langues en local.',
      eyebrow: ocr ? `PDF vers EPUB · OCR ${name} (${native})` : 'Convertisseur PDF vers EPUB · 11 langues OCR',
      howToTitle: 'Comment convertir un PDF en EPUB',
      steps: [
        { title: 'Déposez ou choisissez un PDF', text: 'Importez n’importe quel PDF sans DRM (ou essayez l’exemple). Tout tourne localement dans votre navigateur.' },
        { title: 'Vérifiez les pages et l’OCR', text: ocr ? `Le texte natif est extrait tel quel et les scans utilisent automatiquement l’OCR ${name}.` : 'Le texte natif est conservé tel quel et les pages scannées sont reconnues automatiquement hors ligne.' },
        { title: 'Ajustez le texte ou recadrez des images', text: 'Modifiez des paragraphes, tournez une page, choisissez la couverture ou découpez une illustration.' },
        { title: 'Exportez en EPUB ou PDF consultable', text: 'Téléchargez le fichier, ouvrez-le dans Readahead ou envoyez l’EPUB au traducteur en un clic.' },
      ],
      featuresTitle: 'Ce que fait le convertisseur',
      features: [
        { title: 'Mise en page intelligente', text: 'Recolle les mots coupés en fin de ligne, suit les colonnes, détecte titres, listes, tableaux et supprime les en-têtes.' },
        { title: 'OCR hors ligne en 11 langues', text: 'Redresse les pages scannées, reconnaît le texte sans cloud et conserve les illustrations.' },
        { title: 'Mode PDF consultable', text: 'Gardez l’apparence exacte de vos scans tout en ajoutant une couche de texte sélectionnable et recherchable.' },
        { title: 'Sans envoi ni limite de pages', text: 'Propulsé par pdf.js et Tesseract dans votre navigateur — open source, sans compte et sans filigrane.' },
      ],
      languagesTitle: 'Langues d’OCR prises en charge',
      languagesSub: 'Choisissez la langue de votre livre scanné pour préconfigurer la reconnaissance.',
      allLanguagesLabel: 'Détection automatique (11 langues)',
      faqTitle: 'Questions fréquentes',
      faqs: [
        { q: 'Mon PDF est-il envoyé sur un serveur ?', a: 'Non. La lecture du PDF, l’OCR et la création de l’EPUB se font à 100 % dans votre navigateur.' },
        { q: 'Y a-t-il une limite de pages ?', a: 'Aucune limite artificielle ni abonnement : vous pouvez convertir des livres entiers.' },
        { q: 'Cela fonctionne-t-il sur des PDF scannés ?', a: 'Oui. Les pages images sont redressées et reconnues hors ligne dans 11 langues, en EPUB ou en PDF consultable.' },
        { q: 'Puis-je traduire l’EPUB obtenu ?', a: 'Oui. Une fois l’EPUB prêt, cliquez sur « Traduire l’EPUB » pour l’ouvrir directement dans le traducteur hors ligne.' },
      ],
      crossToolLabel: 'Envie de traduire cet EPUB ?',
      crossToolTitle: 'Traducteur EPUB en 22 langues',
      crossToolText: 'Traduisez l’EPUB tout juste converti hors ligne dans votre navigateur, avec mode bilingue en option.',
      crossToolCta: 'Ouvrir le traducteur EPUB',
      ctaTitle: 'Convertissez et lisez vos livres directement dans Readahead',
      ctaBody: 'Readahead est une liseuse open source pour Windows, Mac, Linux, Android, iOS et Web avec l’extension PDF to EPUB intégrée.',
      ctaWeb: 'Ouvrir Readahead Web',
      ctaDownload: 'Télécharger Readahead',
      breadcrumbHome: 'Accueil',
      breadcrumbTools: 'Outils',
      breadcrumbParent: ocr ? 'PDF vers EPUB' : undefined,
      breadcrumbCurrent: ocr ? `OCR : ${name}` : 'PDF vers EPUB',
    }
  }

  // English (default)
  return {
    title: ocr
      ? `Convert ${phrase} PDF to EPUB with Offline OCR (Open Source Browser Tool) · Readahead`
      : 'Open Source Online PDF to EPUB Converter with Offline OCR (No Upload) · Readahead',
    description: ocr
      ? `Convert digital or scanned ${phrase} (${native}) PDFs into flowing EPUB or searchable PDF right in your browser—100% locally with built-in ${name} OCR, layout editor, and no page limits.`
      : 'Convert PDF and scanned books to flowing EPUB or searchable PDF right in your browser—100% locally with 11-language offline OCR, paragraph editor, image cropper, and no upload.',
    h1: ocr ? `Convert ${phrase} PDFs to EPUB with offline OCR` : 'Open source PDF to EPUB converter with offline OCR',
    lead: ocr
      ? `Turn digital or scanned ${phrase} (${native}) PDFs into clean reflowable EPUBs or searchable PDFs right inside your browser. ${name} OCR is pre-selected and your file never leaves your device.`
      : 'Turn any digital or scanned PDF into a clean flowing EPUB or searchable PDF directly in your browser. Inspect every page, fix paragraphs, crop pictures, and run 11-language OCR with zero uploads.',
    eyebrow: ocr ? `PDF to EPUB · ${name} OCR (${native})` : 'PDF to EPUB converter · 11 OCR languages',
    howToTitle: 'How to convert a PDF to EPUB',
    steps: [
      { title: 'Drop or pick a PDF', text: 'Upload any DRM-free PDF (or try the built-in sample). Your file stays 100% locally inside your browser.' },
      { title: 'Review text extraction & OCR', text: ocr ? `Digital text is extracted directly, while scanned pages automatically use ${name} offline OCR.` : 'Digital text is extracted directly, and scanned pages are automatically recognized offline in 11 languages.' },
      { title: 'Edit layout or crop figures', text: 'Optionally join or split paragraphs, fix headings, rotate pages, set a custom cover, or crop illustrations.' },
      { title: 'Export EPUB or searchable PDF', text: 'Click Make the EPUB (or Save as PDF), then download it, read it in Readahead, or translate it in one click.' },
    ],
    featuresTitle: 'Built for real books, papers & scans',
    features: [
      { title: 'Clean reflowable typography', text: 'Rejoins hyphenated line breaks, orders multi-column layouts, detects headings, lists, footnotes, tables, and strips running headers.' },
      { title: '11-language offline OCR', text: 'Deskews scanned pages, recognizes text locally with embedded Tesseract models, and preserves illustrations.' },
      { title: 'Searchable PDF export', text: 'Prefer the original page layout? Export a separate searchable PDF with an invisible selectable text layer.' },
      { title: 'Private, open source & unlimited', text: 'Runs entirely on your device using pdf.js and Tesseract—no file upload, no page limits, and no watermarks.' },
    ],
    languagesTitle: 'Supported OCR languages for scanned PDFs',
    languagesSub: 'Choose a scan language below to open the converter pre-configured for that language.',
    allLanguagesLabel: 'Auto-detect (all 11 languages)',
    faqTitle: 'Frequently asked questions',
    faqs: [
      { q: 'Is my PDF uploaded to a server?', a: 'No. PDF parsing, OCR text recognition, and EPUB creation all run 100% locally inside your browser.' },
      { q: 'Is there a page limit or file-size paywall?', a: 'No. Both Readahead and the PdfToEpub plugin are open source, with no page limits or accounts.' },
      { q: 'Does it work on scanned PDF books?', a: 'Yes. Scanned pages are automatically detected, deskewed, and read with built-in offline OCR across 11 languages.' },
      { q: 'Can I translate the EPUB after converting?', a: 'Yes. Once your EPUB is ready, click “Translate EPUB” in the ready bar to open it straight inside our offline Book Translator.' },
    ],
    crossToolLabel: 'Want to translate your converted EPUB?',
    crossToolTitle: 'Offline EPUB Translator (22 languages)',
    crossToolText: 'Translate the EPUB you just created directly in your browser using Mozilla offline neural models, with optional bilingual mode.',
    crossToolCta: 'Open EPUB Translator',
    ctaTitle: 'Convert and read books right inside Readahead',
    ctaBody: 'Readahead is an open-source ebook reader for Windows, Mac, Linux, Android, iOS, and Web—with PdfToEpub and BookTranslator installable in one click.',
    ctaWeb: 'Open Readahead Web',
    ctaDownload: 'Download Readahead',
    breadcrumbHome: 'Home',
    breadcrumbTools: 'Tools',
    breadcrumbParent: ocr ? 'PDF to EPUB' : undefined,
    breadcrumbCurrent: ocr ? `${name} OCR` : 'PDF to EPUB',
  }
}

/** The words of /tools/edit-epub/. It has no languages of its own to list. */
type EditSeoWords = Omit<
  ToolSeoContent,
  'languagesTitle' | 'languagesSub' | 'allLanguagesLabel' | 'crossToolLabel' | 'ctaWeb' | 'ctaDownload' | 'breadcrumbHome' | 'breadcrumbTools' | 'breadcrumbParent'
>

const EDIT_SEO: Record<Lang, EditSeoWords> = {
  en: {
    title: 'Open Source Online EPUB Editor: Edit EPUB Files in Your Browser · Readahead',
    description: 'Edit EPUB files online with an open source editor: fix typos, change chapters, add pictures and footnotes, find and replace, then download the EPUB. No sign-up, no upload.',
    h1: 'Online EPUB Editor',
    lead: 'Open an EPUB, change its text the way you would in a word processor or in its code, and save it back to your device. The book stays in your browser.',
    eyebrow: 'Open source EPUB editor · no sign-up',
    howToTitle: 'How to edit an EPUB file',
    steps: [
      { title: 'Open your EPUB', text: 'Drop the file on this page or pick it with Upload EPUB.' },
      { title: 'Make your changes', text: 'Edit a chapter in page view or code view, and add, split, merge or delete chapters.' },
      { title: 'Save the book', text: 'In Save options, choose “Save book to file” to download the edited EPUB.' },
    ],
    featuresTitle: 'What you can do in the editor',
    features: [
      { title: 'Page view and code view', text: 'Type straight into the page, or edit the XHTML with a live preview beside it.' },
      { title: 'Chapters', text: 'Add, rename, delete, split and merge the files of the book.' },
      { title: 'Find and replace', text: 'In one chapter or across the whole book, with match case.' },
      { title: 'Pictures, footnotes and links', text: 'Insert pictures with alt text, write footnotes and link to a chapter or a web address.' },
      { title: 'Styles', text: 'Open the book’s CSS files and change how it looks.' },
      { title: 'Versions', text: 'Keep named versions, and go back to the original file whenever you like.' },
    ],
    faqTitle: 'Questions about editing EPUB files',
    faqs: [
      { q: 'Is this EPUB editor open source?', a: 'Yes. There is no account to make, and the code is public.' },
      { q: 'Is my book uploaded?', a: 'No. It is opened and edited in your browser and is not sent to our servers. If you have connected Google Drive sync in Readahead Web, books in that library are synced to your own Drive.' },
      { q: 'Can I change the title, author or cover?', a: 'This editor works on the book’s text and files. To change its details or cover, open the book in Readahead and edit its details.' },
      { q: 'Can it edit a book with DRM?', a: 'No. A protected book can’t be edited, and this tool does not remove protection.' },
      { q: 'How large can the file be?', a: 'Up to 150 MB.' },
      { q: 'Does it work on a phone?', a: 'Yes. On a small screen the editor shows the files, the code and the page as tabs.' },
    ],
    crossToolTitle: 'Translate an EPUB',
    crossToolText: 'Turn a whole book into another language, offline in your browser.',
    crossToolCta: 'Open the translator',
    ctaTitle: 'Edit books in your own library',
    ctaBody: 'Readahead is an open-source ebook reader with this editor built in, for Windows, Mac, Linux, Android, iOS and the web.',
    breadcrumbCurrent: 'EPUB Editor',
  },
  ru: {
    title: 'Онлайн-редактор EPUB с открытым кодом: правьте книги в браузере · Readahead',
    description: 'Редактируйте EPUB онлайн редактором с открытым кодом: исправляйте опечатки, меняйте главы, добавляйте картинки и сноски, заменяйте по всей книге и скачивайте EPUB. Без регистрации.',
    h1: 'Онлайн-редактор EPUB',
    lead: 'Откройте EPUB, меняйте текст как в текстовом редакторе или прямо в коде и сохраняйте книгу обратно на устройство. Книга остаётся в вашем браузере.',
    eyebrow: 'Редактор EPUB с открытым кодом · без регистрации',
    howToTitle: 'Как отредактировать файл EPUB',
    steps: [
      { title: 'Откройте EPUB', text: 'Перетащите файл на эту страницу или выберите его кнопкой «Загрузить EPUB».' },
      { title: 'Внесите изменения', text: 'Правьте главу в режиме страницы или кода, добавляйте, разделяйте, объединяйте и удаляйте главы.' },
      { title: 'Сохраните книгу', text: 'В параметрах сохранения выберите сохранение в файл, чтобы скачать изменённый EPUB.' },
    ],
    featuresTitle: 'Что умеет редактор',
    features: [
      { title: 'Режим страницы и режим кода', text: 'Печатайте прямо на странице или правьте XHTML с предпросмотром рядом.' },
      { title: 'Главы', text: 'Добавляйте, переименовывайте, удаляйте, разделяйте и объединяйте файлы книги.' },
      { title: 'Поиск и замена', text: 'В одной главе или по всей книге, с учётом регистра.' },
      { title: 'Картинки, сноски и ссылки', text: 'Вставляйте картинки с описанием, пишите сноски и ставьте ссылки на главы и сайты.' },
      { title: 'Стили', text: 'Открывайте CSS-файлы книги и меняйте её внешний вид.' },
      { title: 'Версии', text: 'Сохраняйте именованные версии и в любой момент возвращайтесь к исходному файлу.' },
    ],
    faqTitle: 'Вопросы о редактировании EPUB',
    faqs: [
      { q: 'У редактора EPUB открытый код?', a: 'Да. Регистрироваться не нужно.' },
      { q: 'Моя книга куда-то загружается?', a: 'Нет. Она открывается и редактируется в браузере и не отправляется на наши серверы. Если в веб-версии Readahead подключена синхронизация с Google Диском, книги из этой библиотеки копируются на ваш Диск.' },
      { q: 'Можно ли изменить название, автора или обложку?', a: 'Этот редактор работает с текстом и файлами книги. Чтобы изменить сведения или обложку, откройте книгу в Readahead и отредактируйте сведения.' },
      { q: 'Можно ли редактировать книгу с DRM?', a: 'Нет. Защищённую книгу редактировать нельзя, и этот инструмент не снимает защиту.' },
      { q: 'Какого размера может быть файл?', a: 'До 150 МБ.' },
      { q: 'Работает ли на телефоне?', a: 'Да. На маленьком экране файлы, код и страница показываются вкладками.' },
    ],
    crossToolTitle: 'Перевести EPUB',
    crossToolText: 'Переведите всю книгу на другой язык прямо в браузере, без отправки на сервер.',
    crossToolCta: 'Открыть переводчик',
    ctaTitle: 'Редактируйте книги в своей библиотеке',
    ctaBody: 'Readahead — читалка с открытым кодом и этим редактором внутри, для Windows, Mac, Linux, Android, iOS и веба.',
    breadcrumbCurrent: 'Редактор EPUB',
  },
  ro: {
    title: 'Editor EPUB online open source: editează cărți în browser · Readahead',
    description: 'Editează fișiere EPUB online cu un editor open source: corectează greșeli, schimbă capitole, adaugă imagini și note, caută și înlocuiește, apoi descarcă EPUB-ul. Fără cont.',
    h1: 'Editor EPUB online',
    lead: 'Deschide un EPUB, schimbă-i textul ca într-un editor de documente sau direct în cod și salvează-l înapoi pe dispozitiv. Cartea rămâne în browserul tău.',
    eyebrow: 'Editor EPUB open source · fără cont',
    howToTitle: 'Cum editezi un fișier EPUB',
    steps: [
      { title: 'Deschide EPUB-ul', text: 'Trage fișierul pe această pagină sau alege-l cu „Încarcă EPUB”.' },
      { title: 'Fă modificările', text: 'Editează un capitol în vizualizarea pagină sau cod și adaugă, împarte, unește sau șterge capitole.' },
      { title: 'Salvează cartea', text: 'În opțiunile de salvare, alege salvarea într-un fișier pentru a descărca EPUB-ul modificat.' },
    ],
    featuresTitle: 'Ce poți face în editor',
    features: [
      { title: 'Vizualizare pagină și cod', text: 'Scrie direct în pagină sau editează XHTML-ul cu previzualizare alături.' },
      { title: 'Capitole', text: 'Adaugă, redenumește, șterge, împarte și unește fișierele cărții.' },
      { title: 'Caută și înlocuiește', text: 'Într-un capitol sau în toată cartea, ținând cont de majuscule.' },
      { title: 'Imagini, note și linkuri', text: 'Inserează imagini cu descriere, scrie note de subsol și leagă capitole sau adrese web.' },
      { title: 'Stiluri', text: 'Deschide fișierele CSS ale cărții și schimbă felul în care arată.' },
      { title: 'Versiuni', text: 'Păstrează versiuni cu nume și revino oricând la fișierul original.' },
    ],
    faqTitle: 'Întrebări despre editarea fișierelor EPUB',
    faqs: [
      { q: 'Editorul EPUB este open source?', a: 'Da. Nu trebuie cont.' },
      { q: 'Cartea mea este încărcată undeva?', a: 'Nu. Se deschide și se editează în browser și nu ajunge pe serverele noastre. Dacă ai conectat sincronizarea cu Google Drive în Readahead Web, cărțile din acea bibliotecă se sincronizează în Drive-ul tău.' },
      { q: 'Pot schimba titlul, autorul sau coperta?', a: 'Editorul lucrează cu textul și fișierele cărții. Pentru detalii sau copertă, deschide cartea în Readahead și editează-i detaliile.' },
      { q: 'Poate edita o carte cu DRM?', a: 'Nu. O carte protejată nu poate fi editată, iar acest instrument nu elimină protecția.' },
      { q: 'Cât de mare poate fi fișierul?', a: 'Până la 150 MB.' },
      { q: 'Funcționează pe telefon?', a: 'Da. Pe un ecran mic, fișierele, codul și pagina apar ca file.' },
    ],
    crossToolTitle: 'Traduce un EPUB',
    crossToolText: 'Tradu o carte întreagă în altă limbă, direct în browser.',
    crossToolCta: 'Deschide traducătorul',
    ctaTitle: 'Editează cărțile din biblioteca ta',
    ctaBody: 'Readahead este un cititor de cărți gratuit, cu sursă deschisă, care are acest editor inclus, pentru Windows, Mac, Linux, Android, iOS și web.',
    breadcrumbCurrent: 'Editor EPUB',
  },
  fr: {
    title: 'Éditeur EPUB en ligne open source : modifiez vos livres · Readahead',
    description: 'Modifiez des fichiers EPUB en ligne avec un éditeur open source : coquilles, chapitres, images, notes, rechercher-remplacer, puis téléchargez l’EPUB. Sans compte ni envoi.',
    h1: 'Éditeur EPUB en ligne',
    lead: 'Ouvrez un EPUB, modifiez son texte comme dans un traitement de texte ou directement dans son code, puis enregistrez-le sur votre appareil. Le livre reste dans votre navigateur.',
    eyebrow: 'Éditeur EPUB open source · sans compte',
    howToTitle: 'Comment modifier un fichier EPUB',
    steps: [
      { title: 'Ouvrez votre EPUB', text: 'Déposez le fichier sur cette page ou choisissez-le avec « Importer un EPUB ».' },
      { title: 'Faites vos changements', text: 'Modifiez un chapitre en vue page ou en vue code, et ajoutez, divisez, fusionnez ou supprimez des chapitres.' },
      { title: 'Enregistrez le livre', text: 'Dans les options d’enregistrement, choisissez l’enregistrement dans un fichier pour télécharger l’EPUB modifié.' },
    ],
    featuresTitle: 'Ce que permet l’éditeur',
    features: [
      { title: 'Vue page et vue code', text: 'Écrivez directement dans la page, ou modifiez le XHTML avec un aperçu à côté.' },
      { title: 'Chapitres', text: 'Ajoutez, renommez, supprimez, divisez et fusionnez les fichiers du livre.' },
      { title: 'Rechercher et remplacer', text: 'Dans un chapitre ou dans tout le livre, en respectant la casse.' },
      { title: 'Images, notes et liens', text: 'Insérez des images avec texte alternatif, rédigez des notes et liez un chapitre ou une adresse web.' },
      { title: 'Styles', text: 'Ouvrez les fichiers CSS du livre et changez son apparence.' },
      { title: 'Versions', text: 'Gardez des versions nommées et revenez au fichier d’origine quand vous voulez.' },
    ],
    faqTitle: 'Questions sur la modification des EPUB',
    faqs: [
      { q: 'Cet éditeur EPUB est-il open source ?', a: 'Oui. Aucun compte à créer.' },
      { q: 'Mon livre est-il envoyé quelque part ?', a: 'Non. Il est ouvert et modifié dans votre navigateur et n’est pas envoyé à nos serveurs. Si vous avez connecté la synchronisation Google Drive dans Readahead Web, les livres de cette bibliothèque sont synchronisés sur votre Drive.' },
      { q: 'Puis-je changer le titre, l’auteur ou la couverture ?', a: 'Cet éditeur travaille sur le texte et les fichiers du livre. Pour ses informations ou sa couverture, ouvrez le livre dans Readahead et modifiez ses détails.' },
      { q: 'Peut-on modifier un livre avec DRM ?', a: 'Non. Un livre protégé ne peut pas être modifié, et cet outil ne retire pas la protection.' },
      { q: 'Quelle taille maximale pour le fichier ?', a: 'Jusqu’à 150 Mo.' },
      { q: 'Fonctionne-t-il sur téléphone ?', a: 'Oui. Sur un petit écran, les fichiers, le code et la page s’affichent en onglets.' },
    ],
    crossToolTitle: 'Traduire un EPUB',
    crossToolText: 'Traduisez un livre entier dans une autre langue, dans votre navigateur.',
    crossToolCta: 'Ouvrir le traducteur',
    ctaTitle: 'Modifiez les livres de votre bibliothèque',
    ctaBody: 'Readahead est un lecteur d’ebooks open source avec cet éditeur intégré, pour Windows, Mac, Linux, Android, iOS et le web.',
    breadcrumbCurrent: 'Éditeur EPUB',
  },
}

export function buildEditSeo(lang: Lang): ToolSeoContent {
  const { crossToolLabel, ctaWeb, ctaDownload, breadcrumbHome, breadcrumbTools } = buildPdfSeo(lang)
  return {
    ...EDIT_SEO[lang],
    languagesTitle: '', languagesSub: '', allLanguagesLabel: '',
    crossToolLabel, ctaWeb, ctaDownload, breadcrumbHome, breadcrumbTools,
  }
}

export function buildToolJsonLd(opts: {
  pageUrl: string
  origin: string
  lang: Lang
  seo: ToolSeoContent
  breadcrumbs: { name: string; url: string }[]
  softwareName: string
}): object[] {
  const { pageUrl, origin, lang, seo, breadcrumbs, softwareName } = opts
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: softwareName,
      url: pageUrl,
      inLanguage: lang,
      description: seo.description,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any',
      browserRequirements: 'Requires JavaScript and WebAssembly/IndexedDB support',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      featureList: seo.features.map((f) => f.title),
      publisher: { '@type': 'Organization', name: 'Readahead', url: origin },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: seo.howToTitle,
      description: seo.lead,
      step: seo.steps.map((s, idx) => ({
        '@type': 'HowToStep',
        position: idx + 1,
        name: s.title,
        text: s.text,
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: seo.faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbs.map((b, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: b.name,
        item: b.url,
      })),
    },
  ]
}
