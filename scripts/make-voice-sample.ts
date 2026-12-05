// Makes samples/voice/<name>.wav: a spoken change request from Gemini TTS, for testing "Change it" by voice.
// Run: pnpm exec tsx --env-file=.env.local scripts/make-voice-sample.ts ["make the eyes green"] [name]
// (the checked-in clip is samples/voice/make-eyes-green.wav; Chrome can play it as a fake mic with
//  --use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<path>%noloop)
import { writeFileSync } from 'node:fs'
import { GoogleGenAI } from '@google/genai'
import { encodeWav } from '../src/lib/wav.js'

const text = process.argv[2] ?? 'make the eyes green'
const name = process.argv[3] ?? text.toLowerCase().replace(/^make the /, 'make-').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const model = process.env.TTS_MODEL ?? 'gemini-3.8-flash-tts'

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY, httpOptions: { apiVersion: 'v1beta' } })
const res = await ai.models.generateContent({
  model,
  contents: [{ role: 'user', parts: [{ text }] }], // just the words: any style hint gets spoken too
  config: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
})
const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)
if (!part?.inlineData?.data) throw new Error(`no audio in response: ${JSON.stringify(res).slice(0, 400)}`)
const { mimeType = '', data } = part.inlineData
const bytes = Buffer.from(data, 'base64')
let wav: Buffer
if (/wav/i.test(mimeType)) wav = bytes
else {
  // audio/L16;codec=pcm;rate=24000: raw 16-bit little-endian PCM, mono
  const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1] ?? 24000)
  const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2))
  const floats = Float32Array.from(pcm, (v) => v / 32768)
  wav = Buffer.from(encodeWav(floats, rate))
}
const out = `samples/voice/${name}.wav`
writeFileSync(out, wav)
console.log(`${out}  ${mimeType}  ${wav.byteLength} bytes  (${model})`)
