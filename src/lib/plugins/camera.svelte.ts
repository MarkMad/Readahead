/**
 * The camera, for plugins that may use it (`camera` in calls.ts). As with the microphone, the app has it and not the plugin.
 * What it sees is shown behind the plugin's own page (Viewfinder.svelte), which is see-through meanwhile and has the whole
 * window: so the plugin has the buttons, and can draw over the picture. It is on no longer than something of the plugin's
 * is on screen (plugins.svelte.ts), and the app shows a red dot as long as it is.
 */

import { tick } from 'svelte'

/** Upright, and at most MOST_PIXELS high or wide, as a JPEG. */
export interface Photo {
  bytes: Uint8Array
  width: number
  height: number
}

/** Why there is no camera, for a plugin to say in its own words. */
export type Refusal = 'denied' | 'missing' | 'unavailable'
const WHY: Record<string, Refusal> = { NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'missing', OverconstrainedError: 'missing', NotReadableError: 'missing' }

const MOST_PIXELS = 3200
/** A film this high or wide is sharp enough for a photo: about 300 dots to an inch, on a page of a book. */
const SHARP = 2000
/** A photo is the sharpest of a few pictures out of the film, so far apart: a hand shakes. */
const PICTURES = 3
const APART_MS = 60
/** A photo of the camera's own that takes longer than this is not coming. */
const STILL_MS = 4000
/** The camera the reader changed to. */
const CHOSEN = 'rh.camera'

/** Where on the plugin's page the picture is, in pixels. */
export interface Place {
  left: number
  top: number
  width: number
  height: number
}
/** What a plugin is told about the camera it has: the size of what it sees, and what it can do. */
export interface About {
  width: number
  height: number
  hasLight: boolean
  others: boolean
  /** The edges of the window that belong to the system, in pixels. */
  edges: { top: number; right: number; bottom: number; left: number }
}
interface Open {
  plugin: string
  stream: MediaStream
  place: Place | null
}
/** Who the camera is open for. */
export const camera = $state({ on: null as Open | null })

/** What shows the film (Viewfinder.svelte). */
let film: HTMLVideoElement | null = null
export const useFilm = (video: HTMLVideoElement | null) => (film = video)
/** Told when the camera is closed. */
let onEnd: (() => void) | null = null
let asking = false
/** Some cameras cannot take a photo of their own. */
let noStills = false
let taking = false
/** Photos that are on their way. */
let coming = 0

async function streamOf(deviceId: string | null): Promise<MediaStream> {
  const size = { width: { ideal: 2560 }, height: { ideal: 1920 } }
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { ...size, deviceId: { exact: deviceId } } : { ...size, facingMode: { ideal: 'environment' } } })
  } catch (e) {
    // The one chosen before is no longer there.
    if (deviceId && e instanceof DOMException && WHY[e.name] === 'missing') return streamOf(null)
    throw e
  }
}
const cameras = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
const trackOf = (now: Open) => now.stream.getVideoTracks()[0]!

/** Show another film, and wait until there is something in it. */
async function show(plugin: string, stream: MediaStream, place: Place | null): Promise<About> {
  const now: Open = { plugin, stream, place }
  camera.on = now
  // It was unplugged, or the system took it away.
  trackOf(now).addEventListener('ended', () => camera.on?.stream === stream && closeCamera())
  await tick()
  const video = film
  if (!video) throw new Error('There is nothing to show the camera in')
  if (video.readyState < 2) await new Promise((done) => (video.addEventListener('loadeddata', done, { once: true }), setTimeout(done, 5000)))
  // TypeScript does not know the light.
  const can = trackOf(now).getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined
  if (import.meta.env.DEV) console.info(`The camera gives ${video.videoWidth}x${video.videoHeight}, and up to ${can?.width?.max}x${can?.height?.max}`)
  const style = getComputedStyle(video.parentElement!)
  const edge = (side: string) => parseFloat(style.getPropertyValue(`padding-${side}`)) || 0
  return {
    width: video.videoWidth,
    height: video.videoHeight,
    hasLight: !!can?.torch,
    others: (await cameras().catch(() => [])).length > 1,
    edges: { top: edge('top'), right: edge('right'), bottom: edge('bottom'), left: edge('left') },
  }
}

/**
 * Ask for the camera and open it. `shown`: whether the plugin is still on screen once the reader has agreed. `ended` is
 * called when it closes, whoever closed it.
 */
export async function openCamera(plugin: string, shown: () => boolean, ended: () => void): Promise<About | { refused: Refusal }> {
  if (asking || camera.on) throw new Error('The camera is open already')
  if (!navigator.mediaDevices?.getUserMedia) return { refused: 'unavailable' }
  asking = true
  try {
    const stream = await streamOf(localStorage.getItem(CHOSEN))
    if (!shown()) {
      stream.getTracks().forEach((t) => t.stop())
      throw new Error('It was closed before the camera opened')
    }
    onEnd = ended
    return await show(plugin, stream, null)
  } catch (e) {
    const refused = e instanceof DOMException && WHY[e.name]
    if (refused) return { refused }
    throw e
  } finally {
    asking = false
  }
}

/** The camera, if it is this plugin's. */
function mine(plugin: string): Open {
  if (camera.on?.plugin !== plugin) throw new Error('The camera is not open')
  return camera.on
}
export function placeCamera(plugin: string, place: Place) {
  mine(plugin).place = place
}

