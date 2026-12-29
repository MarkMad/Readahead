// Canvases, as a page has them and as a thread does.

const isThread = typeof document === 'undefined'

export function canvasOf(width, height) {
  if (isThread) return new OffscreenCanvas(width, height)
  return Object.assign(document.createElement('canvas'), { width, height })
}

/** A canvas as the bytes of a picture. */
export async function bytesOf(canvas, type, quality) {
  if (canvas.convertToBlob) {
    const blob = await canvas.convertToBlob({ type, quality })
    if (blob.type !== type) throw new Error('The picture could not be made')
    return new Uint8Array(await blob.arrayBuffer())
  }
  // `toBlob` waits until the browser has nothing else to do, a second for every picture: this does not.
  const url = canvas.toDataURL(type, quality)
  if (!url.startsWith(`data:${type}`)) throw new Error('The picture could not be made')
  return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
}
