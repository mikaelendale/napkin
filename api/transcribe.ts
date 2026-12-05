// POST /api/transcribe  body: { audio: "data:audio/wav;base64,..." }  ->  { text } or { error } (one plain sentence).
// "Change it" by voice: the browser records the request, we ask Gemini for the words, the app runs them as a typed change.
import { GoogleGenAI } from '@google/genai'
import { parseAudioDataUrl } from '../src/lib/wav.js'
import { classifyError, geminiKeys } from '../designers/shared.js'

export const maxDuration = 30

/** Gemini's audio types (ai.google.dev "Audio understanding"). The browser sends WAV, so this is a guard, not a menu. */
const ACCEPTED = /^audio\/(wav|x-wav|wave|mp3|mpeg|aiff|aac|ogg|flac)$/
/** About 60 s of 16 kHz mono WAV; a change request is a sentence. */
const MAX_BASE64 = 2_600_000
// Concrete id: the v1 API has no "-latest" aliases, and gemini-3.5-transcribe isn't served on generateContent.
const MODEL = process.env.TRANSCRIBE_MODEL ?? 'gemini-3.5-flash-lite'
const DEADLINE_MS = 20_000

const PROMPT = `Transcribe this short spoken request. Someone is asking to change a light-up badge design (lights, colours, buttons, switches).
Return only the words they said, as one plain sentence, with no quotes, labels or notes.
If you can't hear any words, return an empty string.`

const clients = new Map<string, GoogleGenAI>()
function ai(apiKey: string): GoogleGenAI {
  let c = clients.get(apiKey)
  if (!c) {
    c = new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } })
    clients.set(apiKey, c)
  }
  return c
}

const fail = (error: string, status: number) => Response.json({ error }, { status })

/** Trim quotes and labels a model sometimes adds anyway ("Transcript: ..."). */
export function cleanTranscript(raw: string): string {
  return raw
    .trim()
    .replace(/^(transcript(ion)?|text)\s*:\s*/i, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function transcribe(apiKey: string, mimeType: string, data: string, signal: AbortSignal): Promise<string> {
  const res = await ai(apiKey).models.generateContent({
    model: MODEL,
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data } }, { text: PROMPT }] }],
    config: { temperature: 0, abortSignal: signal },
  })
  return cleanTranscript(res.text ?? '')
}

export async function POST(request: Request): Promise<Response> {
  let body: { audio?: unknown }
  try {
    body = (await request.json()) as { audio?: unknown }
  } catch {
    return fail('Send JSON: { audio: "data:audio/wav;base64,..." }.', 400)
  }
  const audio = typeof body.audio === 'string' ? parseAudioDataUrl(body.audio) : undefined
  if (!audio) return fail("That recording couldn't be read. Try again.", 400)
  if (!ACCEPTED.test(audio.mimeType)) return fail("That recording format isn't supported. Try again.", 415)
  if (audio.base64.length > MAX_BASE64) return fail('That recording is too long. Say the change in one sentence.', 413)

  let keys: string[]
  try {
    keys = geminiKeys()
  } catch {
    return fail('The Gemini key is missing on the server.', 500)
  }

  const deadline = AbortSignal.timeout(DEADLINE_MS)
  let lastErr: unknown
  // One retry for a busy Gemini (429 / 5xx), on the backup key if there is one.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await transcribe(keys[Math.min(attempt, keys.length - 1)], audio.mimeType, audio.base64, deadline)
      return Response.json({ text })
    } catch (err) {
      lastErr = err
      if (classifyError(err) !== 'busy' || deadline.aborted) break
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
  const kind = classifyError(lastErr)
  console.error('[api/transcribe]', kind, lastErr)
  if (kind === 'busy') return fail('Gemini is busy. Try again in a few seconds.', 503)
  if (kind === 'timeout') return fail('Transcribing took too long. Try again, or type the change.', 504)
  if (kind === 'auth') return fail('Gemini rejected the key.', 500)
  return fail("Couldn't transcribe that. Try again, or type the change.", 502)
}
