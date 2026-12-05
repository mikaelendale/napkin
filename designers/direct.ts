// DESIGNER=direct: the fallback. One @google/genai structured-output call with RULES plus every skill body,
// then checkDesign in code, and ONE retry carrying the errors. Emits the same events as the Mastra designer.
import { GoogleGenAI, type Content, type Part } from '@google/genai'
import { z } from 'zod/v4'
import { checkDesign, type CheckResult } from '../core/check.js'
import type { Designer, DesignEvent, DesignInput } from '../core/designer.js'
import { RULES } from '../core/prompts/instructions.js'
import { ALL_SKILL_BODIES } from '../core/prompts/skills.js'
import { IntentSpec } from '../core/schema.js'
import {
  MODEL,
  checkLabel,
  draftLabel,
  parsePhoto,
  specLabel,
  startLabel,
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
      parts: [
        {
          text:
            'check_design found these errors:\n' +
            check.errors.map((e) => `- ${e}`).join('\n') +
            '\nFix every error with a supported change, add a plain note for each change to what was asked, and answer with the full corrected IntentSpec.',
        },
      ],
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

let client: GoogleGenAI | undefined
function ai(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set')
  client ??= new GoogleGenAI({ apiKey })
  return client
}

async function generate(contents: Content[]): Promise<string> {
  const res = await ai().models.generateContent({
    model: MODEL,
    contents,
    config: {
      systemInstruction: DIRECT_INSTRUCTIONS,
      responseMimeType: 'application/json',
      responseJsonSchema: responseSchema(),
    },
  })
  return res.text ?? ''
}

export const directDesigner: Designer = {
  async *run(input: DesignInput): AsyncIterable<DesignEvent> {
    const t0 = Date.now()
    validateInput(input)
    yield { type: 'step', label: startLabel(input) }

    const contents = buildContents(input)
    let answer = await generate(contents)
    let { value, check } = parseAnswer(answer)
    yield { type: 'step', label: draftLabel(value) ?? 'Drafted a design' }
    yield { type: 'step', label: checkLabel(check) }

    if (!check.ok) {
      yield { type: 'step', label: 'Fixing the errors' }
      answer = await generate(retryContents(contents, answer, check))
      ;({ value, check } = parseAnswer(answer))
      yield { type: 'step', label: checkLabel(check) }
    }

    const parsed = IntentSpec.safeParse(value)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(`The design didn't match the format (${issue?.path.join('.')}: ${issue?.message})`)
    }
    if (!check.ok) yield { type: 'step', label: `Final ${checkLabel(check)}` }
    yield { type: 'step', label: specLabel(parsed.data) }
    yield { type: 'done', spec: parsed.data, ms: Date.now() - t0 }
  },
}

