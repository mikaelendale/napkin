// DESIGNER=mastra: one Mastra Agent on google/<GEMINI_MODEL>, 3 inline skills, 1 tool (check_design).
// Photo + note -> load reading-doodles -> draft -> check_design -> (errors: load design-review, fix, check) -> IntentSpec.
import { Agent } from '@mastra/core/agent'
import { StreamErrorRetryProcessor } from '@mastra/core/processors'
import { RequestContext } from '@mastra/core/request-context'
import { createSkill } from '@mastra/core/skills'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod/v4'
import { checkDesign } from '../core/check.js'
import type { Designer, DesignEvent, DesignInput } from '../core/designer.js'
import { imageAspect } from '../core/image-size.js'
import { ThoughtJoiner, checkEndSummary, checkStartSummary, cleanDraft, skillEndSummary, skillStartSummary } from '../core/live.js'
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
  // The photo's width / height comes in the request context, so a designed outline is also measured in mm.
  execute: async (draft, ctx) => {
    const aspect = ctx?.requestContext?.get('imageAspect' as never)
    return checkDesign(draft, { imageAspect: typeof aspect === 'number' ? aspect : undefined })
  },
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

// includeThoughts: Gemini's thought summaries stream as reasoning chunks, shown live as "thinking".
const providerOptions = {
  google: { thinkingConfig: { ...(THINKING === 'default' ? {} : { thinkingLevel: THINKING }), includeThoughts: true } },
}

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

/** Live output state for one design (shared by both turns): thought joining and draft throttling. */
export type LiveState = {
  thoughts: ThoughtJoiner
  newBlock: boolean
  lastDraftAt: number
  checks: number
  ids: number
  /** Skill names by tool call id: a tool-result may come without its args. */
  skills: Map<string, string>
  /** The last draft sent, as JSON: a partial that adds nothing usable is not sent again. */
  lastDraft: string
}
export const newLiveState = (): LiveState => ({
  thoughts: new ThoughtJoiner(),
  newBlock: false,
  lastDraftAt: 0,
  checks: 0,
  ids: 0,
  skills: new Map(),
  lastDraft: '',
})

/** Drafts from the streamed answer, at most this often. */
export const DRAFT_EVERY_MS = 100

const skillName = (args: any): string | undefined => {
  const name = args?.name ?? args?.skill ?? args?.skillName
  return typeof name === 'string' && name ? name : undefined
}

/**
 * Turn one fullStream chunk into live events: thoughts, the work log (tool start/end) and drafts. Pure apart from
 * `now`, so it can be tested. The step labels (labelsForChunk) are separate and unchanged.
 */
