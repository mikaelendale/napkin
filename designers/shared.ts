// Shared by both designers: model id, photo parsing, the user prompt, and plain trace labels.
import type { CheckResult } from '../core/check.js'
import type { DesignEvent, DesignInput } from '../core/designer.js'

export const MODEL = process.env.GEMINI_MODEL ?? 'gemini-4-neon'

export type Photo = { mimeType: string; base64: string }

/** "data:image/jpeg;base64,AAAA" -> { mimeType, base64 }. Bare base64 is treated as JPEG. */
export function parsePhoto(image: string): Photo {
  const m = image.match(/^data:([\w/+.-]+);base64,(.*)$/s)
  if (m) return { mimeType: m[1], base64: m[2] }
  if (/^[A-Za-z0-9+/=\s]+$/.test(image.slice(0, 200))) return { mimeType: 'image/jpeg', base64: image }
  throw new DesignError('The photo must be a base64 data URL.', 'input')
}

export function validateInput(input: DesignInput): void {
  if (!input || (!input.image && !input.text && !input.current)) {
    throw new DesignError('Send a photo, a note, or a change to the current design.', 'input')
  }
  if (input.current && !input.text) throw new DesignError('Say what to change.', 'input')
}

/** The text part of the user message, for a new design or an edit. */
export function userText(input: DesignInput): string {
  if (input.current) {
    return [
      'Change this design.',
      'Current design (IntentSpec JSON):',
      JSON.stringify(input.current),
      `Change request: ${input.text}`,
      input.image ? 'The original photo is attached for reference.' : 'No photo is attached; keep the existing boxes.',
    ].join('\n')
  }
  const lines = ['Turn this doodle into a badge design.']
  if (input.text) lines.push(`The maker also says: ${input.text}`)
  if (!input.image) lines.push('There is no photo: design from the words alone, with a circle shape and sensible boxes.')
  return lines.join('\n')
}

export function startLabel(input: DesignInput): string {
  if (input.current) return 'Reading your change'
  return input.image ? 'Reading the doodle' : 'Reading your note'
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "Found 3 landmarks: left eye, right eye, nose" from a draft (any shape; drafts can be invalid). */
export function draftLabel(draft: unknown): string | undefined {
  const d = draft as { landmarks?: { label?: unknown; id?: unknown }[]; lights?: unknown[]; groups?: unknown[] }
  if (!d || !Array.isArray(d.landmarks)) return undefined
  const names = d.landmarks.map((l) => String(l?.label ?? l?.id ?? '?'))
  const shown = names.length > 6 ? [...names.slice(0, 6), '…'] : names
  const parts = [`Found ${plural(names.length, 'landmark')}${names.length ? ': ' + shown.join(', ') : ''}`]
  return parts.join('')
}

/** "check_design: ok" / "check_design: 2 errors · Light at "tail" has no landmark" */
export function checkLabel(r: Pick<CheckResult, 'ok' | 'errors' | 'warnings'>): string {
  if (r.ok && r.errors.length === 0) {
    return r.warnings.length ? `check_design: ok, ${plural(r.warnings.length, 'warning')}` : 'check_design: ok'
  }
  const first = r.errors[0] ?? ''
  const short = first.length > 90 ? first.slice(0, 89) + '…' : first
  return `check_design: ${plural(r.errors.length, 'error')}${short ? ' · ' + short : ''}`
}

/** Summary line for the final spec: "2 lights, 1 group". */
export function specLabel(spec: { lights: unknown[]; groups: unknown[]; unsupported: unknown[]; circuit?: { parts: unknown[] } }): string {
  if (spec.circuit) return `Circuit ready: ${plural(spec.circuit.parts.length, 'part')}${spec.unsupported.length ? `, ${spec.unsupported.length} not supported` : ''}`
  const parts = [plural(spec.lights.length, 'light'), plural(spec.groups.length, 'group')]
  if (spec.unsupported.length) parts.push(`${spec.unsupported.length} not supported`)
  return `Design ready: ${parts.join(', ')}`
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))

// ---------- speed, keys, retries, deadline and plain errors (both designers) ----------

/** Gemini thinking level. "low" cuts a cat run from ~9 s to ~7 s with the same design; "default" leaves the model's own. */
export type Thinking = 'low' | 'medium' | 'high' | 'default'
export const THINKING: Thinking = (['low', 'medium', 'high', 'default'] as const).find((t) => t === process.env.GEMINI_THINKING) ?? 'low'

/** One design request, retries included, never runs longer than this (Vercel's limit is 60 s). */
export const DEADLINE_MS = Number(process.env.GEMINI_DEADLINE_MS) || 45_000
const backoffMs = () => Number(process.env.GEMINI_BACKOFF_MS ?? 1500)


/** The keys to try, in order: the main key, then GEMINI_API_KEY_BACKUP if it's set and different. */
export function geminiKeys(): string[] {
  const main = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY
  const backup = process.env.GEMINI_API_KEY_BACKUP
  if (!main) throw new DesignError('The Gemini key is missing. Set GEMINI_API_KEY.', 'auth')
  return backup && backup !== main ? [main, backup] : [main]
}