/** Change to the next camera there is. */
export async function otherCamera(plugin: string): Promise<About> {
  const now = mine(plugin)
  const all = await cameras()
  const at = all.findIndex((d) => d.deviceId === trackOf(now).getSettings().deviceId)
  const next = all[(at + 1) % all.length]
  // A phone has only one open at a time.
  now.stream.getTracks().forEach((t) => t.stop())
  try {
    const stream = await streamOf(next?.deviceId ?? null)
    if (!camera.on) {
      stream.getTracks().forEach((t) => t.stop())
      throw new Error('The camera was closed')
    }
    if (next) localStorage.setItem(CHOSEN, next.deviceId)
    return await show(plugin, stream, now.place)
  } catch (e) {
    closeCamera()
    throw e
  }
}

export async function lightCamera(plugin: string, on: boolean): Promise<void> {
  await trackOf(mine(plugin)).applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
}

/** What the camera sees now, at most `most` pixels high or wide. */
export async function glanceCamera(plugin: string, most: number): Promise<ImageBitmap | null> {
  mine(plugin)
  const video = film
  if (!video?.videoWidth || video.readyState < 2) return null
  const by = Math.min(1, most / Math.max(video.videoWidth, video.videoHeight))
  return createImageBitmap(video, { resizeWidth: Math.round(video.videoWidth * by), resizeHeight: Math.round(video.videoHeight * by), resizeQuality: 'medium' })
}

function drawn(from: ImageBitmap | HTMLVideoElement, width: number, height: number, into = document.createElement('canvas')) {
  const by = Math.min(1, MOST_PIXELS / Math.max(width, height))
  into.width = Math.round(width * by)
  into.height = Math.round(height * by)
  const context = into.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(from, 0, 0, into.width, into.height)
  return into
}

/** How much light and dark change from one pixel to the next in the middle of a picture. */
function sharpnessOf(canvas: HTMLCanvasElement, small: HTMLCanvasElement) {
  const size = 320
  small.width = small.height = size
  const context = small.getContext('2d', { willReadFrequently: true })!
  context.drawImage(canvas, (canvas.width - size) / 2, (canvas.height - size) / 2, size, size, 0, 0, size, size)
  const { data } = context.getImageData(0, 0, size, size)
  let sum = 0
  for (let y = 1; y < size - 1; y += 2)
    for (let x = 1; x < size - 1; x++) {
      const i = (y * size + x) * 4 + 1
      sum += Math.abs(4 * data[i]! - data[i - 4]! - data[i + 4]! - data[i - size * 4]! - data[i + size * 4]!)
    }
  return sum
}

/** The sharpest of the next pictures in the film. The first of them is of this very moment. */
async function pictureOf(video: HTMLVideoElement, pictures: number): Promise<HTMLCanvasElement> {
  let best = drawn(video, video.videoWidth, video.videoHeight)
  if (pictures < 2) return best
  let spare: HTMLCanvasElement | undefined
  const small = document.createElement('canvas')
  let most = sharpnessOf(best, small)
  for (let i = 1; i < pictures; i++) {
    await new Promise((done) => setTimeout(done, APART_MS))
    if (!camera.on || !video.videoWidth) break
    const next = drawn(video, video.videoWidth, video.videoHeight, spare)
    const sharp = sharpnessOf(next, small)
    // A little sharper is not worth that it is of a later moment.
    if (sharp > most * 1.08) [best, spare, most] = [next, best, sharp]
    else spare = next
  }
  return best
}

/** A photo of the camera's own. */
async function still(track: MediaStreamTrack): Promise<ImageBitmap | null> {
  const Capture = (globalThis as { ImageCapture?: new (track: MediaStreamTrack) => { takePhoto(): Promise<Blob> } }).ImageCapture
  if (noStills || taking || !Capture) return null
  let slow: ReturnType<typeof setTimeout> | undefined
  taking = true
  try {
    const late = new Promise<never>((_, fail) => (slow = setTimeout(() => fail(new Error('It took too long')), STILL_MS)))
    return await createImageBitmap(await Promise.race([new Capture(track).takePhoto(), late]))
  } catch (e) {
    // Closed meanwhile, it could not.
    if (track.readyState === 'live') {
      console.warn('The camera gives no photos of its own:', e)
      noStills = true
    }
    return null
  } finally {
    taking = false
    clearTimeout(slow)
  }
}

/** Take a photo of what the camera sees now. More can be asked for before the last one is there. */
export async function photoCamera(plugin: string): Promise<Photo> {
  const now = mine(plugin)
  const video = film
  if (!video?.videoWidth) throw new Error('The camera sees nothing yet')
  const isSharp = Math.max(video.videoWidth, video.videoHeight) >= SHARP
  coming++
  try {
    // A film that is not sharp enough is only for when the camera gives nothing better. One quickly after another is a
    // single picture: they are large, and the reader is not to wait.
    const [own, picture] = await Promise.all([isSharp ? null : still(trackOf(now)), pictureOf(video, coming > 1 ? 1 : PICTURES)])
    const canvas = own && own.width * own.height > picture.width * picture.height ? drawn(own, own.width, own.height) : picture
    own?.close()
    const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
    if (!file) throw new Error('The photo could not be made')
    return { bytes: new Uint8Array(await file.arrayBuffer()), width: canvas.width, height: canvas.height }
  } finally {
    coming--
  }
}

/** Let go of the camera. Photos that were asked for still come. */
export function closeCamera() {
  const was = camera.on
  camera.on = null
  was?.stream.getTracks().forEach((t) => t.stop())
  const ended = onEnd
  onEnd = null
  if (was) ended?.()
}
