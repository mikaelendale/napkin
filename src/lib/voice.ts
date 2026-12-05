// "Change it" by voice, browser side: record from the mic until the user taps again, turn it into 16 kHz mono WAV
// (Gemini doesn't take Chrome's audio/webm), and ask /api/transcribe for the words.
import { encodeWav, mixDown, resample, rms } from './wav'

const TARGET_RATE = 16_000
/** A safety cap: a recording left running stops (and sends) after this long. */
const MAX_MS = 90_000

/** A plain message the UI can show as is. */
export class VoiceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VoiceError'
  }
}

export type Recording = {
  /** Stop now and get the audio. */
  stop(): Promise<Blob>
  /** Resolves with the audio once recording ends: by stop(), or at the safety cap. */
  done: Promise<Blob>
  /** Throw the recording away. */
  cancel(): void
}

export function voiceSupported(): boolean {
  return typeof window !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined'
}

/** Start recording. It runs until stop(), never on a pause (that cut people off mid-sentence), up to MAX_MS. */
export async function startRecording(opts: { onLevel?: (level: number) => void } = {}): Promise<Recording> {
  if (!voiceSupported()) throw new VoiceError("This browser can't record audio. Type the change instead.")
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  } catch (err) {
    const name = (err as { name?: string })?.name
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new VoiceError("Napkin can't use the microphone. Allow it in the browser, or type the change.")
    }
    if (name === 'NotFoundError') throw new VoiceError('No microphone found. Type the change instead.')
    throw new VoiceError("Couldn't start the microphone. Type the change instead.")
  }

  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)

  // Level meter for the UI.
  const ctx = new AudioContext()
  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 2048
  source.connect(analyser)
  const block = new Float32Array(analyser.fftSize)
  const t0 = performance.now()
  let raf = 0
  let cancelled = false

  const cleanup = () => {
    cancelAnimationFrame(raf)
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close().catch(() => {})
  }

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      cleanup()
      if (cancelled) reject(new VoiceError('Recording cancelled.'))
      else resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }))
    }
    recorder.onerror = () => {
      cleanup()
      reject(new VoiceError('The recording failed. Type the change instead.'))
    }
  })
  done.catch(() => {}) // callers may only use stop(); don't leak an unhandled rejection on cancel

  const tick = () => {
    analyser.getFloatTimeDomainData(block)
    const level = rms(block)
    opts.onLevel?.(level)
    if (recorder.state === 'recording' && performance.now() - t0 >= MAX_MS) recorder.stop()
    else if (recorder.state === 'recording') raf = requestAnimationFrame(tick)
  }

  recorder.start(250)
  raf = requestAnimationFrame(tick)

  return {
    done,
    stop() {
      if (recorder.state === 'recording') recorder.stop()
      return done
    },
    cancel() {
      cancelled = true
      if (recorder.state === 'recording') recorder.stop()
      else cleanup()
    },
  }
}

/** Any recorded audio -> "data:audio/wav;base64,..." at 16 kHz mono. */
export async function toWavDataUrl(audio: Blob): Promise<string> {
  const ctx = new AudioContext()
  try {
    const decoded = await ctx.decodeAudioData(await audio.arrayBuffer())
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i))
    const samples = resample(mixDown(channels), decoded.sampleRate, TARGET_RATE)
    const wav = new Blob([encodeWav(samples, TARGET_RATE)], { type: 'audio/wav' })
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(r.result as string)
      r.onerror = () => reject(new VoiceError("Couldn't read the recording. Try again."))
      r.readAsDataURL(wav)
    })
  } catch (err) {
    if (err instanceof VoiceError) throw err
    throw new VoiceError("Couldn't hear anything. Try again, closer to the mic.")
  } finally {
    void ctx.close().catch(() => {})
  }
}

/** Send the recording to Gemini and get the words back. */
export async function transcribe(audio: Blob, signal?: AbortSignal): Promise<string> {
  const wav = await toWavDataUrl(audio)
  let res: Response
  try {
    res = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ audio: wav }),
      signal,
    })
  } catch {
    throw new VoiceError("Can't reach the server. Type the change instead.")
  }
  const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string }
  if (!res.ok) throw new VoiceError(body.error ?? "Couldn't transcribe that. Try again, or type the change.")
  const text = (body.text ?? '').trim()
  if (!text) throw new VoiceError("Didn't catch that. Try again, or type the change.")
  return text
}
