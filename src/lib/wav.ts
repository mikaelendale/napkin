// Pure audio helpers for "Change it" by voice: WAV encoding, mono mixdown, resampling, silence tracking.
// No browser APIs here, so they run (and are tested) in Node too. The browser side lives in voice.ts.

/** 16-bit PCM mono WAV from samples in [-1, 1]. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  str(0, 'RIFF')
  v.setUint32(4, 36 + samples.length * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true) // fmt chunk size
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 2, true) // byte rate
  v.setUint16(32, 2, true) // block align
  v.setUint16(34, 16, true) // bits per sample
  str(36, 'data')
  v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true)
  }
  return buf
}

/** Average the channels into one. */
export function mixDown(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const n = Math.min(...channels.map((c) => c.length))
  const out = new Float32Array(n)
  for (const c of channels) for (let i = 0; i < n; i++) out[i] += c[i] / channels.length
  return out
}

/** Linear-interpolation resample. Fine for speech going to a transcriber. */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return samples
  const n = Math.max(1, Math.round((samples.length * to) / from))
  const out = new Float32Array(n)
  const ratio = from / to
  for (let i = 0; i < n; i++) {
    const x = i * ratio
    const i0 = Math.floor(x)
    const i1 = Math.min(i0 + 1, samples.length - 1)
    const t = x - i0
    out[i] = samples[Math.min(i0, samples.length - 1)] * (1 - t) + samples[i1] * t
  }
  return out
}

/** Root mean square level of a block, 0 to 1. */
export function rms(block: Float32Array): number {
  let sum = 0
  for (let i = 0; i < block.length; i++) sum += block[i] * block[i]
  return block.length ? Math.sqrt(sum / block.length) : 0
}

/**
 * Stops recording after `silenceMs` of quiet once speech has been heard, or after `maxMs` in any case.
 * Feed it a level and a timestamp per animation frame; it returns true when it's time to stop.
 */
export function silenceTracker({ threshold = 0.02, silenceMs = 1500, maxMs = 10_000 } = {}) {
  let start: number | undefined
  let heard = false
  let quietSince: number | undefined
  return (level: number, now: number): boolean => {
    start ??= now
    if (now - start >= maxMs) return true
    if (level >= threshold) {
      heard = true
      quietSince = undefined
      return false
    }
    if (!heard) return false
    quietSince ??= now
    return now - quietSince >= silenceMs
  }
}

/** "data:audio/wav;base64,AAAA" -> { mimeType, base64 } */
export function parseAudioDataUrl(url: string): { mimeType: string; base64: string } | undefined {
  const m = /^data:(audio\/[\w.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/.exec(url.trim())
  return m ? { mimeType: m[1], base64: m[2] } : undefined
}
