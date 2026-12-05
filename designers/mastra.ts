// DESIGNER=mastra: one Mastra Agent on google/<GEMINI_MODEL>, 3 inline skills, 1 tool (check_design).
// Photo + note -> load reading-doodles -> draft -> check_design -> (errors: load design-review, fix, check) -> IntentSpec.
import { Agent } from '@mastra/core/agent'
import { createSkill } from '@mastra/core/skills'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod/v4'
import { checkDesign } from '../core/check.js'
import type { Designer, DesignEvent, DesignInput } from '../core/designer.js'
import { INSTRUCTIONS } from '../core/prompts/instructions.js'
import { SKILLS } from '../core/prompts/skills.js'
import { IntentSpec } from '../core/schema.js'
import {
  MODEL,
  checkLabel,
  draftLabel,
  errorMessage,
  parsePhoto,
  specLabel,
  startLabel,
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

let agent: Agent | undefined
function getAgent(): Agent {
  agent ??= new Agent({
    id: 'napkin-designer',
    name: 'Napkin designer',
    instructions: INSTRUCTIONS,
    model: `google/${MODEL}`,
    tools: { check_design: checkDesignTool },
    skills: Object.entries(SKILLS).map(([name, s]) =>
      createSkill({ name, description: s.description, instructions: s.body }),
    ),
  })
  return agent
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

export const mastraDesigner: Designer = {
  async *run(input: DesignInput): AsyncIterable<DesignEvent> {
    const t0 = Date.now()
    validateInput(input)
    yield { type: 'step', label: startLabel(input) }

    // Once check_design approves a draft, that draft is the answer: stop the run instead of
    // waiting ~3 s for the model to repeat it as structured output.
    const stop = new AbortController()
    const output = await getAgent().stream(buildMessages(input), {
      maxSteps: 6,
      structuredOutput: { schema: IntentSpec, jsonPromptInjection: 'auto' },
      abortSignal: stop.signal,
    })
    const objectPromise = Promise.resolve(output.object).catch(() => undefined) // never an unhandled rejection after abort

    const state = newTraceState(Boolean(input.current))
    let finalObject: unknown
    for await (const chunk of output.fullStream as AsyncIterable<Chunk>) {
      if (chunk.type === 'error') throw new Error(`Gemini error: ${errorMessage(chunk.payload?.error)}`)
      if (chunk.type === 'object-result') finalObject = chunk.object
      for (const label of labelsForChunk(chunk, state)) yield { type: 'step', label }
      if (state.approved !== undefined && IntentSpec.safeParse(state.approved).success) {
        finalObject = state.approved
        stop.abort()
        break
      }
    }
    finalObject ??= await objectPromise

    const parsed = IntentSpec.safeParse(finalObject)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new Error(`The design didn't match the format (${issue?.path.join('.')}: ${issue?.message})`)
    }
    const spec = parsed.data
    const check = checkDesign(spec)
    // Phase 3 adds the retry loop; for now say plainly that the final design still fails.
    if (!check.ok) yield { type: 'step', label: `Final ${checkLabel(check)}` }
    yield { type: 'step', label: specLabel(spec) }
    yield { type: 'done', spec, ms: Date.now() - t0 }
  },
}