export type ErrorKind = 'busy' | 'timeout' | 'auth' | 'format' | 'input' | 'other'

/** An error whose message is already one plain sentence for the UI. */
export class DesignError extends Error {
  readonly kind: ErrorKind
  constructor(message: string, kind: ErrorKind, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'DesignError'
    this.kind = kind
  }
}

export const MESSAGES: Record<Exclude<ErrorKind, 'input'>, string> = {
  busy: 'Gemini is busy. Try again in a few seconds.',
  timeout: 'Gemini took too long. Try again.',
  auth: 'Gemini rejected the key. Check GEMINI_API_KEY.',
  format: 'The design came back in the wrong format. Try again.',
  other: 'Something went wrong reading the doodle. Try again.',
}

/** Status code from an AI SDK APICallError, a @google/genai ApiError, or a message like "429 Too Many Requests". */
function statusOf(err: unknown): number | undefined {
  const e = err as { statusCode?: unknown; status?: unknown; cause?: unknown; lastError?: unknown; errors?: unknown[] }
  for (const v of [e?.statusCode, e?.status]) if (typeof v === 'number') return v
  for (const inner of [e?.lastError, e?.cause]) {
    const s = inner && inner !== err ? statusOf(inner) : undefined
    if (s) return s
  }
  const m = errorMessage(err).match(/\b(4\d\d|5\d\d)\b/)
  return m ? Number(m[1]) : undefined
}

export function classifyError(err: unknown): ErrorKind {
  if (err instanceof DesignError) return err.kind
  const name = (err as { name?: string })?.name ?? ''
  const msg = errorMessage(err)
  if (name === 'AbortError' || name === 'TimeoutError' || /aborted|timed? ?out|deadline/i.test(msg)) return 'timeout'
  const status = statusOf(err)
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit|too many requests/i.test(msg)) return 'busy'
  if ((status && status >= 500) || /UNAVAILABLE|overloaded|INTERNAL/i.test(msg)) return 'busy'
  if (status === 401 || status === 403 || /API key not valid|PERMISSION_DENIED|UNAUTHENTICATED/i.test(msg)) return 'auth'
  return 'other'
}

/** Any thrown value -> a DesignError with one plain sentence (our own input errors keep their wording). */
export function toDesignError(err: unknown): DesignError {
  if (err instanceof DesignError) return err
  const kind = classifyError(err)
  return new DesignError(kind === 'input' ? errorMessage(err) : MESSAGES[kind], kind, { cause: err })
}

export type Attempt = (ctx: { apiKey: string; signal: AbortSignal; attempt: number }) => AsyncIterable<DesignEvent>

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })

/**
 * Run one design attempt under the deadline. On a 429 or 5xx, retry ONCE after a short backoff, with the
 * backup key if there is one. Every failure leaves as a DesignError with a plain message.
 */
export async function* resilient(run: Attempt, deadlineMs = DEADLINE_MS, backoff = backoffMs()): AsyncIterable<DesignEvent> {
  const keys = geminiKeys()
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(new DesignError(MESSAGES.timeout, 'timeout')), deadlineMs)
  const t0 = Date.now()
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        for await (const event of run({ apiKey: keys[Math.min(attempt, keys.length - 1)], signal: deadline.signal, attempt })) {
          if (deadline.signal.aborted) throw deadline.signal.reason
          yield event
          if (event.type === 'done') return
        }
        if (deadline.signal.aborted) throw deadline.signal.reason
        throw new DesignError(MESSAGES.format, 'format')
      } catch (err) {
        const e = toDesignError(deadline.signal.aborted ? deadline.signal.reason : err)
        // Retry only a busy Gemini, only once, and only with a fair share of the deadline left.
        if (e.kind !== 'busy' || attempt >= 1 || deadlineMs - (Date.now() - t0) < deadlineMs / 3) throw e
        yield { type: 'step', label: keys.length > 1 ? 'Gemini is busy, trying the backup key' : 'Gemini is busy, trying again' }
        await sleep(backoff, deadline.signal)
      }
    }
  } finally {
    clearTimeout(timer)
  }
}

// ---------- the design-review retry, same labels in both designers ----------

export const FIXING_LABEL = 'Fixing with design-review'
export const fixedLabel = (errors: number) => `Fixed: ${plural(errors, 'error')}`
export const stillLabel = (r: Pick<CheckResult, 'ok' | 'errors' | 'warnings'>) => `Still ${checkLabel(r)}`

/** The user turn that asks for a fix, shared by both designers. */
export function fixRequest(errors: string[], tool: boolean): string {
  return [
    'check_design found these errors in your design:',
    ...errors.map((e) => `- ${e}`),
    tool
      ? 'Load the design-review skill, fix every error with a supported change, call check_design on the fixed design, then answer with the full corrected IntentSpec.'
      : 'Fix every error with a supported change, add a plain note for each change to what was asked, and answer with the full corrected IntentSpec.',
  ].join('\n')
}
