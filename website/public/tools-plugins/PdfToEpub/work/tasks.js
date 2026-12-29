// All that takes long with a PDF: to read it, to draw it, to read scans, and to make pictures of its parts. It is done on
// a thread of its own (thread.js), or in the page where there can be none (open.js).

import { pictureOf, picturesOf } from '../book/images.js'
import { buildPdf } from '../book/pdf.js'
import { readerIn } from '../ocr/reader.js'
import { readScan, tiltOf } from '../ocr/scan.js'
import { lookAt, outlineOf, readPage } from '../read/page.js'
import { openPdf } from '../read/pdf.js'

/**
 * Each task gets things that can be sent to another thread, and gives back such a thing, or a canvas. The last thing it
 * gets is { progress, stopped }: `progress` is told how much is done, and `stopped` says whether to give up.
 */
export async function tasksFor(bytes, how) {
  const pdf = await openPdf(bytes, how)
  const { info = {} } = (await pdf.file.getMetadata().catch(() => null)) ?? {}
  return {
    about: { pages: pdf.pages, title: String(info.Title ?? '').trim(), author: String(info.Author ?? '').trim(), language: String(info.Language ?? '') },
    tasks: {
      outline: () => outlineOf(pdf),
      /** The size of a page as it is seen, in points. */
      async view(number, turn) {
        const { width, height } = await pdf.view(number, turn)
        return { width, height }
      },
      /** What is on a page (read/page.js), and only the small picture of it. */
      page: (number, turn) => readPage(pdf, number, turn),
      small: async (number, turn) => (await lookAt(pdf, number, turn)).small,
      /** See `draw` in read/pdf.js. */
      draw: (number, held) => pdf.draw(number, held),
      /** Load what reads a language (ocr/languages.js), so that it is known whether that works. */
      learn: async (language) => void (await readerIn(language)),
      tilt: (number, turn) => tiltOf(pdf, number, turn),
      /** Read a page as ocr/scan.js does. Without a `language` only its pictures and lines are found. */
      scan: async (number, { language, ...held }, told) => readScan(pdf, number, { ...held, ...(language && (await readerIn(language))), ...told }),
      /** See book/images.js. */
      picture: (number, held, box, size) => pictureOf(pdf, number, held, box, size),
      pictures: (wanted, quality, told) => picturesOf(pdf, wanted, quality, told),
      /** See book/pdf.js. */
      pdf: (plan, about, told) => buildPdf(pdf, { ...plan, about }, told),
    },
    close: () => pdf.close(),
  }
}
