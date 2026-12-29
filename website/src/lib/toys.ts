// Strings and metadata for the three zero-signup interactive web toys (/cozy, /speed-test, /how-long), in all four
// languages of the website.
import type { Lang } from './site'

export const TOYS = ['cozy', 'speed-test', 'how-long'] as const
export type Toy = (typeof TOYS)[number]

export interface ToyStrings {
  sectionTitle: string
  sectionSub: string
  cozy: {
    title: string
    description: string
    heading: string
    short: string
    badge: string
    backToRoom: string
    openFullApp: string
    freeEdition: string
    loadingBook: string
    failed: string
    homeLink: string
    speedLink: string
    calcLink: string
    downloadLink: string
    controlsHint: string
  }
  speedTest: {
    title: string
    description: string
    heading: string
    lead: string
    short: string
    eyebrow: string
    introTitle: string
    introBody: string
    previewLabel: string
    previewNormal: string
    previewBionic: string
    startBtn: string
    roundLabel: string
    modeNormal: string
    modeBionic: string
    doneReadingBtn: string
    checkTitle: string
    continueBtn: string
    seeResultsBtn: string
    resultTitle: string
    verdictFaster: string
    verdictSlower: string
    verdictTie: string
    normalLabel: string
    bionicLabel: string
    wpmUnit: string
    comprehension: string
    bookInsight: string
    bookInsightBtn: string
    copyBtn: string
    copiedBtn: string
    downloadCardBtn: string
    retakeBtn: string
    ctaTitle: string
    ctaBody: string
    ctaWeb: string
    ctaDownload: string
    honestNote: string
  }
  howLong: {
    title: string
    description: string
    heading: string
    lead: string
    short: string
    eyebrow: string
    pickLabel: string
    dropTitle: string
    dropHint: string
    dropPrivacy: string
    dropReading: string
    dropError: string
    dropClear: string
    wordsLabel: string
    pagesLabel: string
    readingSpeedLabel: string
    testSpeedLink: string
    dailyHabitLabel: string
    minPerDay: string
    listenSpeedLabel: string
    readingCardTitle: string
    listeningCardTitle: string
    hoursSaved: string
    finishBy: string
    comparisonsTitle: string
    workdays: string
    movies: string
    commutes: string
    kokoroBadge: string
    kokoroHeading: string
    kokoroPlay: string
    kokoroStop: string
    kokoroSub: string
    openFreeBtn: string
    openFreeSub: string
    localCtaTitle: string
    localCtaWeb: string
    localCtaDownload: string
    copyResult: string
    copiedResult: string
    presets: { slow: string; avg: string; fast: string }
    backToCalc: string
    openFullApp: string
    freeEdition: string
  }
}

