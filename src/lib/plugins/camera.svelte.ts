/**
 * The camera, for plugins that may take photos (`camera` in calls.ts). As with the microphone, the app has it and not the
 * plugin: it shows what the camera sees over everything else (Viewfinder.svelte), and hands over only the photos the reader
 * takes. It is on while that is open, and no longer than something of the plugin's is on screen (plugins.svelte.ts).
 */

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
/** A photo that takes longer than this is not coming: what is on screen is taken instead. */
const STILL_MS = 5000
/** The camera the reader changed to. */
const CHOSEN = 'rh.camera'

interface Shoot {
  plugin: string
  /** What to take, and how to hold it: the plugin's words. */
  title: string
  hint: string
  /** It closes by itself after so many. */
  most: number
  taken: number
  stream: MediaStream
  /** A small picture of the last one. */
  last: string
  /** There are others to change to. */
  others: boolean
  hasLight: boolean
  light: boolean
}
/** What the camera is open for. */
export const camera = $state({ on: null as Shoot | null, busy: false })

/** Photos the plugin has not asked for yet, and the question it waits with. */
let photos: Photo[] = []
let waiting: ((photo: Photo | null) => void) | null = null
/** Whose they are: they can still be had after the camera is closed. */
let owner = ''
let asking = false
/** Some cameras cannot take a photo of their own: then it is a picture out of the film. */
let noStills = false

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
/** TypeScript does not know the light. */
const canLight = (track: MediaStreamTrack) => !!(track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch

function use(stream: MediaStream) {
  const [track] = stream.getVideoTracks()
  // It was unplugged, or the system took it away.
  track!.addEventListener('ended', () => camera.on?.stream === stream && closeCamera())
  return { stream, hasLight: canLight(track!), light: false }
}

/** Ask for the camera and open it. `shown`: whether the plugin is still on screen once the reader has agreed. */
export async function openCamera(plugin: string, about: { title: string; hint: string; most: number }, shown: () => boolean): Promise<{ refused?: Refusal }> {
  if (asking || camera.on) throw new Error('The camera is open already')
  if (!navigator.mediaDevices?.getUserMedia) return { refused: 'unavailable' }
  asking = true
  try {
    const stream = await streamOf(localStorage.getItem(CHOSEN))
    if (!shown()) {
      stream.getTracks().forEach((t) => t.stop())
      throw new Error('It was closed before the camera opened')
    }
    photos = []
    owner = plugin
    camera.on = { plugin, ...about, taken: 0, last: '', others: false, ...use(stream) }
    void cameras().then((all) => camera.on && (camera.on.others = all.length > 1), () => {})
    return {}
  } catch (e) {
    const refused = e instanceof DOMException && WHY[e.name]
    if (refused) return { refused }
    throw e
  } finally {
    asking = false
  }
}

/** Change to the next camera there is. */
export async function otherCamera() {
  const now = camera.on
  if (!now || camera.busy) return
  camera.busy = true
  try {
    const all = await cameras()
    const at = all.findIndex((d) => d.deviceId === now.stream.getVideoTracks()[0]?.getSettings().deviceId)
    const next = all[(at + 1) % all.length]
    if (!next) return
    // A phone has only one open at a time.
    now.stream.getTracks().forEach((t) => t.stop())
    const stream = await streamOf(next.deviceId)
    if (camera.on !== now) return stream.getTracks().forEach((t) => t.stop())
    Object.assign(now, use(stream))
    localStorage.setItem(CHOSEN, next.deviceId)
  } catch (e) {
    console.warn('The other camera could not be opened:', e)
    closeCamera()
  } finally {
    camera.busy = false
  }
}

export async function setLight(on: boolean) {
  const now = camera.on
  try {
    await now?.stream.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
    if (now) now.light = on
  } catch (e) {
    console.warn('The light could not be changed:', e)
  }
}

/** A photo of the camera's own is sharper than a picture out of its film. */
async function still(track: MediaStreamTrack): Promise<ImageBitmap | null> {
  const Capture = (globalThis as { ImageCapture?: new (track: MediaStreamTrack) => { takePhoto(): Promise<Blob> } }).ImageCapture
  if (noStills || !Capture) return null
  let slow: ReturnType<typeof setTimeout> | undefined
  try {
    const late = new Promise<never>((_, fail) => (slow = setTimeout(() => fail(new Error('It took too long')), STILL_MS)))
    return await createImageBitmap(await Promise.race([new Capture(track).takePhoto(), late]))
  } catch (e) {
    console.warn('The camera gives no photos of its own:', e)
    noStills = true
    return null
  } finally {
    clearTimeout(slow)
  }
}

function drawn(from: ImageBitmap | HTMLVideoElement, width: number, height: number, most: number) {
  const by = Math.min(1, most / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * by)
  canvas.height = Math.round(height * by)
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(from, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** Take a photo of what `video` shows. */
export async function takePhoto(video: HTMLVideoElement) {
  const now = camera.on
  const track = now?.stream.getVideoTracks()[0]
  if (!now || !track || camera.busy || !video.videoWidth) return
  camera.busy = true
  try {
    const own = await still(track)
    const canvas = own ? drawn(own, own.width, own.height, MOST_PIXELS) : drawn(video, video.videoWidth, video.videoHeight, MOST_PIXELS)
    own?.close()
    const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
    if (!file) throw new Error('The photo could not be made')
    const photo = { bytes: new Uint8Array(await file.arrayBuffer()), width: canvas.width, height: canvas.height }
    if (camera.on !== now) return // closed meanwhile: the reader did not want it
    now.last = drawn(video, video.videoWidth, video.videoHeight, 160).toDataURL('image/jpeg', 0.8)
    now.taken++
    if (waiting) waiting(photo)
    else photos.push(photo)
    waiting = null
    if (now.taken >= now.most) closeCamera()
  } finally {
    camera.busy = false
  }
}

/** The next photo, once there is one; null when the camera is closed and there are no more. */
export function nextPhoto(plugin: string): Promise<Photo | null> {
  if (owner !== plugin) throw new Error('The camera is not open')
  if (waiting) throw new Error('The next photo is waited for already')
  const photo = photos.shift()
  if (photo || !camera.on) return Promise.resolve(photo ?? null)
  return new Promise((done) => (waiting = done))
}

/** Let go of the camera. What was taken is still handed over. */
export function closeCamera() {
  camera.on?.stream.getTracks().forEach((t) => t.stop())
  camera.on = null
  waiting?.(null)
  waiting = null
}

/** The plugin has stopped: nobody wants its photos. */
export function dropPhotos(plugin: string) {
  if (owner !== plugin) return
  if (camera.on) closeCamera()
  photos = []
  owner = ''
}
