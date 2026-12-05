// Shared by both designers: model id, photo parsing, the user prompt, and plain trace labels.
import type { CheckResult } from '../core/check.js'
import type { DesignInput } from '../core/designer.js'

export const MODEL = process.env.GEMINI_MODEL ?? 'gemini-4-hydrogen'

export type Photo = { mimeType: string; base64: string }

/** "data:image/jpeg;base64,AAAA" -> { mimeType, base64 }. Bare base64 is treated as JPEG. */
export function parsePhoto(image: string): Photo {
  const m = image.match(/^data:([\w/+.-]+);base64,(.*)$/s)
  if (m) return { mimeType: m[1], base64: m[2] }
  if (/^[A-Za-z0-9+/=\s]+$/.test(image.slice(0, 200))) return { mimeType: 'image/jpeg', base64: image }
  throw new Error('image must be a base64 data URL')
}

export function validateInput(input: DesignInput): void {
  if (!input || (!input.image && !input.text && !input.current)) {
    throw new Error('Send a photo, a note, or a change to the current design.')
  }
  if (input.current && !input.text) throw new Error('Say what to change.')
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
export function specLabel(spec: { lights: unknown[]; groups: unknown[]; unsupported: unknown[] }): string {
  const parts = [plural(spec.lights.length, 'light'), plural(spec.groups.length, 'group')]
  if (spec.unsupported.length) parts.push(`${spec.unsupported.length} not supported`)
  return `Design ready: ${parts.join(', ')}`
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))
