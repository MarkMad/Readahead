// Book cover helper with a clothbound typographic fallback when a book has no cover image.

const hueOf = (title) => [...String(title || 'Book')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
const coverCache = new Map()

export function faceOf({ el }, book) {
  const author = String(book.author ?? '').trim()
  return el(
    'span',
    { class: 'bt-face' },
    el(
      'span',
      { class: 'bt-drawn', style: `--h: ${hueOf(book.title)}` },
      el(
        'span',
        { class: 'bt-drawn-frame' },
        el('span', { class: 'bt-drawn-title' }, book.title),
        author ? el('span', { class: 'bt-drawn-rule', 'aria-hidden': 'true' }) : null,
        author ? el('span', { class: 'bt-drawn-author' }, author) : null,
      ),
    ),
  )
}

export async function showCover(api, face, id) {
  try {
    if (!coverCache.has(id)) {
      const blob = await api.library.cover(id)
      if (!blob) return
      coverCache.set(id, URL.createObjectURL(blob))
    }
    const img = api.el('img', { src: coverCache.get(id), alt: '' })
    await img.decode()
    face.append(img)
  } catch {
    // Keep the generated cover when unavailable.
  }
}