export function liveForChunk(chunk: Chunk, live: LiveState, trace: TraceState, now = Date.now()): DesignEvent[] {
  const p = chunk.payload ?? {}
  const id = () => String(p.toolCallId ?? `t${++live.ids}`)
  switch (chunk.type) {
    case 'reasoning-start':
      live.newBlock = true
      return []
    case 'reasoning-delta': {
      const text = live.thoughts.piece(String(p.text ?? ''), live.newBlock)
      live.newBlock = false
      return text ? [{ type: 'thought', text }] : []
    }
    case 'tool-call': {
      if (p.toolName === 'skill') {
        const callId = id()
        const name = skillName(p.args)
        if (name) live.skills.set(callId, name)
        return [{ type: 'tool', id: callId, name: 'skill', phase: 'start', summary: skillStartSummary(name) }]
      }
      if (p.toolName === 'skill_read' || p.toolName === 'skill_search')
        return [{ type: 'tool', id: id(), name: p.toolName, phase: 'start', summary: p.toolName === 'skill_read' ? 'Reading a skill file' : 'Searching the skills' }]
      if (p.toolName === 'check_design') {
        const out: DesignEvent[] = []
        const draft = cleanDraft(p.args)
        if (draft) {
          live.lastDraftAt = now
          live.lastDraft = JSON.stringify(draft)
          out.push({ type: 'draft', spec: draft })
        }
        live.checks += 1
        out.push({ type: 'tool', id: id(), name: 'check_design', phase: 'start', summary: checkStartSummary(p.args, live.checks > 1 || trace.drafted) })
        return out
      }
      return []
    }
    case 'tool-result': {
      if (p.toolName === 'skill') {
        const callId = id()
        const name = skillName(p.args) ?? live.skills.get(callId)
        return [{ type: 'tool', id: callId, name: 'skill', phase: 'end', summary: skillEndSummary(name), ok: true }]
      }
      if (p.toolName === 'skill_read' || p.toolName === 'skill_search')
        return [{ type: 'tool', id: id(), name: p.toolName, phase: 'end', summary: p.toolName === 'skill_read' ? 'Read a skill file' : 'Searched the skills', ok: true }]
      if (p.toolName === 'check_design') {
        const r = CheckOutput.safeParse(p.result)
        if (!r.success) return [{ type: 'tool', id: id(), name: 'check_design', phase: 'end', summary: 'The check gave no result', ok: false }]
        return [
          {
            type: 'tool',
            id: id(),
            name: 'check_design',
            phase: 'end',
            summary: checkEndSummary(r.data),
            ok: r.data.ok,
            ...(r.data.ok ? {} : { detail: r.data.errors }),
          },
        ]
      }
      return []
    }
    case 'tool-error':
      return [{ type: 'tool', id: id(), name: String(p.toolName ?? 'tool'), phase: 'end', summary: 'The tool failed', ok: false, detail: [errorMessage(p.error).slice(0, 160)] }]
    case 'object': {
      if (now - live.lastDraftAt < DRAFT_EVERY_MS) return []
      const draft = cleanDraft(chunk.object)
      const json = draft ? JSON.stringify(draft) : ''
      if (!draft || json === live.lastDraft) return []
      live.lastDraftAt = now
      live.lastDraft = json
      return [{ type: 'draft', spec: draft }]
    }
    default:
      return []
  }
}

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
async function* turn(
  stream: StreamFn,
  messages: Msg[],
  signal: AbortSignal,
  state: TraceState,
  live: LiveState = newLiveState(),
): AsyncGenerator<DesignEvent, unknown> {
  // Once check_design approves a draft, that draft is the answer: stop instead of waiting ~3 s for the model to repeat it.
  const stop = new AbortController()
  const output = await stream(messages, AbortSignal.any([signal, stop.signal]))
  const objectPromise = Promise.resolve(output.object).catch(() => undefined) // never an unhandled rejection after abort
  let answer: unknown
  for await (const chunk of output.fullStream) {
    if (chunk.type === 'error') throw chunk.payload?.error ?? new Error('Gemini stream error')
    if (chunk.type === 'object-result') answer = chunk.object
    // Live events first (the tool row starts before its step label lands), then the plain step labels.
    for (const event of liveForChunk(chunk, live, state)) yield event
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
  const live = newLiveState()
  let answer: unknown
  for (const it = turn(stream, messages, signal, state, live); ; ) {
    const r = await it.next()
    if (r.done) {
      answer = r.value
      break
    }
    if (r.value.type === 'step') last = r.value.label
    yield r.value
  }

  const aspect = imageAspect(input.image)
  let check = checkDesign(answer, { imageAspect: aspect })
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
    answer = yield* turn(stream, retry, signal, again, live)
    check = checkDesign(answer, { imageAspect: aspect })
    yield step(check.ok ? fixedLabel(before) : stillLabel(check))
  }

  const parsed = IntentSpec.safeParse(answer)
  if (!parsed.success) throw new DesignError(MESSAGES.format, 'format', { cause: parsed.error })
  yield step(specLabel(parsed.data))
  yield { type: 'done', spec: parsed.data, ms: Date.now() - t0 }
}

const streamFor =
  (apiKey: string, aspect?: number): StreamFn =>
  (messages, signal) =>
    getAgent(apiKey).stream(messages as never, {
      maxSteps: 6,
      structuredOutput: { schema: IntentSpec, jsonPromptInjection: 'auto' },
      abortSignal: signal,
      providerOptions,
      ...(aspect ? { requestContext: new RequestContext([['imageAspect', aspect]]) } : {}),
    }) as never

export const mastraDesigner: Designer = {
  async *run(input: DesignInput): AsyncIterable<DesignEvent> {
    const t0 = Date.now()
    validateInput(input)
    const aspect = imageAspect(input.image)
    yield* resilient(({ apiKey, signal }) => designWith(input, streamFor(apiKey, aspect), signal, t0))
  },
}
