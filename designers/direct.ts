// DESIGNER=direct: the fallback. One @google/genai structured-output call with RULES plus every skill body,
// then checkDesign in code, and ONE retry carrying the errors. Emits the same events as the Mastra designer.
import { GoogleGenAI, ThinkingLevel, type Content, type Part } from '@google/genai'
import { z } from 'zod/v4'
import { checkDesign, type CheckResult } from '../core/check.js'
import type { Designer, DesignEvent, DesignInput } from '../core/designer.js'
import { RULES } from '../core/prompts/instructions.js'
import { ALL_SKILL_BODIES } from '../core/prompts/skills.js'
import { IntentSpec } from '../core/schema.js'
import {
  DesignError,
  FIXING_LABEL,
  MESSAGES,
  MODEL,
  THINKING,
  checkLabel,
  draftLabel,
  fixRequest,
  fixedLabel,
  parsePhoto,
  resilient,
  specLabel,
  startLabel,
  stillLabel,
  userText,
  validateInput,
} from './shared.js'

export const DIRECT_INSTRUCTIONS = `${RULES}

${ALL_SKILL_BODIES}

There is no checking tool here: follow every rule above exactly. Answer with the IntentSpec only.`

/** IntentSpec as JSON Schema for Gemini, without the $schema key. */
export function responseSchema(): Record<string, unknown> {
  const { $schema: _drop, ...schema } = z.toJSONSchema(IntentSpec) as Record<string, unknown>
  return schema
}

export function buildContents(input: DesignInput): Content[] {
  const parts: Part[] = []
  if (input.image) {
    const photo = parsePhoto(input.image)
    parts.push({ inlineData: { mimeType: photo.mimeType, data: photo.base64 } })
  }
  parts.push({ text: userText(input) })
  return [{ role: 'user', parts }]
}

/** The retry turn: the model's own answer, then the errors to fix. */
export function retryContents(first: Content[], answer: string, check: Pick<CheckResult, 'errors'>): Content[] {
  return [
    ...first,
    { role: 'model', parts: [{ text: answer }] },
    {
      role: 'user',
      parts: [{ text: fixRequest(check.errors, false) }],
    },
  ]
}

function parseAnswer(text: string | undefined): { value: unknown; check: CheckResult } {
  let value: unknown
  try {
    value = JSON.parse(text ?? '')
  } catch {
    return { value: undefined, check: { ok: false, errors: ['The answer was not valid JSON.'], warnings: [] } }
  }
  return { value, check: checkDesign(value) }
}

/** One client per key (main and backup). The SDK's own retries are off: designers/shared.ts resilient() owns them. */
const clients = new Map<string, GoogleGenAI>()
function ai(apiKey: string): GoogleGenAI {
  let c = clients.get(apiKey)
  if (!c) {
    c = new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } })
    clients.set(apiKey, c)
  }
  return c
}

const LEVELS = { low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH } as const

async function generate(apiKey: string, contents: Content[], signal: AbortSignal): Promise<string> {
  const res = await ai(apiKey).models.generateContent({
    model: MODEL,
    contents,
    config: {
      systemInstruction: DIRECT_INSTRUCTIONS,
      responseMimeType: 'application/json',
      responseJsonSchema: responseSchema(),
      abortSignal: signal,
      ...(THINKING === 'default' ? {} : { thinkingConfig: { thinkingLevel: LEVELS[THINKING] } }),
    },
  })
  if (signal.aborted) throw signal.reason
  return res.text ?? ''
}

async function* designDirect(input: DesignInput, apiKey: string, signal: AbortSignal, t0: number): AsyncIterable<DesignEvent> {
  yield { type: 'step', label: startLabel(input) }
  const contents = buildContents(input)
  let answer = await generate(apiKey, contents, signal)
  let { value, check } = parseAnswer(answer)
  yield { type: 'step', label: draftLabel(value) ?? 'Drafted a design' }
  yield { type: 'step', label: checkLabel(check) }

  if (!check.ok) {
    yield { type: 'step', label: FIXING_LABEL }
    const before = check.errors.length
    answer = await generate(apiKey, retryContents(contents, answer, check), signal)
    ;({ value, check } = parseAnswer(answer))
    yield { type: 'step', label: check.ok ? fixedLabel(before) : stillLabel(check) }
  }

  const parsed = IntentSpec.safeParse(value)
  if (!parsed.success) throw new DesignError(MESSAGES.format, 'format', { cause: parsed.error })
  yield { type: 'step', label: specLabel(parsed.data) }
  yield { type: 'done', spec: parsed.data, ms: Date.now() - t0 }
}

export const directDesigner: Designer = {
  async *run(input: DesignInput): AsyncIterable<DesignEvent> {
    const t0 = Date.now()
    validateInput(input)
    yield* resilient(({ apiKey, signal }) => designDirect(input, apiKey, signal, t0))
  },
}