export const TOY_STRINGS: Record<Lang, ToyStrings> = {
  en: {
    sectionTitle: 'Open source browser tools & demos',
    sectionSub: 'Convert PDF to EPUB, translate books offline, walk through a 3D library, or benchmark your reading speed—100% locally in your browser.',
    cozy: {
      title: 'Cozy 3D Public-Domain Library (Fireplace, Rain & Cat) · Readahead',
      description: 'Walk through a rainy 3D library with a crackling fireplace, a cat you can pet, and 12 free public-domain classics. Pull Frankenstein or Pride and Prejudice off the shelf and read it right in your browser.',
      heading: 'A rainy 3D room with 12 free classics',
      short: 'Walk around a cozy fireplace room, pet the cat, and pull 12 free classics off the shelf to read.',
      badge: '12 free classics · click any book to read',
      backToRoom: 'Back to 3D room',
      openFullApp: 'Open in full Readahead',
      freeEdition: 'Free public-domain edition · Project Gutenberg',
      loadingBook: 'Loading public-domain book…',
      failed: 'Could not start the 3D library on this device.',
      homeLink: 'Readahead',
      speedLink: 'Speed test',
      calcLink: 'How long?',
      downloadLink: 'Get app',
      controlsHint: 'WASD / click floor to walk · C pets the cat · X sits by the fire',
    },
    speedTest: {
      title: 'Does Bionic Reading Actually Make You Faster? 60-Second Test · Readahead',
      description: 'Test whether bolding the start of every word actually boosts your reading speed. Read two classic passages in randomized order, answer 2 quick checks, and get a shareable WPM score card.',
      heading: 'Does Bionic Reading actually make you faster?',
      lead: 'Take a fair, blind-order 60-second test on two public-domain classics—one plain, one with Readahead’s FixationReader bolding—and see your real words per minute.',
      short: 'Take a 60-second A/B test to see if bolding word starts actually increases your WPM.',
      eyebrow: '60-second reading benchmark',
      introTitle: 'Two short passages. Randomized order. Honest math.',
      introBody: 'You’ll read two matched excerpts (~135 words each) from public-domain novels—one in normal serif type, one with FixationReader bolding—plus one quick comprehension question after each.',
      previewLabel: 'Live FixationReader preview',
      previewNormal: 'Normal type',
      previewBionic: 'FixationReader (40% bold)',
      startBtn: 'Start 60-second test',
      roundLabel: 'Passage {n} of 2',
      modeNormal: 'Normal text',
      modeBionic: 'FixationReader bolding',
      doneReadingBtn: 'I finished reading',
      checkTitle: 'Quick comprehension check',
      continueBtn: 'Next passage',
      seeResultsBtn: 'See my results',
      resultTitle: 'Your reading speed results',
      verdictFaster: '+{pct}% faster with FixationReader',
      verdictSlower: '{pct}% faster with plain text',
      verdictTie: 'Virtually identical speed ({pct}%)',
      normalLabel: 'Plain text',
      bionicLabel: 'FixationReader',
      wpmUnit: 'WPM',
      comprehension: 'Comprehension: {score}/2 correct',
      bookInsight: 'At {wpm} WPM, you could read Pride and Prejudice in {time}.',
      bookInsightBtn: 'See how long War and Peace takes you →',
      copyBtn: 'Copy result',
      copiedBtn: 'Copied!',
      downloadCardBtn: 'Download score card PNG',
      retakeBtn: 'Test again',
      ctaTitle: 'Want FixationReader on your own books?',
      ctaBody: 'FixationReader is an open source, offline plugin built into Readahead (Windows, Mac, Linux, Android, iOS & Web). No subscription, no account.',
      ctaWeb: 'Try in browser',
      ctaDownload: 'Download Readahead',
      honestNote: 'Bionic / fixation bolding helps some readers (especially with ADHD or fatigue) lock onto lines faster, while others prefer plain serif text. Now you have your own data.',
    },
    howLong: {
      title: 'How Long Will War and Peace Take You? Reading & Listening Calculator · Readahead',
      description: 'Pick a famous public-domain doorstopper—or drop any EPUB locally in your browser—to compare your reading time vs. listening at 1.5×–4× with a real offline Kokoro voice sample.',
      heading: 'How long will War and Peace take you?',
      lead: 'Pick a famous public-domain classic—or drop your own EPUB locally—to compare reading time at your WPM against listening at 1.5×–4× with Kokoro, the offline neural voice inside Readahead.',
      short: 'Compare reading time vs. 1.5×–4× listening with a live Kokoro voice sample, then start reading.',
      eyebrow: 'Reading & listening time calculator',
      pickLabel: 'Pick a free public-domain classic',
      dropTitle: 'Or drop your own .epub to count its words locally',
      dropHint: 'Drop an .epub file here, or click to choose',
      dropPrivacy: 'Counted 100% inside your browser—your file is never uploaded anywhere.',
      dropReading: 'Counting words inside your EPUB…',
      dropError: 'Could not read that EPUB file. Try a standard DRM-free .epub.',
      dropClear: 'Back to classics',
      wordsLabel: 'words',
      pagesLabel: 'est. pages',
      readingSpeedLabel: 'Your reading speed',
      testSpeedLink: 'Measure yours in 60s →',
      dailyHabitLabel: 'Daily reading time',
      minPerDay: 'min / day',
      listenSpeedLabel: 'Read-aloud listening speed (Readahead supports up to 4×)',
      readingCardTitle: 'Reading silently',
      listeningCardTitle: 'Listening at {speed}×',
      hoursSaved: 'Saves {time} compared to reading',
      finishBy: 'At {min} min/day, you’ll finish by {date}',
      comparisonsTitle: 'To put that in perspective',
      workdays: '8-hour workdays',
      movies: '2-hour movies',
      commutes: '30-min commutes',
      kokoroBadge: 'Real offline voice · Kokoro neural TTS',
      kokoroHeading: 'Hear how {speed}× actually sounds',
      kokoroPlay: 'Play 5s Kokoro sample at {speed}×',
      kokoroStop: 'Stop sample',
      kokoroSub: 'Synthesized locally with the same offline Kokoro voice pack included in Readahead.',
      openFreeBtn: 'Start reading {title} now',
      openFreeSub: 'Opens the free Project Gutenberg public-domain edition right here in Readahead Web.',
      localCtaTitle: 'Your EPUB stayed private on your device. Open it in Readahead to read or listen offline with Kokoro voices.',
      localCtaWeb: 'Open Readahead Web',
      localCtaDownload: 'Download the app',
      copyResult: 'Copy shareable summary',
      copiedResult: 'Copied!',
      presets: { slow: 'Relaxed (180)', avg: 'Average (238)', fast: 'Fast (320)' },
      backToCalc: 'Back to calculator',
      openFullApp: 'Open in full Readahead',
      freeEdition: 'Free public-domain edition · Project Gutenberg',
    },
  },
  ru: {
    sectionTitle: 'Инструменты с открытым кодом и веб-демо',
    sectionSub: 'Конвертируйте PDF в EPUB, переводите книги офлайн, гуляйте по 3D-библиотеке или проверьте скорость чтения — 100% локально в браузере.',
    cozy: {
      title: 'Уютная 3D-библиотека с классикой (камин, дождь и кот) · Readahead',
      description: 'Прогуляйтесь по дождливой 3D-комнате с камином, погладьте кота и снимите с полки любую из 12 бесплатных книг классики, чтобы читать прямо в браузере.',
      heading: 'Дождливая 3D-комната с 12 бесплатными книгами',
      short: 'Погуляйте по уютной комнате с камином, погладьте кота и откройте любую из 12 книг классики.',
      badge: '12 бесплатных книг · нажмите на любую, чтобы читать',
      backToRoom: 'Вернуться в 3D-комнату',
      openFullApp: 'Открыть в полном Readahead',
      freeEdition: 'Бесплатное издание из общественного достояния · Project Gutenberg',
      loadingBook: 'Загружаем книгу из общественного достояния…',
      failed: 'На этом устройстве не удалось запустить 3D-библиотеку.',
      homeLink: 'Readahead',
      speedLink: 'Тест скорости',
      calcLink: 'Сколько читать?',
      downloadLink: 'Скачать',
      controlsHint: 'WASD / клик по полу — ходить · C — погладить кота · X — сесть у огня',
    },
    speedTest: {
      title: 'Ускоряет ли Bionic Reading чтение? Тест на 60 секунд · Readahead',
      description: 'Проверьте, действительно ли выделение начала слов ускоряет ваше чтение. Прочитайте два отрывка из классики в случайном порядке и получите карточку со скоростью в словах в минуту.',
      heading: 'Ускоряет ли Bionic Reading ваше чтение?',
      lead: 'Пройдите честный тест на 60 секунд на двух отрывках классики — обычном и с плагином FixationReader — и узнайте свою реальную скорость чтения.',
      short: '60-секундный A/B-тест: ускоряет ли выделение начала слов именно ваше чтение.',
      eyebrow: 'Тест скорости чтения за 60 секунд',
      introTitle: 'Два коротких отрывка. Случайный порядок. Честный расчёт.',
      introBody: 'Вы прочитаете два сопоставимых отрывка (~135 слов) из классики на английском — один обычным шрифтом, другой с выделением FixationReader — и ответите на один вопрос после каждого.',
      previewLabel: 'Живой пример FixationReader',
      previewNormal: 'Обычный шрифт',
      previewBionic: 'FixationReader (40% жирным)',
      startBtn: 'Начать тест (60 сек)',
      roundLabel: 'Отрывок {n} из 2',
      modeNormal: 'Обычный текст',
      modeBionic: 'Выделение FixationReader',
      doneReadingBtn: 'Я дочитал(а)',
      checkTitle: 'Короткая проверка понимания',
      continueBtn: 'Следующий отрывок',
      seeResultsBtn: 'Показать результат',
      resultTitle: 'Ваша скорость чтения',
      verdictFaster: 'На +{pct}% быстрее с FixationReader',
      verdictSlower: 'На {pct}% быстрее в обычном тексте',
      verdictTie: 'Скорость почти одинаковая ({pct}%)',
      normalLabel: 'Обычный текст',
      bionicLabel: 'FixationReader',
      wpmUnit: 'сл/мин',
      comprehension: 'Понимание: {score}/2 верно',
      bookInsight: 'При {wpm} сл/мин вы прочитаете «Гордость и предубеждение» за {time}.',
      bookInsightBtn: 'Узнать, сколько займёт «Война и мир» →',
      copyBtn: 'Скопировать результат',
      copiedBtn: 'Скопировано!',
      downloadCardBtn: 'Скачать карточку PNG',
      retakeBtn: 'Пройти ещё раз',
      ctaTitle: 'Хотите FixationReader для своих книг?',
      ctaBody: 'FixationReader — офлайн-плагин с открытым кодом в Readahead (Windows, Mac, Linux, Android, iOS и веб). Без подписок и аккаунта.',
      ctaWeb: 'Открыть в браузере',
      ctaDownload: 'Скачать Readahead',
      honestNote: 'Выделение начала слов помогает части читателей лучше держать строку (особенно при усталости или СДВГ), а другим привычнее обычный шрифт. Теперь у вас есть собственные цифры.',
    },
    howLong: {
      title: 'Сколько времени займёт «Война и мир»? Калькулятор чтения · Readahead',
      description: 'Выберите классический роман или перетащите свой EPUB в браузер, чтобы сравнить время чтения и прослушивания на 1.5×–4× с живым примером голоса Kokoro.',
      heading: 'Сколько времени займёт «Война и мир»?',
      lead: 'Выберите знаменитую бесплатную классику — или перетащите свой EPUB локально — чтобы сравнить чтение с прослушиванием на скорости 1.5×–4× голосом Kokoro, встроенным в Readahead.',
      short: 'Сравните время чтения и озвучки 1.5×–4× с живым голосом Kokoro и откройте книгу сразу.',
      eyebrow: 'Калькулятор чтения и озвучки',
      pickLabel: 'Выберите бесплатную классику',
      dropTitle: 'Или перетащите свой .epub — посчитаем слова локально',
      dropHint: 'Перетащите файл .epub сюда или нажмите для выбора',
      dropPrivacy: 'Подсчёт идёт прямо в браузере — файл никуда не отправляется.',
      dropReading: 'Считаем слова в вашем EPUB…',
      dropError: 'Не удалось прочитать этот EPUB. Попробуйте обычный файл .epub без DRM.',
      dropClear: 'Вернуться к классике',
      wordsLabel: 'слов',
      pagesLabel: 'примерно стр.',
      readingSpeedLabel: 'Ваша скорость чтения',
      testSpeedLink: 'Измерить за 60 сек →',
      dailyHabitLabel: 'Сколько читаете в день',
      minPerDay: 'мин / день',
      listenSpeedLabel: 'Скорость чтения вслух (в Readahead до 4×)',
      readingCardTitle: 'Чтение глазами',
      listeningCardTitle: 'Прослушивание на {speed}×',
      hoursSaved: 'Экономия {time} по сравнению с чтением',
      finishBy: 'По {min} мин в день — закончите к {date}',
      comparisonsTitle: 'Для наглядности',
      workdays: 'рабочих дней (по 8 ч)',
      movies: 'двухчасовых фильмов',
      commutes: 'поездок по 30 мин',
      kokoroBadge: 'Настоящий офлайн-голос · Kokoro TTS',
      kokoroHeading: 'Послушайте, как звучит {speed}×',
      kokoroPlay: 'Включить 5 сек Kokoro на {speed}×',
      kokoroStop: 'Остановить',
      kokoroSub: 'Синтезировано тем же офлайн-голосом Kokoro, который встроен в Readahead.',
      openFreeBtn: 'Начать читать «{title}»',
      openFreeSub: 'Открывает бесплатное издание Project Gutenberg прямо здесь, в веб-версии Readahead.',
      localCtaTitle: 'Ваш EPUB остался у вас на устройстве. Откройте его в Readahead, чтобы читать или слушать без интернета.',
      localCtaWeb: 'Открыть веб-версию',
      localCtaDownload: 'Скачать приложение',
      copyResult: 'Скопировать итог',
      copiedResult: 'Скопировано!',
      presets: { slow: 'Спокойно (180)', avg: 'Средне (238)', fast: 'Быстро (320)' },
      backToCalc: 'К калькулятору',
      openFullApp: 'Открыть в полном Readahead',
      freeEdition: 'Бесплатное издание из общественного достояния · Project Gutenberg',
    },
  },
  ro: {
    sectionTitle: 'Unelte open source în browser și demo-uri',
    sectionSub: 'Convertește PDF în EPUB, traduce cărți offline, plimbă-te în biblioteca 3D sau măsoară-ți viteza de citire — 100% local în browser.',
    cozy: {
      title: 'Bibliotecă 3D primitoare cu 12 cărți clasice (șemineu, ploaie și pisică) · Readahead',
      description: 'Plimbă-te printr-o cameră 3D ploioasă cu șemineu, mângâie pisica și ia de pe raft oricare dintre cele 12 cărți clasice gratuite pentru a o citi direct în browser.',
      heading: 'O cameră 3D ploioasă cu 12 cărți clasice gratuite',
      short: 'Plimbă-te lângă șemineu, mângâie pisica și deschide oricare dintre cele 12 cărți gratuite.',
      badge: '12 cărți gratuite · apasă pe orice carte pentru a o citi',
      backToRoom: 'Înapoi în camera 3D',
      openFullApp: 'Deschide în Readahead complet',
      freeEdition: 'Ediție gratuită din domeniul public · Project Gutenberg',
      loadingBook: 'Se încarcă ediția gratuită…',
      failed: 'Biblioteca 3D nu a putut porni pe acest dispozitiv.',
      homeLink: 'Readahead',
      speedLink: 'Test viteză',
      calcLink: 'Cât durează?',
      downloadLink: 'Descarcă',
      controlsHint: 'WASD / clic pe podea — mergi · C — mângâie pisica · X — stai la foc',
    },
    speedTest: {
      title: 'Te face Bionic Reading să citești mai repede? Test de 60 de secunde · Readahead',
      description: 'Verifică dacă îngroșarea începutului cuvintelor îți crește cu adevărat viteza de citire. Citește două pasaje clasice în ordine aleatorie și primește un card cu scorul tău.',
      heading: 'Te face Bionic Reading să citești mai repede?',
      lead: 'Fă un test corect de 60 de secunde pe două romane clasice — unul normal, unul cu FixationReader din Readahead — și află viteza ta reală în cuvinte pe minut.',
      short: 'Test A/B de 60 de secunde: vezi dacă îngroșarea începutului cuvintelor chiar te ajută.',
      eyebrow: 'Test de viteză de citire de 60 de secunde',
      introTitle: 'Două pasaje scurte. Ordine aleatorie. Calcul cinstit.',
      introBody: 'Vei citi două fragmente echilibrate (~135 de cuvinte fiecare) din clasici în limba engleză — unul normal și unul cu FixationReader — plus o întrebare scurtă după fiecare.',
      previewLabel: 'Previzualizare live FixationReader',
      previewNormal: 'Text normal',
      previewBionic: 'FixationReader (40% îngroșat)',
      startBtn: 'Începe testul de 60s',
      roundLabel: 'Fragmentul {n} din 2',
      modeNormal: 'Text normal',
      modeBionic: 'FixationReader',
      doneReadingBtn: 'Am terminat de citit',
      checkTitle: 'Verificare rapidă de înțelegere',
      continueBtn: 'Următorul fragment',
      seeResultsBtn: 'Vezi rezultatele',
      resultTitle: 'Rezultatele tale de citire',
      verdictFaster: '+{pct}% mai rapid cu FixationReader',
      verdictSlower: '{pct}% mai rapid cu text normal',
      verdictTie: 'Viteză aproape identică ({pct}%)',
      normalLabel: 'Text normal',
      bionicLabel: 'FixationReader',
      wpmUnit: 'cuv/min',
      comprehension: 'Înțelegere: {score}/2 corecte',
      bookInsight: 'La {wpm} cuv/min, ai termina „Mândrie și prejudecată” în {time}.',
      bookInsightBtn: 'Vezi cât durează „Război și pace” →',
      copyBtn: 'Copiază rezultatul',
      copiedBtn: 'Copiat!',
      downloadCardBtn: 'Descarcă cardul PNG',
      retakeBtn: 'Reia testul',
      ctaTitle: 'Vrei FixationReader pe propriile tale cărți?',
      ctaBody: 'FixationReader este un plugin open source și offline în Readahead (Windows, Mac, Linux, Android, iOS și Web). Fără cont și fără abonament.',
      ctaWeb: 'Încearcă în browser',
      ctaDownload: 'Descarcă Readahead',
      honestNote: 'Îngroșarea începutului cuvintelor ajută unii cititori să urmărească rândurile mai ușor, în timp ce alții preferă textul clasic. Acum ai propriile tale cifre.',
    },
    howLong: {
      title: 'Cât timp îți ia „Război și pace”? Calculator de citire și ascultare · Readahead',
      description: 'Alege un roman clasic lung — sau trage propriul tău EPUB local în browser — ca să compari cititul cu ascultarea la 1.5×–4× cu o mostră reală de voce Kokoro.',
      heading: 'Cât timp îți ia „Război și pace”?',
      lead: 'Alege un clasic din domeniul public — sau trage propriul tău EPUB local — pentru a compara timpul de citire cu ascultarea la 1.5×–4× cu Kokoro, vocea offline din Readahead.',
      short: 'Compară cititul cu ascultarea la 1.5×–4× cu o mostră reală Kokoro și deschide cartea pe loc.',
      eyebrow: 'Calculator de timp de citire și ascultare',
      pickLabel: 'Alege un clasic gratuit din domeniul public',
      dropTitle: 'Sau trage propriul tău .epub pentru a număra cuvintele local',
      dropHint: 'Trage un fișier .epub aici sau apasă pentru a alege',
      dropPrivacy: 'Numărat 100% în browser — fișierul tău nu este încărcat nicăieri.',
      dropReading: 'Se numără cuvintele din EPUB…',
      dropError: 'Nu am putut citi acel fișier EPUB. Încearcă un .epub fără DRM.',
      dropClear: 'Înapoi la clasici',
      wordsLabel: 'cuvinte',
      pagesLabel: 'pagini est.',
      readingSpeedLabel: 'Viteza ta de citire',
      testSpeedLink: 'Măsoară-ți viteza în 60s →',
      dailyHabitLabel: 'Timp zilnic de citit',
      minPerDay: 'min / zi',
      listenSpeedLabel: 'Viteză de citire cu voce tare (până la 4× în Readahead)',
      readingCardTitle: 'Citit în gând',
      listeningCardTitle: 'Ascultat la {speed}×',
      hoursSaved: 'Economisești {time} față de citit',
      finishBy: 'Cu {min} min/zi, termini până pe {date}',
      comparisonsTitle: 'Ca să ai un reper',
      workdays: 'zile de lucru (8 h)',
      movies: 'filme de 2 ore',
      commutes: 'drumuri de 30 min',
      kokoroBadge: 'Voce offline reală · Kokoro neural TTS',
      kokoroHeading: 'Ascultă cum sună {speed}×',
      kokoroPlay: 'Ascultă 5s de Kokoro la {speed}×',
      kokoroStop: 'Oprește',
      kokoroSub: 'Sintetizat local cu aceeași voce offline Kokoro inclusă în Readahead.',
      openFreeBtn: 'Începe să citești „{title}”',
      openFreeSub: 'Deschide ediția gratuită Project Gutenberg direct aici, în Readahead Web.',
      localCtaTitle: 'Fișierul tău EPUB a rămas privat pe dispozitiv. Deschide-l în Readahead pentru a citi sau asculta offline.',
      localCtaWeb: 'Deschide Readahead Web',
      localCtaDownload: 'Descarcă aplicația',
      copyResult: 'Copiază rezumatul',
      copiedResult: 'Copiat!',
      presets: { slow: 'Relaxat (180)', avg: 'Mediu (238)', fast: 'Rapid (320)' },
      backToCalc: 'Înapoi la calculator',
      openFullApp: 'Deschide în Readahead complet',
      freeEdition: 'Ediție gratuită din domeniul public · Project Gutenberg',
    },
  },
  fr: {
    sectionTitle: 'Outils open source et démos dans le navigateur',
    sectionSub: 'Convertissez PDF en EPUB, traduisez des livres hors ligne, explorez la bibliothèque 3D ou testez votre vitesse — 100 % en local.',
    cozy: {
      title: 'Bibliothèque 3D cosy avec 12 classiques gratuits (feu, pluie et chat) · Readahead',
      description: 'Promenez-vous dans une pièce 3D sous la pluie avec une cheminée, un chat à caresser et 12 classiques gratuits du domaine public à lire directement dans le navigateur.',
      heading: 'Une pièce 3D sous la pluie avec 12 classiques gratuits',
      short: 'Promenez-vous au coin du feu, caressez le chat et ouvrez l’un des 12 classiques gratuits.',
      badge: '12 classiques gratuits · cliquez sur un livre pour lire',
      backToRoom: 'Retour à la pièce 3D',
      openFullApp: 'Ouvrir dans Readahead complet',
      freeEdition: 'Édition gratuite du domaine public · Project Gutenberg',
      loadingBook: 'Chargement du livre du domaine public…',
      failed: 'Impossible de lancer la bibliothèque 3D sur cet appareil.',
      homeLink: 'Readahead',
      speedLink: 'Test vitesse',
      calcLink: 'Combien de temps ?',
      downloadLink: 'Télécharger',
      controlsHint: 'WASD / clic au sol pour marcher · C caresse le chat · X s’assied au feu',
    },
    speedTest: {
      title: 'La lecture bionique vous rend-elle vraiment plus rapide ? Test 60s · Readahead',
      description: 'Testez si mettre en gras le début de chaque mot accélère vraiment votre lecture. Lisez deux extraits classiques dans un ordre aléatoire et obtenez votre carte de score.',
      heading: 'La lecture bionique vous fait-elle vraiment lire plus vite ?',
      lead: 'Faites un test honnête de 60 secondes sur deux classiques — l’un normal, l’autre avec FixationReader de Readahead — et découvrez votre vraie vitesse en mots par minute.',
      short: 'Test A/B de 60 secondes pour savoir si mettre le début des mots en gras accélère votre lecture.',
      eyebrow: 'Test de vitesse de lecture en 60 secondes',
      introTitle: 'Deux courts extraits. Ordre aléatoire. Calcul honnête.',
      introBody: 'Vous lirez deux extraits comparables (~135 mots chacun) de romans classiques en anglais — un en police normale, un avec FixationReader — suivis d’une question rapide chacun.',
      previewLabel: 'Aperçu en direct de FixationReader',
      previewNormal: 'Texte normal',
      previewBionic: 'FixationReader (40 % en gras)',
      startBtn: 'Lancer le test (60 s)',
      roundLabel: 'Extrait {n} sur 2',
      modeNormal: 'Texte normal',
      modeBionic: 'Gras FixationReader',
      doneReadingBtn: 'J’ai fini de lire',
      checkTitle: 'Vérification rapide',
      continueBtn: 'Extrait suivant',
      seeResultsBtn: 'Voir mes résultats',
      resultTitle: 'Vos résultats de vitesse de lecture',
      verdictFaster: '+{pct} % plus rapide avec FixationReader',
      verdictSlower: '{pct} % plus rapide en texte normal',
      verdictTie: 'Vitesse quasi identique ({pct} %)',
      normalLabel: 'Texte normal',
      bionicLabel: 'FixationReader',
      wpmUnit: 'mots/min',
      comprehension: 'Compréhension : {score}/2',
      bookInsight: 'À {wpm} mots/min, vous liriez Orgueil et Préjugés en {time}.',
      bookInsightBtn: 'Voir combien de temps prend Guerre et Paix →',
      copyBtn: 'Copier le résultat',
      copiedBtn: 'Copié !',
      downloadCardBtn: 'Télécharger la carte PNG',
      retakeBtn: 'Refaire le test',
      ctaTitle: 'Vous voulez FixationReader sur vos propres livres ?',
      ctaBody: 'FixationReader est une extension open source et hors ligne intégrée à Readahead (Windows, Mac, Linux, Android, iOS et Web). Sans compte ni abonnement.',
      ctaWeb: 'Essayer dans le navigateur',
      ctaDownload: 'Télécharger Readahead',
      honestNote: 'Mettre le début des mots en gras aide certains lecteurs à garder le fil plus vite, tandis que d’autres préfèrent le texte classique. Vous avez maintenant vos propres chiffres.',
    },
    howLong: {
      title: 'Combien de temps pour lire Guerre et Paix ? Calculateur · Readahead',
      description: 'Choisissez un grand classique du domaine public — ou déposez votre EPUB localement — pour comparer le temps de lecture et l’écoute à 1,5×–4× avec un extrait réel de la voix Kokoro.',
      heading: 'Combien de temps pour lire Guerre et Paix ?',
      lead: 'Choisissez un grand classique gratuit — ou déposez votre propre EPUB en local — pour comparer votre temps de lecture à l’écoute à 1,5×–4× avec Kokoro, la voix hors ligne de Readahead.',
      short: 'Comparez lecture et écoute à 1,5×–4× avec un extrait réel de Kokoro, puis lisez-le tout de suite.',
      eyebrow: 'Calculateur de temps de lecture et d’écoute',
      pickLabel: 'Choisissez un classique gratuit du domaine public',
      dropTitle: 'Ou déposez votre propre .epub pour compter ses mots en local',
      dropHint: 'Déposez un fichier .epub ici, ou cliquez pour choisir',
      dropPrivacy: 'Compté à 100 % dans votre navigateur — aucun fichier n’est envoyé.',
      dropReading: 'Comptage des mots dans votre EPUB…',
      dropError: 'Impossible de lire cet EPUB. Essayez un fichier .epub sans DRM.',
      dropClear: 'Retour aux classiques',
      wordsLabel: 'mots',
      pagesLabel: 'pages est.',
      readingSpeedLabel: 'Votre vitesse de lecture',
      testSpeedLink: 'La mesurer en 60 s →',
      dailyHabitLabel: 'Lecture quotidienne',
      minPerDay: 'min / jour',
      listenSpeedLabel: 'Vitesse de lecture à voix haute (jusqu’à 4× dans Readahead)',
      readingCardTitle: 'Lecture silencieuse',
      listeningCardTitle: 'Écoute à {speed}×',
      hoursSaved: 'Économise {time} par rapport à la lecture',
      finishBy: 'À {min} min/jour, vous aurez fini le {date}',
      comparisonsTitle: 'Pour situer',
      workdays: 'journées de 8 h',
      movies: 'films de 2 h',
      commutes: 'trajets de 30 min',
      kokoroBadge: 'Vraie voix hors ligne · Kokoro TTS',
      kokoroHeading: 'Écoutez ce que donne {speed}×',
      kokoroPlay: 'Écouter 5 s de Kokoro à {speed}×',
      kokoroStop: 'Arrêter',
      kokoroSub: 'Synthétisé localement avec la même voix Kokoro hors ligne incluse dans Readahead.',
      openFreeBtn: 'Commencer à lire {title}',
      openFreeSub: 'Ouvre l’édition gratuite Project Gutenberg directement ici dans Readahead Web.',
      localCtaTitle: 'Votre EPUB est resté privé sur votre appareil. Ouvrez-le dans Readahead pour lire ou écouter hors ligne.',
      localCtaWeb: 'Ouvrir Readahead Web',
      localCtaDownload: 'Télécharger l’application',
      copyResult: 'Copier le résumé',
      copiedResult: 'Copié !',
      presets: { slow: 'Calme (180)', avg: 'Moyenne (238)', fast: 'Rapide (320)' },
      backToCalc: 'Retour au calculateur',
      openFullApp: 'Ouvrir dans Readahead complet',
      freeEdition: 'Édition gratuite du domaine public · Project Gutenberg',
    },
  },
}
