// Strings and metadata for the /tools/ hub and standalone browser plugin workspaces
// (/tools/, /tools/pdf-to-epub/, /tools/translate-epub/) in all four website languages.
import type { Lang } from './site'
import type { ReaderOverlayStrings } from '../scripts/tools/toolReader'

export const TOOL_PAGES = ['tools', 'tools/pdf-to-epub', 'tools/translate-epub', 'tools/edit-epub', 'tools/pdf-tools'] as const
export type ToolPage = (typeof TOOL_PAGES)[number]

export interface ToolCardMeta {
  title: string
  description: string
  cta: string
  /** Short rows on the tools page: what it takes, what it saves. */
  facts: [string, string][]
}

export interface ToolWorkspaceMeta {
  title: string
  description: string
  heading: string
  shortLabel: string
  uploadBtn: string
  sampleBtn: string
  dropTitle: string
  dropHint: string
  emptyTitle: string
  emptyBody: string
  unsupportedFile: string
  /** Said where the page needs the online app and it cannot do the job (the editor page). */
  unavailable?: string
}

export interface ToolStrings {
  hub: {
    title: string
    description: string
    heading: string
    lead: string
    cards: {
      pdfToEpub: ToolCardMeta
      translateEpub: ToolCardMeta
      editEpub: ToolCardMeta
      pdfTools: ToolCardMeta
    }
    pdfToolsLabel: string
    intoLabel: string
    scansLabel: string
    ctaTitle: string
    ctaBody: string
    ctaWeb: string
    ctaDownload: string
    ctaPlugins: string
  }
  nav: {
    home: string
    tools: string
    pdfToEpub: string
    translateEpub: string
    editEpub: string
    pdfTools: string
    files: string
    settings: string
    getApp: string
    theme: string
  }
  pdfToEpub: ToolWorkspaceMeta
  translateEpub: ToolWorkspaceMeta
  editEpub: ToolWorkspaceMeta
  pdfTools: ToolWorkspaceMeta
  common: {
    failed: string
    fileAdded: string
    outputReady: string
    downloadBtn: string
    readBtn: string
    translateBtn: string
    filesEmpty: string
    filesTitle: string
    clearFilesBtn: string
    deleteFileBtn: string
    settingsTitle: string
    closeBtn: string
    sampleLoading: string
    sampleReady: string
    tryPdfToolCta: string
    allToolsLink: string
    reader: ReaderOverlayStrings
  }
}

