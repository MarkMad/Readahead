// The covers of books, as the app shows them.

/** The colour of the cover the app makes up for a book that has none: the same one here. */
const hueOf = (title) => [...title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)

/** The pictures seen so far, by book: they are there at once the next time, also while a scan is being read. */
const kept = new Map()

/** A cover with the title on it, until `showCover` puts the picture there. */
export const faceOf = ({ el }, book) => el('span', { class: 'face' }, el('span', { class: 'drawn', style: `--h: ${hueOf(book.title)}` }, el('span', {}, book.title)))

export async function showCover(api, face, id) {
  try {
    if (!kept.has(id)) {
      const picture = await api.library.cover(id)
      if (!picture) return
      kept.set(id, URL.createObjectURL(picture))
    }
    const img = api.el('img', { src: kept.get(id), alt: '' })
    await img.decode()
    face.append(img)
  } catch (e) {
    // The made-up cover stays.
    console.warn('A cover could not be shown:', e)
  }
}
