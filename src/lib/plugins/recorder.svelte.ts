import { withLength } from './webm'

/**
 * The microphone, for plugins that may use it (`microphone` in calls.ts). A plugin's page has no origin, so a browser
 * never gives it one: the app records, and hands over what was recorded. The app also decides when it is on: only while
 * something of the plugin's is on screen (plugins.svelte.ts), with a red dot beside its title (PluginHost.svelte).
 */

/** The plugin that is recording now. */
export const recorder = $state({ plugin: null as string | null })

/** What each format is called, best first. A browser that has none of them records in another. */
const TYPES = {
  opus: ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=opus'],
  aac: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac'],
}
export type Format = keyof typeof TYPES

/** Why there is no recording, for a plugin to say in its own words. */
export type Refusal = 'denied' | 'missing' | 'unavailable'
const WHY: Record<string, Refusal> = { NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'missing', NotReadableError: 'missing' }

interface Recording {
  plugin: string
  media: MediaRecorder
  stream: MediaStream
  chunks: Blob[]
  size: number
  meter: { context: AudioContext; analyser: AnalyserNode; samples: Float32Array<ArrayBuffer> } | null
  /** Recorded up to the last pause, in milliseconds, and when it went on after that. */
  before: number
  since: number | null
  over: boolean
  /** The last of the sound has arrived. */
  whole: Promise<void>
  watch: ReturnType<typeof setInterval>
}
let current: Recording | null = null
let asking = false

const lasted = (r: Recording) => r.before + (r.since === null ? 0 : performance.now() - r.since)

function own(plugin: string): Recording {
  if (current?.plugin !== plugin) throw new Error('Nothing is being recorded')
  return current
}

/** Ask for the microphone and start. `shown`: whether the plugin is still on screen once the reader has agreed. */
export async function startRecording(
  plugin: string,
  opts: { format: Format; bitrate: number; noiseReduction: boolean; most: number },
  shown: () => boolean,
): Promise<{ type: string } | { refused: Refusal }> {
  if (asking || recorder.plugin) throw new Error('Something is being recorded already')
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return { refused: 'unavailable' }
  asking = true
  let stream: MediaStream | undefined
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, autoGainControl: true, noiseSuppression: opts.noiseReduction, echoCancellation: false },
    })
    if (!shown()) throw new Error('It was closed before the recording started')
    const mimeType = [...TYPES[opts.format], ...Object.values(TYPES).flat()].find((type) => MediaRecorder.isTypeSupported(type))
    const media = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: opts.bitrate })
    const r: Recording = {
      plugin, media, stream, chunks: [], size: 0, meter: meterOf(stream), before: 0, since: performance.now(), over: false,
      whole: new Promise((done) => {
        // Also when it ends by itself: the microphone was unplugged, or the system took it away.
        media.onstop = () => (finish(r), done())
      }),
      watch: setInterval(() => lasted(r) >= opts.most * 1000 && finish(r), 100),
    }
    media.ondataavailable = ({ data }) => (r.chunks.push(data), (r.size += data.size))
    media.onerror = () => finish(r)
    media.start(500) // in pieces, so that it is known how large it is getting
    current = r
    recorder.plugin = plugin
    return { type: media.mimeType }
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop())
    const refused = e instanceof DOMException && WHY[e.name]
    if (refused) return { refused }
    throw e
  } finally {
    asking = false
  }
}

function meterOf(stream: MediaStream): Recording['meter'] {
  try {
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    context.createMediaStreamSource(stream).connect(analyser)
    return { context, analyser, samples: new Float32Array(analyser.fftSize) }
  } catch {
    return null // it records without showing how loud it is
  }
}

/** How loud it is now, from 0 to 1: a whisper moves it too, as an ear hears it. */
function levelOf({ meter, since }: Recording): number {
  if (!meter || since === null) return 0
  meter.analyser.getFloatTimeDomainData(meter.samples)
  const power = meter.samples.reduce((sum, v) => sum + v * v, 0) / meter.samples.length
  return Math.min(1, Math.max(0, 1 + (10 * Math.log10(power || 1e-10)) / 55))
}

/** Let go of the microphone. What was recorded stays until the plugin takes it. */
function finish(r: Recording) {
  if (r.over) return
  r.before = lasted(r)
  r.since = null
  r.over = true
  clearInterval(r.watch)
  if (r.media.state !== 'inactive') r.media.stop()
  r.stream.getTracks().forEach((t) => t.stop())
  void r.meter?.context.close()
  if (current === r) recorder.plugin = null
}

export function recordingNow(plugin: string) {
  const r = own(plugin)
  return { seconds: lasted(r) / 1000, size: r.size, level: levelOf(r), over: r.over }
}

export function pauseRecording(plugin: string, on: boolean) {
  const r = own(plugin)
  if (r.over || on === (r.since === null)) return
  if (on) {
    r.before = lasted(r)
    r.since = null
    r.media.pause()
  } else {
    r.since = performance.now()
    r.media.resume()
  }
}

/** End it, if it has not ended by itself, and give what was recorded: once. */
export async function takeRecording(plugin: string) {
  const r = own(plugin)
  finish(r)
  await r.whole
  if (current === r) current = null
  const type = r.media.mimeType
  const seconds = r.before / 1000
  return { bytes: withLength(new Uint8Array(await new Blob(r.chunks).arrayBuffer()), seconds), type, seconds }
}

/** The plugin is no longer on screen: it does not listen on, but may still take what there is. */
export function endRecording() {
  if (current) finish(current)
}

/** Throw it away, if this plugin has one. */
export function dropRecording(plugin: string) {
  if (current?.plugin !== plugin) return
  finish(current)
  current = null
}