export const TOOL_STRINGS: Record<Lang, ToolStrings> = {
  en: {
    hub: {
      title: 'Open Source Ebook Tools: PDF to EPUB, EPUB Editor & Translator · Readahead',
      description: 'Open source browser-based ebook tools powered by Readahead plugins: convert PDF and scanned books to EPUB with OCR, translate EPUB books offline across 22 languages and edit EPUB files.',
      heading: 'Ebook tools in your browser',
      lead: 'Make an EPUB from a PDF, translate a book or fix one. It all runs in your browser, so your files stay on your device, and you don’t need an account.',
      cards: {
        pdfToEpub: {
          title: 'PDF to EPUB',
          description: 'Turns a PDF or a scan into a book that is comfortable to read. Check each page, fix broken paragraphs and crop pictures before you save.',
          cta: 'Convert a PDF',
          facts: [['Takes', 'PDF, scanned or not'], ['Saves', 'EPUB or searchable PDF']],
        },
        translateEpub: {
          title: 'Translate a book',
          description: 'Translates a whole book on your own device. The first time, it downloads a language pack.',
          cta: 'Translate a book',
          facts: [['Takes', 'EPUB, FB2, TXT, Markdown'], ['Saves', 'EPUB, with the original alongside if you like']],
        },
        editEpub: {
          title: 'EPUB editor',
          description: 'Fix typos, rework chapters, add pictures and footnotes, or replace text across the whole book.',
          cta: 'Edit an EPUB',
          facts: [['Takes', 'EPUB up to 150 MB'], ['Saves', 'EPUB'], ['Views', 'Page and code']],
        },
        pdfTools: {
          title: 'PDF tools',
          description: '103 tools for one PDF or several: merge, split, compress, change the text, sign, crop, black out and read scans.',
          cta: 'Open the PDF tools',
          facts: [['Takes', 'PDF, or pictures to make one'], ['Saves', 'PDF, text, Markdown, pictures']],
        },
      },
      intoLabel: 'Translate into',
      scansLabel: 'Scans in',
      pdfToolsLabel: 'Most used',
      ctaTitle: 'In the app',
      ctaBody: 'The converter and translator are also plugins for Readahead, an open-source reader for Windows, macOS, Linux, Android, iOS and the web. The editor is part of the app.',
      ctaWeb: 'Open in the browser',
      ctaDownload: 'Download the app',
      ctaPlugins: 'Plugin store',
    },
    nav: {
      home: 'Readahead',
      tools: 'Tools',
      pdfToEpub: 'PDF → EPUB',
      translateEpub: 'Translate EPUB',
      editEpub: 'Edit EPUB',
      pdfTools: 'PDF tools',
      files: 'Files',
      settings: 'Settings',
      getApp: 'Get app',
      theme: 'Switch light / dark theme',
    },
    pdfToEpub: {
      title: 'Open Source Online PDF to EPUB Converter with OCR (100% Local) · Readahead Tools',
      description: 'Convert PDF and scanned books to flowing EPUB or searchable PDF right in your browser—no upload, no page limits, 11-language OCR, layout editor, and instant reading in Readahead.',
      heading: 'PDF to EPUB Converter',
      shortLabel: 'PDF → EPUB',
      uploadBtn: 'Upload PDF',
      sampleBtn: 'Try sample PDF',
      dropTitle: 'Drop a PDF anywhere to convert it locally',
      dropHint: 'Processed 100% inside your browser—your PDF is never uploaded.',
      emptyTitle: 'Convert a PDF to EPUB or searchable PDF',
      emptyBody: 'Drop a PDF file or pick one to inspect pages, run offline OCR, and export a flowing EPUB.',
      unsupportedFile: 'Please choose a .pdf file.',
    },
    translateEpub: {
      title: 'Open Source Offline EPUB & Book Translator (22 Languages, Bilingual Mode) · Readahead Tools',
      description: 'Translate EPUB, FB2, TXT, and Markdown books offline in your browser across 22 languages with Mozilla Firefox Translations neural models, optional bilingual paragraphs, and instant reading in Readahead.',
      heading: 'EPUB & Book Translator',
      shortLabel: 'Translate EPUB',
      uploadBtn: 'Upload book',
      sampleBtn: 'Try sample EPUB',
      dropTitle: 'Drop an EPUB, FB2, TXT, or Markdown book to translate locally',
      dropHint: 'Models download once from Mozilla CDN and run 100% locally in your browser.',
      emptyTitle: 'Drop an EPUB, FB2, TXT, or Markdown book to translate',
      emptyBody: 'Translation runs 100% locally in your browser with Mozilla neural models—your book is never uploaded anywhere.',
      unsupportedFile: 'Supported formats: .epub, .fb2, .fbz, .txt, .md.',
    },
    editEpub: {
      title: 'Open Source Online EPUB Editor',
      description: 'Edit an EPUB in your browser.',
      heading: 'EPUB Editor',
      shortLabel: 'Edit EPUB',
      uploadBtn: 'Upload EPUB',
      sampleBtn: 'Try sample EPUB',
      dropTitle: 'Drop an EPUB anywhere to edit it',
      dropHint: 'It is edited in your browser and is not uploaded to us.',
      emptyTitle: 'Edit an EPUB in your browser',
      emptyBody: 'Drop an EPUB here or pick one. It opens in the editor, where you can change its text and chapters and save it back to your device.',
      unsupportedFile: 'Please choose an .epub file.',
      unavailable: 'The editor could not open here. Open Readahead Web, add the file, and choose Edit.',
    },
    pdfTools: {
      title: 'PDF tools',
      description: '103 tools for one PDF or several: merge, split, compress, change the text, sign, crop, black out and read scans.',
      heading: 'PDF tools',
      shortLabel: 'PDF tools',
      uploadBtn: 'Upload PDF',
      sampleBtn: 'Try sample PDF',
      dropTitle: 'Drop a PDF anywhere to open it',
      dropHint: 'It is opened in your browser and is not uploaded.',
      emptyTitle: 'Open a PDF',
      emptyBody: 'Drop it here or pick one. It is opened in your browser and is not uploaded.',
      unsupportedFile: 'Please choose a .pdf file.',
    },
    common: {
      failed: 'Could not start this tool on your browser.',
      fileAdded: 'Added to local workspace',
      outputReady: 'Ready',
      downloadBtn: 'Download',
      readBtn: 'Read in Readahead',
      translateBtn: 'Translate EPUB',
      filesEmpty: 'No local files yet. Upload a book or convert one to download, translate, or read it here.',
      filesTitle: 'Local browser files',
      clearFilesBtn: 'Clear all',
      deleteFileBtn: 'Remove file',
      settingsTitle: 'Settings',
      closeBtn: 'Close',
      sampleLoading: 'Preparing sample book…',
      sampleReady: 'Sample book opened',
      tryPdfToolCta: 'Try PDF to EPUB in browser',
      allToolsLink: 'Explore all open source browser tools →',
      reader: {
        backToTool: 'Back to tool',
        downloadFile: 'Download',
        translateBook: 'Translate',
        openFullApp: 'Open in full Readahead',
        loadingBook: 'Opening in Readahead…',
        dropHint: 'Download the file above and drop it onto Readahead to open it.',
      },
    },
  },
  ru: {
    hub: {
      title: 'Инструменты для книг: PDF в EPUB, редактор и переводчик EPUB · Readahead',
      description: 'Браузерные инструменты с открытым кодом на основе плагинов Readahead: конвертация PDF и сканов в EPUB с OCR офлайн-перевод книг EPUB на 22 языка и редактор EPUB.',
      heading: 'Инструменты для книг в браузере',
      lead: 'Сделайте EPUB из PDF, переведите книгу или исправьте её. Всё работает в браузере: файлы остаются на вашем устройстве, аккаунт не нужен.',
      cards: {
        pdfToEpub: {
          title: 'PDF в EPUB',
          description: 'Делает из PDF или скана книгу, которую удобно читать. Перед сохранением проверьте страницы, соедините разорванные абзацы и обрежьте картинки.',
          cta: 'Конвертировать PDF',
          facts: [['Открывает', 'PDF, в том числе сканы'], ['Сохраняет', 'EPUB или PDF с поиском']],
        },
        translateEpub: {
          title: 'Перевод книги',
          description: 'Переводит книгу целиком прямо на вашем устройстве. В первый раз скачивает языковой пакет.',
          cta: 'Перевести книгу',
          facts: [['Открывает', 'EPUB, FB2, TXT, Markdown'], ['Сохраняет', 'EPUB, по желанию вместе с оригиналом']],
        },
        editEpub: {
          title: 'Редактор EPUB',
          description: 'Исправляйте опечатки, переписывайте главы, добавляйте картинки и сноски, заменяйте текст по всей книге.',
          cta: 'Редактировать EPUB',
          facts: [['Открывает', 'EPUB до 150 МБ'], ['Сохраняет', 'EPUB'], ['Режимы', 'Страница и код']],
        },
        pdfTools: {
          title: 'Инструменты PDF',
          description: '103 инструмента для одного или нескольких PDF: объединить, разделить, сжать, изменить текст, подписать, обрезать, закрасить, распознать скан.',
          cta: 'Открыть инструменты PDF',
          facts: [['Открывает', 'PDF или картинки, чтобы его собрать'], ['Сохраняет', 'PDF, текст, Markdown, картинки']],
        },
      },
      intoLabel: 'Языки перевода',
      scansLabel: 'Языки сканов',
      pdfToolsLabel: 'Чаще всего',
      ctaTitle: 'В приложении',
      ctaBody: 'Конвертер и переводчик есть и в виде плагинов для Readahead, читалки с открытым кодом для Windows, macOS, Linux, Android, iOS и браузера. Редактор встроен в приложение.',
      ctaWeb: 'Открыть в браузере',
      ctaDownload: 'Скачать приложение',
      ctaPlugins: 'Каталог плагинов',
    },
    nav: {
      home: 'Readahead',
      tools: 'Инструменты',
      pdfToEpub: 'PDF → EPUB',
      translateEpub: 'Перевод EPUB',
      editEpub: 'Редактор EPUB',
      pdfTools: 'Инструменты PDF',
      files: 'Файлы',
      settings: 'Настройки',
      getApp: 'Скачать',
      theme: 'Сменить тему',
    },
    pdfToEpub: {
      title: 'Конвертер PDF в EPUB с OCR с открытым кодом (локально в браузере) · Readahead',
      description: 'Превратите PDF и сканы в EPUB или PDF с текстовым слоем прямо в браузере — без загрузки на сервер, без лимита страниц, OCR на 11 языках и чтение в Readahead.',
      heading: 'Конвертер PDF в EPUB',
      shortLabel: 'PDF → EPUB',
      uploadBtn: 'Загрузить PDF',
      sampleBtn: 'Пример PDF',
      dropTitle: 'Перетащите PDF сюда для локальной конвертации',
      dropHint: 'Обработка идёт на 100% в браузере — файл никуда не отправляется.',
      emptyTitle: 'Конвертируйте PDF в EPUB или PDF с текстовым слоем',
      emptyBody: 'Перетащите файл PDF или выберите его, чтобы проверить страницы, распознать сканы и сохранить EPUB.',
      unsupportedFile: 'Пожалуйста, выберите файл .pdf.',
    },
    translateEpub: {
      title: 'Офлайн-переводчик EPUB и книг с открытым кодом (22 языка, билингва) · Readahead',
      description: 'Переводите книги EPUB, FB2, TXT и Markdown локально в браузере на 22 языка с нейросетями Mozilla Firefox Translations, двуязычным режимом и чтением в Readahead.',
      heading: 'Переводчик EPUB и книг',
      shortLabel: 'Перевод EPUB',
      uploadBtn: 'Загрузить книгу',
      sampleBtn: 'Пример EPUB',
      dropTitle: 'Перетащите EPUB, FB2, TXT или Markdown для перевода',
      dropHint: 'Модели скачиваются один раз с CDN Mozilla и работают локально в браузере.',
      emptyTitle: 'Перетащите EPUB, FB2, TXT или Markdown для перевода',
      emptyBody: 'Перевод выполняется на 100% в вашем браузере нейросетями Mozilla — книга никуда не загружается.',
      unsupportedFile: 'Поддерживаются форматы: .epub, .fb2, .fbz, .txt, .md.',
    },
    editEpub: {
      title: 'Онлайн-редактор EPUB с открытым кодом',
      description: 'Редактируйте EPUB в браузере.',
      heading: 'Редактор EPUB',
      shortLabel: 'Редактор EPUB',
      uploadBtn: 'Загрузить EPUB',
      sampleBtn: 'Пример EPUB',
      dropTitle: 'Перетащите EPUB, чтобы редактировать его',
      dropHint: 'Книга редактируется в браузере и не загружается к нам.',
      emptyTitle: 'Редактирование EPUB в браузере',
      emptyBody: 'Перетащите сюда EPUB или выберите файл. Он откроется в редакторе: меняйте текст и главы и сохраняйте книгу обратно на устройство.',
      unsupportedFile: 'Выберите файл .epub.',
      unavailable: 'Не удалось открыть редактор здесь. Откройте веб-версию Readahead, добавьте файл и выберите редактирование.',
    },
    pdfTools: {
      title: 'Инструменты PDF',
      description: '103 инструмента для одного или нескольких PDF: объединить, разделить, сжать, изменить текст, подписать, обрезать, закрасить, распознать скан.',
      heading: 'Инструменты PDF',
      shortLabel: 'Инструменты PDF',
      uploadBtn: 'Загрузить PDF',
      sampleBtn: 'Пример PDF',
      dropTitle: 'Перетащите PDF в любое место, чтобы открыть его',
      dropHint: 'Он откроется в вашем браузере и никуда не отправится.',
      emptyTitle: 'Откройте PDF',
      emptyBody: 'Перетащите файл сюда или выберите его. Он откроется в вашем браузере и никуда не отправится.',
      unsupportedFile: 'Пожалуйста, выберите файл .pdf.',
    },
    common: {
      failed: 'Не удалось запустить инструмент в этом браузере.',
      fileAdded: 'Добавлено в локальное хранилище',
      outputReady: 'Готово',
      downloadBtn: 'Скачать',
      readBtn: 'Читать в Readahead',
      translateBtn: 'Перевести EPUB',
      filesEmpty: 'Локальных файлов пока нет. Загрузите книгу или сконвертируйте её, чтобы скачать, перевести или открыть здесь.',
      filesTitle: 'Локальные файлы в браузере',
      clearFilesBtn: 'Очистить всё',
      deleteFileBtn: 'Удалить файл',
      settingsTitle: 'Настройки',
      closeBtn: 'Закрыть',
      sampleLoading: 'Готовим пример книги…',
      sampleReady: 'Пример открыт',
      tryPdfToolCta: 'Конвертировать PDF в браузере',
      allToolsLink: 'Все инструменты с открытым кодом в браузере →',
      reader: {
        backToTool: 'Назад к инструменту',
        downloadFile: 'Скачать',
        translateBook: 'Перевести',
        openFullApp: 'Открыть в полном Readahead',
        loadingBook: 'Открываем в Readahead…',
        dropHint: 'Скачайте файл кнопкой выше и перетащите его сюда, чтобы открыть.',
      },
    },
  },
  ro: {
    hub: {
      title: 'Unelte pentru cărți: PDF în EPUB, editor și traducător EPUB · Readahead',
      description: 'Unelte open source direct în browser bazate pe pluginurile Readahead: convertește PDF și scanări în EPUB cu OCR traduce EPUB offline în 22 de limbi și editează fișiere EPUB.',
      heading: 'Unelte pentru cărți în browser',
      lead: 'Fă un EPUB dintr-un PDF, tradu o carte sau corecteaz-o. Totul rulează în browser: fișierele rămân pe dispozitivul tău și nu ai nevoie de cont.',
      cards: {
        pdfToEpub: {
          title: 'PDF în EPUB',
          description: 'Face dintr-un PDF sau dintr-o scanare o carte plăcută de citit. Verifici paginile, repari paragrafele rupte și decupezi imaginile înainte de salvare.',
          cta: 'Convertește un PDF',
          facts: [['Deschide', 'PDF, inclusiv scanat'], ['Salvează', 'EPUB sau PDF cu căutare']],
        },
        translateEpub: {
          title: 'Traducerea unei cărți',
          description: 'Traduce o carte întreagă chiar pe dispozitivul tău. Prima dată descarcă un pachet de limbă.',
          cta: 'Tradu o carte',
          facts: [['Deschide', 'EPUB, FB2, TXT, Markdown'], ['Salvează', 'EPUB, cu originalul alături dacă vrei']],
        },
        editEpub: {
          title: 'Editor EPUB',
          description: 'Corectezi greșeli, rescrii capitole, adaugi imagini și note de subsol sau înlocuiești text în toată cartea.',
          cta: 'Editează un EPUB',
          facts: [['Deschide', 'EPUB de până la 150 MB'], ['Salvează', 'EPUB'], ['Vizualizări', 'Pagină și cod']],
        },
        pdfTools: {
          title: 'Instrumente PDF',
          description: '103 instrumente pentru unul sau mai multe PDF-uri: unește, împarte, comprimă, schimbă textul, semnează, decupează, înnegrește și citește scanări.',
          cta: 'Deschide instrumentele PDF',
          facts: [['Deschide', 'PDF sau imagini din care să faci unul'], ['Salvează', 'PDF, text, Markdown, imagini']],
        },
      },
      intoLabel: 'Limbi de traducere',
      scansLabel: 'Limbi pentru scanări',
      pdfToolsLabel: 'Cele mai folosite',
      ctaTitle: 'În aplicație',
      ctaBody: 'Convertorul și traducătorul există și ca pluginuri pentru Readahead, un cititor open source pentru Windows, macOS, Linux, Android, iOS și web. Editorul face parte din aplicație.',
      ctaWeb: 'Deschide în browser',
      ctaDownload: 'Descarcă aplicația',
      ctaPlugins: 'Magazinul de pluginuri',
    },
    nav: {
      home: 'Readahead',
      tools: 'Unelte',
      pdfToEpub: 'PDF → EPUB',
      translateEpub: 'Traduce EPUB',
      editEpub: 'Editor EPUB',
      pdfTools: 'Instrumente PDF',
      files: 'Fișiere',
      settings: 'Setări',
      getApp: 'Descarcă',
      theme: 'Schimbă tema',
    },
    pdfToEpub: {
      title: 'Convertor PDF în EPUB open source cu OCR (100% local) · Unelte Readahead',
      description: 'Convertește PDF-uri și cărți scanate în EPUB sau PDF căutabil direct în browser — fără încărcare pe server, fără limită de pagini, OCR în 11 limbi și citire în Readahead.',
      heading: 'Convertor PDF în EPUB',
      shortLabel: 'PDF → EPUB',
      uploadBtn: 'Încarcă PDF',
      sampleBtn: 'Încearcă PDF demo',
      dropTitle: 'Trage un PDF oriunde pentru a-l converti local',
      dropHint: 'Procesat 100% în browser — fișierul tău nu este încărcat nicăieri.',
      emptyTitle: 'Convertește un PDF în EPUB sau PDF căutabil',
      emptyBody: 'Trage un fișier PDF sau alege unul pentru a verifica paginile, rula OCR offline și exporta un EPUB.',
      unsupportedFile: 'Te rugăm să alegi un fișier .pdf.',
    },
    translateEpub: {
      title: 'Traducător EPUB și cărți gratuit offline (22 de limbi, bilingv) · Unelte Readahead',
      description: 'Traduce cărți EPUB, FB2, TXT și Markdown offline în browser în 22 de limbi cu modelele Mozilla Firefox Translations, mod bilingv și citire directă în Readahead.',
      heading: 'Traducător EPUB și cărți',
      shortLabel: 'Traduce EPUB',
      uploadBtn: 'Încarcă o carte',
      sampleBtn: 'Încearcă EPUB demo',
      dropTitle: 'Trage un EPUB, FB2, TXT sau Markdown pentru traducere locală',
      dropHint: 'Modelele se descarcă o singură dată de la Mozilla și rulează 100% local.',
      emptyTitle: 'Trage un EPUB, FB2, TXT sau Markdown pentru traducere',
      emptyBody: 'Traducerea rulează 100% local în browser cu modele neuronale Mozilla — cartea ta nu este încărcată nicăieri.',
      unsupportedFile: 'Formate suportate: .epub, .fb2, .fbz, .txt, .md.',
    },
    editEpub: {
      title: 'Editor EPUB online open source',
      description: 'Editează un EPUB în browser.',
      heading: 'Editor EPUB',
      shortLabel: 'Editor EPUB',
      uploadBtn: 'Încarcă EPUB',
      sampleBtn: 'Exemplu EPUB',
      dropTitle: 'Trage un EPUB oriunde pentru a-l edita',
      dropHint: 'Cartea se editează în browser și nu ajunge la noi.',
      emptyTitle: 'Editează un EPUB în browser',
      emptyBody: 'Trage un EPUB aici sau alege unul. Se deschide în editor, unde îi poți schimba textul și capitolele și îl poți salva înapoi pe dispozitiv.',
      unsupportedFile: 'Alege un fișier .epub.',
      unavailable: 'Editorul nu s-a putut deschide aici. Deschide Readahead Web, adaugă fișierul și alege editarea.',
    },
    pdfTools: {
      title: 'Instrumente PDF',
      description: '103 instrumente pentru unul sau mai multe PDF-uri: unește, împarte, comprimă, schimbă textul, semnează, decupează, înnegrește și citește scanări.',
      heading: 'Instrumente PDF',
      shortLabel: 'Instrumente PDF',
      uploadBtn: 'Încarcă PDF',
      sampleBtn: 'Încearcă PDF demo',
      dropTitle: 'Trage un PDF oriunde pe pagină ca să-l deschizi',
      dropHint: 'Se deschide în browserul tău și nu este încărcat nicăieri.',
      emptyTitle: 'Deschide un PDF',
      emptyBody: 'Trage-l aici sau alege unul. Se deschide în browserul tău și nu este încărcat nicăieri.',
      unsupportedFile: 'Te rugăm să alegi un fișier .pdf.',
    },
    common: {
      failed: 'Nu s-a putut porni această unealtă în browser.',
      fileAdded: 'Adăugat în spațiul local',
      outputReady: 'Gata',
      downloadBtn: 'Descarcă',
      readBtn: 'Citește în Readahead',
      translateBtn: 'Traduce EPUB',
      filesEmpty: 'Nu ai încă fișiere locale. Încarcă sau convertește o carte ca să o descarci, traduci sau citești aici.',
      filesTitle: 'Fișiere locale în browser',
      clearFilesBtn: 'Șterge tot',
      deleteFileBtn: 'Șterge fișierul',
      settingsTitle: 'Setări',
      closeBtn: 'Închide',
      sampleLoading: 'Se pregătește cartea demo…',
      sampleReady: 'Cartea demo a fost deschisă',
      tryPdfToolCta: 'Încearcă PDF în EPUB în browser',
      allToolsLink: 'Vezi toate uneltele open source în browser →',
      reader: {
        backToTool: 'Înapoi la unealtă',
        downloadFile: 'Descarcă',
        translateBook: 'Traduce',
        openFullApp: 'Deschide în Readahead complet',
        loadingBook: 'Se deschide în Readahead…',
        dropHint: 'Descarcă fișierul cu butonul de mai sus și trage-l în Readahead ca să îl deschizi.',
      },
    },
  },
  fr: {
    hub: {
      title: 'Outils ebook open source : PDF vers EPUB, éditeur et traducteur EPUB · Readahead',
      description: 'Outils ebook open source dans le navigateur propulsés par les extensions Readahead : convertissez PDF et scans en EPUB avec OCR traduisez des EPUB hors ligne en 22 langues et modifiez vos fichiers EPUB.',
      heading: 'Outils pour vos livres, dans le navigateur',
      lead: 'Créez un EPUB à partir d’un PDF, traduisez un livre ou corrigez-le. Tout se passe dans le navigateur : vos fichiers restent sur votre appareil, sans compte.',
      cards: {
        pdfToEpub: {
          title: 'PDF vers EPUB',
          description: 'Transforme un PDF ou un scan en un livre agréable à lire. Vérifiez chaque page, recollez les paragraphes coupés et recadrez les images avant d’enregistrer.',
          cta: 'Convertir un PDF',
          facts: [['Ouvre', 'PDF, scanné ou non'], ['Enregistre', 'EPUB ou PDF avec recherche']],
        },
        translateEpub: {
          title: 'Traduire un livre',
          description: 'Traduit un livre entier sur votre appareil. La première fois, un pack de langue est téléchargé.',
          cta: 'Traduire un livre',
          facts: [['Ouvre', 'EPUB, FB2, TXT, Markdown'], ['Enregistre', 'EPUB, avec l’original à côté si vous voulez']],
        },
        editEpub: {
          title: 'Éditeur EPUB',
          description: 'Corrigez les coquilles, remaniez des chapitres, ajoutez des images et des notes ou remplacez du texte dans tout le livre.',
          cta: 'Modifier un EPUB',
          facts: [['Ouvre', 'EPUB jusqu’à 150 Mo'], ['Enregistre', 'EPUB'], ['Vues', 'Page et code']],
        },
        pdfTools: {
          title: 'Outils PDF',
          description: '103 outils pour un ou plusieurs PDF : fusionner, diviser, compresser, modifier le texte, signer, rogner, caviarder et lire des scans.',
          cta: 'Ouvrir les outils PDF',
          facts: [['Ouvre', 'PDF, ou des images pour en faire un'], ['Enregistre', 'PDF, texte, Markdown, images']],
        },
      },
      intoLabel: 'Langues de traduction',
      scansLabel: 'Langues des scans',
      pdfToolsLabel: 'Les plus utilisés',
      ctaTitle: 'Dans l’application',
      ctaBody: 'Le convertisseur et le traducteur existent aussi comme plugins de Readahead, un lecteur open source pour Windows, macOS, Linux, Android, iOS et le web. L’éditeur fait partie de l’application.',
      ctaWeb: 'Ouvrir dans le navigateur',
      ctaDownload: 'Télécharger l’application',
      ctaPlugins: 'Boutique de plugins',
    },
    nav: {
      home: 'Readahead',
      tools: 'Outils',
      pdfToEpub: 'PDF → EPUB',
      translateEpub: 'Traduire EPUB',
      editEpub: 'Éditeur EPUB',
      pdfTools: 'Outils PDF',
      files: 'Fichiers',
      settings: 'Réglages',
      getApp: 'Télécharger',
      theme: 'Changer de thème',
    },
    pdfToEpub: {
      title: 'Convertisseur PDF vers EPUB open source avec OCR (100 % local) · Outils Readahead',
      description: 'Convertissez vos PDF et livres scannés en EPUB fluide ou PDF consultable dans votre navigateur — sans envoi, sans limite, OCR 11 langues et lecture dans Readahead.',
      heading: 'Convertisseur PDF vers EPUB',
      shortLabel: 'PDF → EPUB',
      uploadBtn: 'Choisir un PDF',
      sampleBtn: 'Essayer un PDF',
      dropTitle: 'Déposez un PDF n’importe où pour le convertir en local',
      dropHint: 'Traité à 100 % dans votre navigateur — aucun fichier n’est envoyé.',
      emptyTitle: 'Convertir un PDF en EPUB ou PDF consultable',
      emptyBody: 'Déposez un fichier PDF ou choisissez-en un pour vérifier les pages, lancer l’OCR hors ligne et exporter un EPUB.',
      unsupportedFile: 'Veuillez choisir un fichier .pdf.',
    },
    translateEpub: {
      title: 'Traducteur EPUB et livres gratuit hors ligne (22 langues, bilingue) · Outils Readahead',
      description: 'Traduisez des livres EPUB, FB2, TXT et Markdown hors ligne dans le navigateur en 22 langues avec Mozilla Firefox Translations, mode bilingue et lecture dans Readahead.',
      heading: 'Traducteur EPUB et livres',
      shortLabel: 'Traduire EPUB',
      uploadBtn: 'Choisir un livre',
      sampleBtn: 'Essayer un EPUB',
      dropTitle: 'Déposez un EPUB, FB2, TXT ou Markdown à traduire en local',
      dropHint: 'Les modèles sont téléchargés une seule fois depuis Mozilla et tournent en local.',
      emptyTitle: 'Déposez un EPUB, FB2, TXT ou Markdown à traduire',
      emptyBody: 'La traduction tourne à 100 % en local dans votre navigateur grâce aux modèles Mozilla — votre livre n’est jamais envoyé.',
      unsupportedFile: 'Formats pris en charge : .epub, .fb2, .fbz, .txt, .md.',
    },
    editEpub: {
      title: 'Éditeur EPUB en ligne open source',
      description: 'Modifiez un EPUB dans votre navigateur.',
      heading: 'Éditeur EPUB',
      shortLabel: 'Éditeur EPUB',
      uploadBtn: 'Importer un EPUB',
      sampleBtn: 'Exemple d’EPUB',
      dropTitle: 'Déposez un EPUB n’importe où pour le modifier',
      dropHint: 'Le livre est modifié dans votre navigateur et ne nous est pas envoyé.',
      emptyTitle: 'Modifiez un EPUB dans votre navigateur',
      emptyBody: 'Déposez un EPUB ici ou choisissez-en un. Il s’ouvre dans l’éditeur, où vous pouvez changer le texte et les chapitres puis l’enregistrer sur votre appareil.',
      unsupportedFile: 'Choisissez un fichier .epub.',
      unavailable: 'L’éditeur n’a pas pu s’ouvrir ici. Ouvrez Readahead Web, ajoutez le fichier et choisissez de le modifier.',
    },
    pdfTools: {
      title: 'Outils PDF',
      description: '103 outils pour un ou plusieurs PDF : fusionner, diviser, compresser, modifier le texte, signer, rogner, caviarder et lire des scans.',
      heading: 'Outils PDF',
      shortLabel: 'Outils PDF',
      uploadBtn: 'Choisir un PDF',
      sampleBtn: 'Essayer un PDF',
      dropTitle: 'Déposez un PDF n’importe où pour l’ouvrir',
      dropHint: 'Il s’ouvre dans votre navigateur et n’est pas envoyé.',
      emptyTitle: 'Ouvrez un PDF',
      emptyBody: 'Déposez-le ici ou choisissez-en un. Il s’ouvre dans votre navigateur et n’est pas envoyé.',
      unsupportedFile: 'Veuillez choisir un fichier .pdf.',
    },
    common: {
      failed: 'Impossible de lancer cet outil dans votre navigateur.',
      fileAdded: 'Ajouté à l’espace local',
      outputReady: 'Prêt',
      downloadBtn: 'Télécharger',
      readBtn: 'Lire dans Readahead',
      translateBtn: 'Traduire l’EPUB',
      filesEmpty: 'Aucun fichier local pour le moment. Choisissez ou convertissez un livre pour le télécharger, le traduire ou le lire ici.',
      filesTitle: 'Fichiers locaux du navigateur',
      clearFilesBtn: 'Tout effacer',
      deleteFileBtn: 'Supprimer',
      settingsTitle: 'Réglages',
      closeBtn: 'Fermer',
      sampleLoading: 'Préparation du livre d’exemple…',
      sampleReady: 'Livre d’exemple ouvert',
      tryPdfToolCta: 'Essayer PDF vers EPUB en ligne',
      allToolsLink: 'Voir tous les outils open source dans le navigateur →',
      reader: {
        backToTool: 'Retour à l’outil',
        downloadFile: 'Télécharger',
        translateBook: 'Traduire',
        openFullApp: 'Ouvrir dans Readahead complet',
        loadingBook: 'Ouverture dans Readahead…',
        dropHint: 'Téléchargez le fichier ci-dessus et déposez-le dans Readahead pour l’ouvrir.',
      },
    },
  },
}
