// DESIGNER=mastra: one Mastra Agent on google/<GEMINI_MODEL>, 3 inline skills, 1 tool (check_design).
// Photo + note -> load reading-doodles -> draft -> check_design -> (errors: load design-review, fix, check) -> IntentSpec.
import { Agent } from '@mastra/core/agent'
import { StreamErrorRetryProcessor } from '@mastra/core/processors'
import { createSkill } from '@mastra/core/skills'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod/v4'
import { checkDesign } from '../core/check.js'
import type { Designer, DesignEvent, DesignInput } from '../core/designer.js'
import { INSTRUCTIONS } from '../core/prompts/instructions.js'
import { SKILLS } from '../core/prompts/skills.js'
import { IntentSpec } from '../core/schema.js'
import {
  DesignError,
  FIXING_LABEL,
  MESSAGES,
  MODEL,
  THINKING,
  checkLabel,
  draftLabel,
  errorMessage,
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

const CheckOutput = z.object({ ok: z.boolean(), errors: z.array(z.string()), warnings: z.array(z.string()) })

const checkDesignTool = createTool({
  id: 'check_design',
  description:
    "Check a draft IntentSpec against Napkin's hardware rules (schema, light and group limits, landmarks, controls, current budget). " +
    'Returns ok, errors to fix and warnings. Call it before your final answer and after every fix.',
  // The full IntentSpec shape, so Gemini sends a real draft (an empty-object schema makes it send {}).
  inputSchema: IntentSpec,
  outputSchema: CheckOutput,
  execute: async (draft) => checkDesign(draft),
})

/**
 * One agent per key (main and backup). Mastra adds a default StreamErrorRetryProcessor (2 retries, 3 s apart) to
 * every agent; this one replaces it (same id) so a 429 or 5xx is retried only by designers/shared.ts resilient():
 * once, with the backup key. Gemini's occasional malformed tool call still gets one quick retry here.
 */
const noProviderRetries = () =>
  new StreamErrorRetryProcessor({
    maxRetries: 0,
    matchers: [{ match: (e: unknown) => /MALFORMED_FUNCTION_CALL/i.test(errorMessage(e)), maxRetries: 1, delayMs: 300 }],
  })

const agents = new Map<string, Agent>()
function getAgent(apiKey: string): Agent {
  let a = agents.get(apiKey)
  if (!a) {
    a = new Agent({
      id: 'napkin-designer',
      name: 'Napkin designer',
      instructions: INSTRUCTIONS,
      model: { id: `google/${MODEL}` as const, apiKey },
      errorProcessors: [noProviderRetries()],
      tools: { check_design: checkDesignTool },
      skills: Object.entries(SKILLS).map(([name, s]) =>
        createSkill({ name, description: s.description, instructions: s.body }),
      ),
    })
    agents.set(apiKey, a)
  }
  return a
}

const providerOptions = THINKING === 'default' ? undefined : { google: { thinkingConfig: { thinkingLevel: THINKING } } }

export function buildMessages(input: DesignInput) {
  const content: ({ type: 'image'; image: string; mimeType: string } | { type: 'text'; text: string })[] = []
  if (input.image) {
    const photo = parsePhoto(input.image)
    content.push({ type: 'image', image: photo.base64, mimeType: photo.mimeType })
  }
  content.push({ type: 'text', text: userText(input) })
  return [{ role: 'user' as const, content }]
}

/** A Mastra fullStream chunk, reduced to the fields we read. */
export type Chunk = { type: string; payload?: any; object?: unknown }

export type TraceState = {
  drafted: boolean
  edit: boolean
  /** Draft args per check_design call, so an ok result can be matched to its draft. */
  drafts: Map<string, unknown>
  /** The latest draft check_design passed. */
  approved?: unknown
}

export const newTraceState = (edit = false): TraceState => ({ drafted: false, edit, drafts: new Map() })

/** Turn one fullStream chunk into zero or more plain trace labels. Pure, so it can be tested. */
export function labelsForChunk(chunk: Chunk, state: TraceState): string[] {
  const p = chunk.payload ?? {}
  switch (chunk.type) {
    case 'tool-call': {
      if (p.toolName === 'check_design') {
        if (p.toolCallId) state.drafts.set(p.toolCallId, p.args)
        if (state.drafted) return ['Checking the revised design']
        const label = state.edit ? 'Drafted the change' : draftLabel(p.args)
        if (!label) return []
        state.drafted = true
        return [label]
      }
      return []
    }
    case 'tool-result': {
      if (p.toolName === 'skill') {
        const name = p.args?.name ?? p.args?.skill ?? p.args?.skillName
        return [name ? `Loaded ${name}` : 'Loaded a skill']
      }
      if (p.toolName === 'skill_read') return ['Read a skill file']
      if (p.toolName === 'skill_search') return ['Searched the skills']
      if (p.toolName === 'check_design') {
        const r = CheckOutput.safeParse(p.result)
        if (r.success && r.data.ok) state.approved = state.drafts.get(p.toolCallId) ?? p.args
        return [r.success ? checkLabel(r.data) : 'check_design: no result']
      }
      return []
    }
    case 'tool-error':
      return [`${p.toolName ?? 'tool'} failed: ${errorMessage(p.error).slice(0, 90)}`]
    default:
      return []
  }
}

export type Msg = { role: 'user' | 'assistant'; content: string | ReturnType<typeof buildMessages>[number]['content'] }
/** One agent turn: messages in, a stream of chunks plus the structured object out. Injectable for tests. */
export type StreamFn = (
  messages: Msg[],
  signal: AbortSignal,
) => Promise<{ fullStream: AsyncIterable<Chunk>; object: PromiseLike<unknown> | unknown }>

/** Run one turn, yield its trace labels, and return the answer: the first draft check_design approved, else the structured object. */
async function* turn(stream: StreamFn, messages: Msg[], signal: AbortSignal, state: TraceState): AsyncGenerator<DesignEvent, unknown> {
  // Once check_design approves a draft, that draft is the answer: stop instead of waiting ~3 s for the model to repeat it.
  const stop = new AbortController()
  const output = await stream(messages, AbortSignal.any([signal, stop.signal]))
  const objectPromise = Promise.resolve(output.object).catch(() => undefined) // never an unhandled rejection after abort
  let answer: unknown
  for await (const chunk of output.fullStream) {
    if (chunk.type === 'error') throw chunk.payload?.error ?? new Error('Gemini stream error')
    if (chunk.type === 'object-result') answer = chunk.object
    for (const label of labelsForChunk(chunk, state)) yield { type: 'step', label }
    if (state.approved !== undefined && IntentSpec.safeParse(state.approved).success) {
      answer = state.approved
      stop.abort()
      break
    }
  }
  if (signal.aborted) throw signal.reason
  return answer ?? (await objectPromise)
}

/**
 * The whole Mastra design: one agent turn, then checkDesign in code. If the answer still fails, ONE more turn
 * that loads design-review with the exact errors, then check again. Pure over `stream`, so it can be tested.
 */
export async function* designWith(input: DesignInput, stream: StreamFn, signal: AbortSignal, t0 = Date.now()): AsyncIterable<DesignEvent> {
  yield { type: 'step', label: startLabel(input) }
  const messages: Msg[] = buildMessages(input)
  let last = ''
  const step = (label: string): DesignEvent => ((last = label), { type: 'step', label })

  const state = newTraceState(Boolean(input.current))
  let answer: unknown
  for (const it = turn(stream, messages, signal, state); ; ) {
    const r = await it.next()
    if (r.done) {
      answer = r.value
      break
    }
    if (r.value.type === 'step') last = r.value.label
    yield r.value
  }

  let check = checkDesign(answer)
  if (!check.ok) {
    if (last !== checkLabel(check)) yield step(checkLabel(check))
    yield step(FIXING_LABEL)
    const retry: Msg[] = [
      ...messages,
      { role: 'assistant', content: JSON.stringify(answer ?? {}) },
      { role: 'user', content: fixRequest(check.errors, true) },
    ]
    const again = newTraceState(true)
    again.drafted = true // its draft is a revision: "Checking the revised design"
    const before = check.errors.length
    answer = yield* turn(stream, retry, signal, again)
    check = checkDesign(answer)
    yield step(check.ok ? fixedLabel(before) : stillLabel(check))
  }

  const parsed = IntentSpec.safeParse(answer)
  if (!parsed.success) throw new DesignError(MESSAGES.format, 'format', { cause: parsed.error })
  yield step(specLabel(parsed.data))
  yield { type: 'done', spec: parsed.data, ms: Date.now() - t0 }
}

const streamFor =
  (apiKey: string): StreamFn =>
  (messages, signal) =>
    getAgent(apiKey).stream(messages as never, {
      maxSteps: 6,
      structuredOutput: { schema: IntentSpec, jsonPromptInjection: 'auto' },
      abortSignal: signal,
      providerOptions,
    }) as never

export const mastraDesigner: Designer = {
  async *run(input: DesignInput): AsyncIterable<DesignEvent> {
    const t0 = Date.now()
    validateInput(input)
    yield* resilient(({ apiKey, signal }) => designWith(input, streamFor(apiKey), signal, t0))
  },
}
