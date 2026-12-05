import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { cleanTranscript, POST } from '../api/transcribe.js'
import { encodeWav, mixDown, parseAudioDataUrl, resample, rms, silenceTracker } from '../src/lib/wav.js'

test('encodeWav writes a 16-bit mono PCM header and clamps samples', () => {
  const wav = encodeWav(Float32Array.from([0, 1, -1, 2, -2, 0.5]), 16000)
  const v = new DataView(wav)
  const tag = (o: number) => String.fromCharCode(...new Uint8Array(wav, o, 4))
  assert.equal(tag(0), 'RIFF')
  assert.equal(tag(8), 'WAVE')
  assert.equal(tag(12), 'fmt ')
  assert.equal(tag(36), 'data')
  assert.equal(wav.byteLength, 44 + 6 * 2)
  assert.equal(v.getUint32(4, true), 36 + 12)
  assert.equal(v.getUint16(20, true), 1, 'PCM')
  assert.equal(v.getUint16(22, true), 1, 'mono')
  assert.equal(v.getUint32(24, true), 16000)
  assert.equal(v.getUint32(28, true), 32000, 'byte rate')
  assert.equal(v.getUint16(34, true), 16)
  assert.equal(v.getUint32(40, true), 12)
  const s = (i: number) => v.getInt16(44 + i * 2, true)
  assert.deepEqual([s(0), s(1), s(2), s(3), s(4)], [0, 32767, -32768, 32767, -32768])
  assert.equal(s(5), Math.round(0.5 * 32767))
})

test('the test clip in samples/voice is a WAV the encoder can match', () => {
  const buf = readFileSync(new URL('../samples/voice/make-eyes-green.wav', import.meta.url))
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF')
  assert.equal(buf.readUInt16LE(22), 1, 'mono')
  assert.ok(buf.byteLength > 44 + 16000, 'at least half a second of audio')
})

test('mixDown averages channels; one channel passes through', () => {
  const a = Float32Array.from([1, 0, -1])
  const b = Float32Array.from([0, 1, 1])
  assert.deepEqual([...mixDown([a, b])], [0.5, 0.5, 0])
  assert.equal(mixDown([a]), a)
})

test('resample keeps duration and shape', () => {
  const ramp = Float32Array.from({ length: 48000 }, (_, i) => i / 48000)
  const out = resample(ramp, 48000, 16000)
  assert.equal(out.length, 16000)
  assert.ok(Math.abs(out[8000] - 0.5) < 0.001)
  assert.equal(resample(ramp, 16000, 16000), ramp)
})

test('rms of silence is 0 and of a full-scale square wave is 1', () => {
  assert.equal(rms(new Float32Array(100)), 0)
  assert.equal(rms(Float32Array.from({ length: 100 }, (_, i) => (i % 2 ? 1 : -1))), 1)
  assert.equal(rms(new Float32Array(0)), 0)
})

test('silenceTracker waits for speech, then stops after the quiet gap', () => {
  const stop = silenceTracker({ threshold: 0.1, silenceMs: 1500, maxMs: 10_000 })
  assert.equal(stop(0, 0), false, 'quiet before speech never stops it')
  assert.equal(stop(0, 3000), false)
  assert.equal(stop(0.5, 3100), false, 'speech')
  assert.equal(stop(0, 3200), false, 'quiet starts')
  assert.equal(stop(0, 4600), false, '1.4 s of quiet')
  assert.equal(stop(0.5, 4650), false, 'speech again resets the gap')
  assert.equal(stop(0, 5000), false)
  assert.equal(stop(0, 6501), true, '1.5 s of quiet after speech')
})

test('silenceTracker always stops at maxMs', () => {
  const stop = silenceTracker({ maxMs: 2000 })
  assert.equal(stop(0, 100), false)
  assert.equal(stop(0, 2100), true)
})

test('parseAudioDataUrl takes audio data URLs only', () => {
  assert.deepEqual(parseAudioDataUrl('data:audio/wav;base64,UklGRg=='), { mimeType: 'audio/wav', base64: 'UklGRg==' })
  assert.deepEqual(parseAudioDataUrl('data:audio/webm;codecs=opus;base64,AAAA'), { mimeType: 'audio/webm', base64: 'AAAA' })
  assert.equal(parseAudioDataUrl('data:image/png;base64,AAAA'), undefined)
  assert.equal(parseAudioDataUrl('hello'), undefined)
})

test('cleanTranscript strips labels and quotes', () => {
  assert.equal(cleanTranscript('  "Make the eyes green."  '), 'Make the eyes green.')
  assert.equal(cleanTranscript('Transcript: make the eyes   green'), 'make the eyes green')
  assert.equal(cleanTranscript('“make the nose a switch”'), 'make the nose a switch')
  assert.equal(cleanTranscript(''), '')
})

test('POST /api/transcribe rejects bad input with one plain sentence, before calling Gemini', async () => {
  const post = (body: unknown) =>
    POST(new Request('http://x/api/transcribe', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))
  const notJson = await post('nope')
  assert.equal(notJson.status, 400)
  const noAudio = await post({ audio: 'data:image/png;base64,AAAA' })
  assert.equal(noAudio.status, 400)
  assert.match(((await noAudio.json()) as { error: string }).error, /couldn't be read/)
  const webm = await post({ audio: 'data:audio/webm;base64,AAAA' })
  assert.equal(webm.status, 415)
  const huge = await post({ audio: `data:audio/wav;base64,${'A'.repeat(2_700_000)}` })
  assert.equal(huge.status, 413)
})

test('POST /api/transcribe transcribes the sample clip (live)', { skip: process.env.RUN_LIVE !== '1' }, async () => {
  const audio = `data:audio/wav;base64,${readFileSync(new URL('../samples/voice/make-eyes-green.wav', import.meta.url)).toString('base64')}`
  const res = await POST(new Request('http://x/api/transcribe', { method: 'POST', body: JSON.stringify({ audio }) }))
  assert.equal(res.status, 200)
  assert.match(((await res.json()) as { text: string }).text, /eyes green/i)
})
