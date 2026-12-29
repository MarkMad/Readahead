// The pages about PDF Tools: /tools/pdf-tools/ with all of its tools, and one page for each tool that people look for by
// its name (/tools/pdf-tools/merge-pdf/). Each opens the real plugin at that tool. `id` is the tool's in the plugin
// (tools/list.js in ReadaheadPluginStore). What is said here has to be true of the plugin: look there before changing it.
import type { Lang } from './site'
import type { SeoFaq, ToolSeoContent } from './toolLanguages'
import en from './pdfTools.en'
import ru from './pdfTools.ru'
import ro from './pdfTools.ro'
import fr from './pdfTools.fr'

export const PDF_TOOLS = [
  { slug: 'merge-pdf', id: 'merge' },
  { slug: 'split-pdf', id: 'splitAt' },
  { slug: 'compress-pdf', id: 'compress' },
  { slug: 'edit-pdf', id: 'editText' },
  { slug: 'sign-pdf', id: 'sign' },
  { slug: 'ocr-pdf', id: 'ocr' },
  { slug: 'crop-pdf', id: 'crop' },
  { slug: 'rotate-pdf', id: 'rotate' },
  { slug: 'delete-pdf-pages', id: 'remove' },
  { slug: 'add-page-numbers', id: 'numbers' },
  { slug: 'watermark-pdf', id: 'watermark' },
  { slug: 'redact-pdf', id: 'redact' },
  { slug: 'protect-pdf', id: 'protect' },
  { slug: 'unlock-pdf', id: 'unlock' },
  { slug: 'jpg-to-pdf', id: 'fromPictures', makes: true },
  { slug: 'pdf-to-text', id: 'toText' },
] as const satisfies readonly { slug: string; id: string; makes?: boolean }[]
export type PdfTool = (typeof PDF_TOOLS)[number]
export type PdfToolSlug = PdfTool['slug']

export const PDF_TOOL_PAGES = PDF_TOOLS.map((t) => `tools/pdf-tools/${t.slug}`)

/** What a page says that the others do not. */
export interface PdfToolWords {
  /** In the list of tools. */
  name: string
  h1: string
  title: string
  description: string
  lead: string
  /** What is done between opening the PDF and saving it. */
  step: [title: string, text: string]
  facts: [title: string, text: string][]
  faqs: [q: string, a: string][]
}
/** What every page says, and the page with all the tools. */
export interface PdfToolsWords {
  tools: Record<PdfToolSlug, PdfToolWords>
  all: Omit<PdfToolWords, 'name'>
  listTitle: string
  listSub: string
  allLabel: string
  eyebrow: string
  howTo: (name: string) => string
  open: [title: string, text: string]
  save: [title: string, text: string]
  factsTitle: string
  fact: [title: string, text: string]
  faqTitle: string
  faq: [q: string, a: string]
  cross: { title: string; text: string; cta: string }
  cta: { title: string; body: string }
  parent: string
}

const WORDS: Record<Lang, PdfToolsWords> = { en, ru, ro, fr }
export const pdfToolsWords = (lang: Lang) => WORDS[lang]

type Shared = Pick<ToolSeoContent, 'crossToolLabel' | 'ctaWeb' | 'ctaDownload' | 'breadcrumbHome' | 'breadcrumbTools'>

export function buildPdfToolsSeo(lang: Lang, tool: PdfTool | undefined, shared: Shared): ToolSeoContent {
  const w = WORDS[lang]
  const it = tool ? w.tools[tool.slug] : w.all
  const faqs: SeoFaq[] = [...it.faqs, w.faq].map(([q, a]) => ({ q, a }))
  const said = ([title, text]: [string, string]) => ({ title, text })
  return {
    title: it.title, description: it.description, h1: it.h1, lead: it.lead, eyebrow: w.eyebrow,
    howToTitle: w.howTo(tool ? w.tools[tool.slug].name : w.parent),
    // Pictures to PDF begins with nothing to open.
    steps: (tool && 'makes' in tool ? [it.step, w.save] : [w.open, it.step, w.save]).map(said),
    featuresTitle: w.factsTitle,
    features: [...it.facts, w.fact].map(said),
    languagesTitle: w.listTitle, languagesSub: w.listSub, allLanguagesLabel: w.allLabel,
    faqTitle: w.faqTitle, faqs,
    crossToolTitle: w.cross.title, crossToolText: w.cross.text, crossToolCta: w.cross.cta,
    ctaTitle: w.cta.title, ctaBody: w.cta.body,
    crossToolLabel: shared.crossToolLabel, ctaWeb: shared.ctaWeb, ctaDownload: shared.ctaDownload,
    breadcrumbHome: shared.breadcrumbHome, breadcrumbTools: shared.breadcrumbTools,
    breadcrumbParent: tool ? w.parent : undefined,
    breadcrumbCurrent: tool ? w.tools[tool.slug].name : w.parent,
  }
}
