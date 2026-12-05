// DESIGNER=mastra: one Mastra Agent on google/<GEMINI_MODEL> that designs in rounds.
// New design: read the photo -> render_board (the plan is compiled and drawn; the model gets the picture back as an
// image) -> judge it -> render_board again with fixes (at most 3) -> accept_design(round), whose plan is the answer.
// Edit: load edit-requests -> check_design (errors: load design-review, fix, check) -> IntentSpec.
// Every render streams to the app as a draft (the blue edge on the photo moves) and a preview (the board picture).
import { Agent } from '@mastra/core/agent'
import { StreamErrorRetryProcessor } from '@mastra/core/processors'
import { RequestContext } from '@mastra/core/request-context'
import { createSkill } from '@mastra/core/skills'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod/v4'
import { checkDesign } from '../core/check.js'
import type { Designer, DesignEvent, DesignInput, DraftSpec } from '../core/designer.js'
import { imageAspect } from '../core/image-size.js'
import { ThoughtJoiner, checkEndSummary, checkStartSummary, cleanDraft, skillEndSummary, skillStartSummary } from '../core/live.js'
import { INSTRUCTIONS } from '../core/prompts/instructions.js'
import { CIRCUIT_SKILLS } from '../core/prompts/circuit-skills.js'
import { SKILLS } from '../core/prompts/skills.js'
import { Box2D, IntentSpec, Unsupported } from '../core/schema.js'
import {
  DEADLINE_MS,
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
import { buildCircuit, circuitReport, circuitSpec, circuitSummary, foundLandmarks, pcbPng, pcbPreview, schematicPng } from './circuit.js'
import { CRITIC_PASS, circuitVerdictReport, critique, critiqueCircuit, verdictLine, verdictReport, type CircuitVerdict, type Verdict } from './critic.js'
import { cropPhoto, MAX_LOOKS } from './look.js'
import { MAX_ROUNDS, renderRound, type Round } from './rounds.js'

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

/** Per design request: the photo and the rounds drawn so far. Shared by the tools through the request context. */
export type RoundState = { image?: string; aspect?: number; rounds: Round[]; apiKey?: string; looks: number }
export const newRoundState = (image?: string, aspect?: number): RoundState => ({ image, aspect, rounds: [], looks: 0 })

/** Builds one drawn circuit may have: a code error costs a round, so circuits get one more than board renders. */
export const MAX_CIRCUIT_ROUNDS = 4
const kindOf = (r: Round) => r.kind ?? 'board'
const maxFor = (kind: 'board' | 'circuit') => (kind === 'circuit' ? MAX_CIRCUIT_ROUNDS : MAX_ROUNDS)
const usedFor = (st: RoundState, kind: 'board' | 'circuit') => st.rounds.filter((r) => kindOf(r) === kind).length

const roundState = (ctx: unknown): RoundState => {
  const st = (ctx as { requestContext?: { get(k: string): unknown } } | undefined)?.requestContext?.get('rounds' as never)
  return (st as RoundState | undefined) ?? newRoundState()
}

/** What render_board returns to the stream (the model reads only `report` and the picture, via toModelOutput). */
export type RenderResult = Omit<Round, 'spec'> & { spec?: unknown; left: number }

const RenderInput = z
  .object({
    review: z
      .string()
      .optional()
      .describe('From the second render on: what was wrong with the last picture, under 10 plain words ("ears too small")'),
  })
  .extend(IntentSpec.shape)

export const renderBoardTool = createTool({
  id: 'render_board',
  description:
    'Build the board from a full IntentSpec (design included) and look at it: returns a picture of your photo with the designed edge beside the board as it will be made, its size, fit and any rule problems. ' +
    `At most ${MAX_ROUNDS} renders per design.`,
  inputSchema: RenderInput,
  execute: async (input, ctx): Promise<RenderResult> => {
    const st = roundState(ctx)
    const { review, ...spec } = input as z.infer<typeof RenderInput>
    if (usedFor(st, 'board') >= MAX_ROUNDS) {
      const ok = st.rounds.filter((r) => r.ok).map((r) => r.round)
      return {
        round: st.rounds.length,
        ok: false,
        errors: [],
        warnings: [],
        left: 0,
        summary: 'No renders left',
        report: `No renders left. Call accept_design with the best round${ok.length ? ` (rounds that pass the rules: ${ok.join(', ')})` : ''}.`,
      }
    }
    const round = st.rounds.length + 1
    const r = await renderRound(spec, { image: st.image, aspect: st.aspect, round, review })
    // Fresh eyes: the critic agent scores the picture against the rubric. The designer can't wave its own round through.
    if (r.ok && r.png && st.apiKey) {
      const intent = (spec as { design?: { intent?: string } }).design?.intent
      const verdict = await critique(st.apiKey, r.png, intent, (ctx as { abortSignal?: AbortSignal } | undefined)?.abortSignal)
      if (verdict) r.critic = verdict
    }
    st.rounds.push(r)
    const left = MAX_ROUNDS - usedFor(st, 'board')
    const passes = !r.critic || r.critic.score >= CRITIC_PASS
    const next = r.ok
      ? left
        ? passes
          ? `Judge the picture with the critic's notes. If every line passes, call accept_design({ round: ${round} }); otherwise render_board again (${left} left).`
          : `The critic scored this ${r.critic!.score}/10; a round needs ${CRITIC_PASS} to be accepted. Make the critic's fixes (rethink the silhouette if it scored low, don't just nudge numbers) and render_board again (${left} left).`
        : `That was the last render: call accept_design with the best round that passes the rules.`
      : left
        ? `Fix the rule problems and render_board again (${left} left).`
        : `That was the last render. Call accept_design with a round that passes the rules, if any.`
    const critic = r.critic ? `\n${verdictReport(r.critic as Verdict)}` : ''
    return { ...r, report: `${r.report}${critic}\n${next}`, left }
  },
  toModelOutput: (output: unknown) => {
    const out = output as RenderResult
    return {
    type: 'content',
    value: [
      { type: 'text', text: out.report },
      ...(out.png ? [{ type: 'image-data', data: out.png, mediaType: 'image/png' }] : []),
    ],
    }
  },
})

const AcceptInput = z.object({
  round: z.number().int().min(1).describe('the round to build'),
  why: z.string().optional().describe('under 10 plain words: why this round is right'),
})
export type AcceptResult = { accepted: boolean; round: number; why?: string; spec?: unknown; message: string }

export const acceptDesignTool = createTool({
  id: 'accept_design',
  description:
    'Finish: build the board from one of your rounds (render_board or build_circuit). Only a round with no rule problems or build errors can be accepted.',
  inputSchema: AcceptInput,
  execute: async ({ round, why }, ctx): Promise<AcceptResult> => {
    const st = roundState(ctx)
    const r = st.rounds.find((x) => x.round === round)
    if (!r?.spec) return { accepted: false, round, message: `There is no rendered round ${round}. Rounds so far: ${st.rounds.map((x) => x.round).join(', ') || 'none'}.` }
    if (!r.ok) return { accepted: false, round, message: `Round ${round} has rule problems: ${r.errors.join(' ')} Fix them with render_board first.` }
    if (r.critic && r.critic.score < CRITIC_PASS && usedFor(st, kindOf(r)) < maxFor(kindOf(r)))
      return {
        accepted: false,
        round,
        message: `The critic scored round ${round} ${r.critic.score}/10 and a round needs ${CRITIC_PASS}. Use your remaining ${kindOf(r) === 'circuit' ? 'builds' : 'renders'}: ${r.critic.fixes.join('; ') || (kindOf(r) === 'circuit' ? 'match the drawn circuit' : 'improve the silhouette and art')}.`,
      }
    return { accepted: true, round, ...(why ? { why } : {}), spec: r.spec, message: `Round ${round} accepted.` }
  },
  toModelOutput: (output: unknown) => ({ type: 'text', value: (output as AcceptResult).message }),
})

const LookInput = z.object({
  box_2d: Box2D.describe('the region of the photo to zoom into, [ymin, xmin, ymax, xmax] 0 to 1000'),
  why: z.string().describe('under 8 plain words: what you want to read there ("the value beside R2")'),
})
export type LookResult = { ok: boolean; why: string; left: number; png?: string; report: string }

export const lookCloserTool = createTool({
  id: 'look_closer',
  description: `Zoom into part of the photo to read small handwriting, a value, a pin number or a symbol you are unsure of. Returns that region as a bigger picture. At most ${MAX_LOOKS} per design.`,
  inputSchema: LookInput,
  execute: async ({ box_2d, why }, ctx): Promise<LookResult> => {
    const st = roundState(ctx)
    if (!st.image) return { ok: false, why, left: 0, report: 'There is no photo to zoom into.' }
    if (st.looks >= MAX_LOOKS) return { ok: false, why, left: 0, report: `No zooms left (${MAX_LOOKS} used). Go on with what you have.` }
    st.looks += 1
    const png = await cropPhoto(st.image, st.aspect ?? 1, box_2d as z.infer<typeof Box2D>)
    const left = MAX_LOOKS - st.looks
    return png
      ? { ok: true, why, left, png, report: `Zoomed into [${box_2d.join(', ')}] (${left} zoom${left === 1 ? '' : 's'} left).` }
      : { ok: false, why, left, report: 'That region could not be drawn: give a box with ymax > ymin and xmax > xmin.' }
  },
  toModelOutput: (output: unknown) => {
    const out = output as LookResult
    return { type: 'content', value: [{ type: 'text', text: out.report }, ...(out.png ? [{ type: 'image-data', data: out.png, mediaType: 'image/png' }] : [])] }
  },
})

const PartFound = z.object({
  ref: z.string().describe('the name you give the part in the code, e.g. R1'),
  label: z.string().describe('plain words with its value, e.g. "R1 · 1k resistor"'),
  box_2d: Box2D.describe('where the part is drawn on the photo'),
})

const CircuitInput = z.object({
  review: z.string().optional().describe('From the second build on: what was wrong with the last one, under 10 plain words ("D1 reversed")'),
  title: z.string().describe('2 to 5 words naming the circuit, e.g. "555 LED blinker"'),
  summary: z.string().describe('one or two plain sentences: what the circuit does and how it is powered'),
  parts_on_photo: z.array(PartFound).max(40).describe('every part you read on the drawing, with its box'),
  notes: z.array(z.string()).optional().describe('plain notes on every change from the drawing (a lamp built as an LED, a value you chose)'),
  unsupported: z.array(Unsupported).optional().describe('what the drawing has that can not go on the board, each with one plain reason'),
  code: z.string().describe('the whole tscircuit module: export default () => (<board>…</board>)'),
})
export type CircuitResult = RenderResult & { pcbPng?: string }

export const buildCircuitTool = createTool({
  id: 'build_circuit',
  description:
    'For a drawn schematic or wiring sketch: build the real circuit from your tscircuit code (load the tscircuit skill first). Parts are placed and routed for you. ' +
    'Returns the build errors, the parts as built, and two pictures to hold against the drawing: the schematic as built and the PCB. ' +
    `At most ${MAX_CIRCUIT_ROUNDS} builds per design.`,
  inputSchema: CircuitInput,
  execute: async (input, ctx): Promise<CircuitResult> => {
    const st = roundState(ctx)
    const { review, title, summary, parts_on_photo, notes, unsupported, code } = input as z.infer<typeof CircuitInput>
    if (usedFor(st, 'circuit') >= MAX_CIRCUIT_ROUNDS) {
      const ok = st.rounds.filter((r) => r.ok).map((r) => r.round)
      return {
        round: st.rounds.length,
        kind: 'circuit',
        ok: false,
        errors: [],
        warnings: [],
        left: 0,
        summary: 'No builds left',
        report: `No builds left. Call accept_design with the best round${ok.length ? ` (rounds that built cleanly: ${ok.join(', ')})` : ''}.`,
      }
    }
    const round = st.rounds.length + 1
    const b = await buildCircuit(code)
    const [schematic, pcb, preview] = b.circuitJson.length
      ? await Promise.all([schematicPng(b.circuitJson), pcbPng(b.circuitJson), pcbPreview(b.circuitJson)])
      : [undefined, undefined, undefined]
    const spec = circuitSpec({ title, summary, code: b.code, parts: b.parts, found: parts_on_photo, notes, unsupported })
    const r: Round = {
      round,
      kind: 'circuit',
      spec,
      ok: b.ok,
      errors: b.errors,
      warnings: [],
      report: circuitReport(b, round),
      summary: circuitSummary(b),
      ...(schematic ? { png: schematic } : {}),
      ...(preview ? { preview } : {}),
      ...(review ? { review } : {}),
    }
    if (b.ok && schematic && st.apiKey && st.image) {
      let photo: { base64: string; mimeType: string } | undefined
      try {
        photo = parsePhoto(st.image)
      } catch {
        photo = undefined
      }
      const verdict = photo ? await critiqueCircuit(st.apiKey, { photo, schematic, pcb }, title, (ctx as { abortSignal?: AbortSignal } | undefined)?.abortSignal) : undefined
      if (verdict) r.critic = verdict
    }
    st.rounds.push(r)
    const left = MAX_CIRCUIT_ROUNDS - usedFor(st, 'circuit')
    const passes = !r.critic || r.critic.score >= CRITIC_PASS
    const next = r.ok
      ? left
        ? passes
          ? `Hold the schematic against the drawing with the critic's notes. If every part and wire matches, call accept_design({ round: ${round} }); otherwise fix the code and build_circuit again (${left} left).`
          : `The critic scored this ${r.critic!.score}/10; a round needs ${CRITIC_PASS} to be accepted. Make the critic's fixes and build_circuit again (${left} left).`
        : 'That was the last build: call accept_design with the best round that built cleanly.'
      : left
        ? `Fix the errors (the tscircuit skill lists the fixes) and build_circuit again (${left} left).`
        : 'That was the last build. Call accept_design with a round that built cleanly, if any.'
    const critic = r.critic ? `\n${circuitVerdictReport(r.critic as CircuitVerdict)}` : ''
    const pictures = schematic ? `\nPictures: first the schematic as built, then the PCB (top view, green board, copper pads).` : ''
    return { ...r, report: `${r.report}${pictures}${critic}\n${next}`, left, ...(pcb ? { pcbPng: pcb } : {}) }
  },
  toModelOutput: (output: unknown) => {
    const out = output as CircuitResult
    return {
      type: 'content',
      value: [
        { type: 'text', text: out.report },
        ...(out.png ? [{ type: 'image-data', data: out.png, mediaType: 'image/png' }] : []),
        ...(out.pcbPng ? [{ type: 'image-data', data: out.pcbPng, mediaType: 'image/png' }] : []),
      ],
    }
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
      tools: {
        look_closer: lookCloserTool,
        render_board: renderBoardTool,
        build_circuit: buildCircuitTool,
        accept_design: acceptDesignTool,
        check_design: checkDesignTool,
      },
      skills: [
        ...Object.entries(SKILLS).map(([name, s]) => createSkill({ name, description: s.description, instructions: s.body })),
        ...Object.entries(CIRCUIT_SKILLS).map(([name, s]) =>
          createSkill({
            name,
            description: s.description,
            instructions: s.body,
            ...('references' in s ? { references: s.references, license: 'MIT (tscircuit)' } : {}),
          }),
        ),
      ],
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
  /** Rounds render_board drew, in order. */
  rounds: { round: number; ok: boolean; spec?: unknown }[]
  /** The plan of the round accept_design accepted: the answer. */
  accepted?: unknown
  /** After this time (ms since epoch), a design with a round that passes stops and builds it. */
  softStopAt?: number
}

export const newTraceState = (edit = false): TraceState => ({ drafted: false, edit, drafts: new Map(), rounds: [] })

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
  /** render_board calls so far, and each call's round number by tool call id. */
  renders: number
  renderRounds: Map<string, number>
  /** Each round's note for its preview: the design's intent (round 1) or the review that led to it. */
  notes: Map<number, string>
}
export const newLiveState = (): LiveState => ({
  thoughts: new ThoughtJoiner(),
  newBlock: false,
  lastDraftAt: 0,
  checks: 0,
  ids: 0,
  skills: new Map(),
  lastDraft: '',
  renders: 0,
  renderRounds: new Map(),
  notes: new Map(),
})

/** Work-log lines for the design rounds. */
export const renderStartSummary = (round: number) => (round === 1 ? 'Drawing the board · round 1' : `Redrawing · round ${round}`)
export const renderEndSummary = (round: number) => (round === 1 ? 'Drew the board · round 1' : `Redrew · round ${round}`)
export const circuitStartSummary = (round: number, parts: number) =>
  `${round === 1 ? 'Building the circuit' : 'Rebuilding the circuit'}${parts ? ` from ${parts} part${parts === 1 ? '' : 's'}` : ''} · round ${round}`
export const circuitEndSummary = (round: number) => (round === 1 ? 'Built the circuit · round 1' : `Rebuilt · round ${round}`)
const shortNote = (s: string, max = 90) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s)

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
      if (p.toolName === 'render_board') {
        const out: DesignEvent[] = []
        const callId = id()
        const round = ++live.renders
        live.renderRounds.set(callId, round)
        const draft = cleanDraft(p.args)
        if (draft) {
          live.lastDraftAt = now
          live.lastDraft = JSON.stringify(draft)
          out.push({ type: 'draft', spec: draft })
        }
        const review = typeof p.args?.review === 'string' ? p.args.review.trim() : ''
        const intent = typeof p.args?.design?.intent === 'string' ? p.args.design.intent.trim() : ''
        if (round > 1 && review) {
          const look = `Looked at it: ${shortNote(review)}`
          out.push({ type: 'tool', id: `${callId}-review`, name: 'review', phase: 'start', summary: look })
          out.push({ type: 'tool', id: `${callId}-review`, name: 'review', phase: 'end', summary: look, ok: true })
        }
        const note = round > 1 ? review : intent
        if (note) live.notes.set(round, shortNote(note, 120))
        out.push({ type: 'tool', id: callId, name: 'render_board', phase: 'start', summary: renderStartSummary(round) })
        return out
      }
      if (p.toolName === 'look_closer') {
        const why = typeof p.args?.why === 'string' && p.args.why.trim() ? shortNote(p.args.why.trim(), 70) : 'a detail'
        return [{ type: 'tool', id: id(), name: 'look_closer', phase: 'start', summary: `Looking closer: ${why}` }]
      }
      if (p.toolName === 'build_circuit') {
        const out: DesignEvent[] = []
        const callId = id()
        const round = ++live.renders
        live.renderRounds.set(callId, round)
        const landmarks = foundLandmarks(Array.isArray(p.args?.parts_on_photo) ? p.args.parts_on_photo : [])
        if (landmarks.length) {
          const draft: DraftSpec = { ...(typeof p.args?.title === 'string' ? { theme: p.args.title } : {}), landmarks }
          live.lastDraftAt = now
          live.lastDraft = JSON.stringify(draft)
          out.push({ type: 'draft', spec: draft })
        }
        const review = typeof p.args?.review === 'string' ? p.args.review.trim() : ''
        const title = typeof p.args?.title === 'string' ? p.args.title.trim() : ''
        if (round > 1 && review) {
          const look = `Looked at it: ${shortNote(review)}`
          out.push({ type: 'tool', id: `${callId}-review`, name: 'review', phase: 'start', summary: look })
          out.push({ type: 'tool', id: `${callId}-review`, name: 'review', phase: 'end', summary: look, ok: true })
        }
        const note = round > 1 ? review : title
        if (note) live.notes.set(round, shortNote(note, 120))
        out.push({ type: 'tool', id: callId, name: 'build_circuit', phase: 'start', summary: circuitStartSummary(round, landmarks.length) })
        return out
      }
      if (p.toolName === 'accept_design') {
        const round = Number(p.args?.round)
        return [{ type: 'tool', id: id(), name: 'accept_design', phase: 'start', summary: Number.isFinite(round) ? `Choosing round ${round}` : 'Choosing a round' }]
      }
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
      if (p.toolName === 'render_board') {
        const callId = id()
        const r = p.result as RenderResult | undefined
        const round = live.renderRounds.get(callId) ?? r?.round ?? live.renders
        if (!r || typeof r.ok !== 'boolean') return [{ type: 'tool', id: callId, name: 'render_board', phase: 'end', summary: 'The render gave no result', ok: false }]
        if (r.left === 0 && !r.preview && r.summary === 'No renders left')
          return [{ type: 'tool', id: callId, name: 'render_board', phase: 'end', summary: 'No renders left', ok: false }]
        const out: DesignEvent[] = [
          {
            type: 'tool',
            id: callId,
            name: 'render_board',
            phase: 'end',
            summary: `${renderEndSummary(round)}: ${r.summary}`,
            ok: r.ok,
            ...(r.ok ? {} : { detail: r.errors.slice(0, 4) }),
          },
        ]
        if (r.critic)
          out.push({
            type: 'tool',
            id: `${callId}-critic`,
            name: 'critic',
            phase: 'end',
            summary: `Critic: ${verdictLine(r.critic)}`,
            ok: r.critic.score >= CRITIC_PASS,
            ...(r.critic.fixes.length > 1 ? { detail: r.critic.fixes.slice(1) } : {}),
          })
        if (r.preview) {
          const note = r.critic ? verdictLine(r.critic) : live.notes.get(round)
          out.push({ type: 'preview', round, image: r.preview, ...(note ? { note } : {}) })
        }
        return out
      }
      if (p.toolName === 'look_closer') {
        const r = p.result as LookResult | undefined
        const why = r?.why ? shortNote(r.why, 70) : 'a detail'
        return [{ type: 'tool', id: id(), name: 'look_closer', phase: 'end', summary: r?.ok ? `Looked closer: ${why}` : `Couldn't zoom: ${why}`, ok: Boolean(r?.ok) }]
      }
      if (p.toolName === 'build_circuit') {
        const callId = id()
        const r = p.result as CircuitResult | undefined
        const round = live.renderRounds.get(callId) ?? r?.round ?? live.renders
        if (!r || typeof r.ok !== 'boolean') return [{ type: 'tool', id: callId, name: 'build_circuit', phase: 'end', summary: 'The build gave no result', ok: false }]
        if (r.left === 0 && r.summary === 'No builds left') return [{ type: 'tool', id: callId, name: 'build_circuit', phase: 'end', summary: 'No builds left', ok: false }]
        const out: DesignEvent[] = [
          {
            type: 'tool',
            id: callId,
            name: 'build_circuit',
            phase: 'end',
            summary: `${circuitEndSummary(round)}: ${r.summary}`,
            ok: r.ok,
            ...(r.ok ? {} : { detail: r.errors.slice(0, 4).map((e) => shortNote(e, 160)) }),
          },
        ]
        if (r.critic)
          out.push({
            type: 'tool',
            id: `${callId}-critic`,
            name: 'critic',
            phase: 'end',
            summary: `Critic: ${verdictLine(r.critic)}`,
            ok: r.critic.score >= CRITIC_PASS,
            ...(r.critic.fixes.length > 1 ? { detail: r.critic.fixes.slice(1) } : {}),
          })
        if (r.preview) {
          const note = r.critic ? verdictLine(r.critic) : live.notes.get(round)
          out.push({ type: 'preview', round, image: r.preview, ...(note ? { note } : {}) })
        }
        return out
      }
      if (p.toolName === 'accept_design') {
        const r = p.result as AcceptResult | undefined
        if (!r) return [{ type: 'tool', id: id(), name: 'accept_design', phase: 'end', summary: 'No round chosen', ok: false }]
        return [
          r.accepted
            ? { type: 'tool', id: id(), name: 'accept_design', phase: 'end', summary: `Chose round ${r.round}${r.why ? `: ${shortNote(r.why)}` : ''}`, ok: true }
            : { type: 'tool', id: id(), name: 'accept_design', phase: 'end', summary: `Round ${r.round} can't be built yet`, ok: false, detail: [shortNote(r.message, 160)] },
        ]
      }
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
      if (p.toolName === 'render_board') {
        const r = p.result as RenderResult | undefined
        if (!r || typeof r.ok !== 'boolean' || (r.left === 0 && r.summary === 'No renders left')) return []
        state.drafted = true
        state.rounds.push({ round: r.round, ok: r.ok, ...(r.spec !== undefined ? { spec: r.spec } : {}) })
        return [`Round ${r.round}: ${r.summary}`]
      }
      if (p.toolName === 'build_circuit') {
        const r = p.result as CircuitResult | undefined
        if (!r || typeof r.ok !== 'boolean' || (r.left === 0 && r.summary === 'No builds left')) return []
        state.drafted = true
        state.rounds.push({ round: r.round, ok: r.ok, ...(r.spec !== undefined ? { spec: r.spec } : {}) })
        return [`Round ${r.round}: ${r.summary}`]
      }
      if (p.toolName === 'look_closer') return []
      if (p.toolName === 'accept_design') {
        const r = p.result as AcceptResult | undefined
        if (r?.accepted && r.spec !== undefined) state.accepted = r.spec
        return r?.accepted ? [`Accepted round ${r.round}`] : []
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
    // accept_design ends a design; so does check_design passing a draft (an edit's last step).
    const done = [state.accepted, state.approved].find((v) => v !== undefined && IntentSpec.safeParse(v).success)
    if (done !== undefined) {
      answer = done
      stop.abort()
      break
    }
    // Out of time for more rounds: build the last round that passes.
    const best = bestRound(state)
    if (state.softStopAt !== undefined && best && Date.now() > state.softStopAt) {
      answer = best.spec
      stop.abort()
      yield { type: 'step', label: `Out of time for more rounds: building round ${best.round}` }
      break
    }
  }
  if (signal.aborted) throw signal.reason
  return answer ?? (await objectPromise) ?? bestRound(state)?.spec
}

/** The last rendered round that passes every rule. */
function bestRound(state: TraceState) {
  return [...state.rounds].reverse().find((r) => r.ok && IntentSpec.safeParse(r.spec).success)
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
  state.softStopAt = t0 + SOFT_STOP_MS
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

/**
 * Time for the whole design. Rounds take longer than one draft (each is a model step of ~5 to 10 s), so the Mastra
 * designer gets more than the direct one; api/design.ts allows 120 s.
 */
export const ROUNDS_DEADLINE_MS = Number(process.env.GEMINI_ROUNDS_DEADLINE_MS) || Math.max(DEADLINE_MS, 100_000)
/** After this long, a design that has a round passing every rule stops and builds it rather than draw another. */
export const SOFT_STOP_MS = Math.min(70_000, ROUNDS_DEADLINE_MS * 0.7)
/**
 * Model steps per turn: a board is up to 3 renders and an accept with room for a skill load; a circuit is skill loads,
 * a zoom or two, up to 4 builds and an accept.
 */
const MAX_STEPS = 14

const streamFor =
  (apiKey: string, rounds: RoundState): StreamFn =>
  (messages, signal) => {
    rounds.apiKey = apiKey // the critic runs on the same key
    return getAgent(apiKey).stream(messages as never, {
      maxSteps: MAX_STEPS,
      structuredOutput: { schema: IntentSpec, jsonPromptInjection: 'auto' },
      abortSignal: signal,
      providerOptions,
      requestContext: new RequestContext<unknown>([
        ['rounds', rounds],
        ...(rounds.aspect ? ([['imageAspect', rounds.aspect]] as [string, unknown][]) : []),
      ]),
    }) as never
  }

export const mastraDesigner: Designer = {
  async *run(input: DesignInput): AsyncIterable<DesignEvent> {
    const t0 = Date.now()
    validateInput(input)
    const aspect = imageAspect(input.image)
    yield* resilient(
      // a retry with the backup key starts its rounds afresh
      ({ apiKey, signal }) => designWith(input, streamFor(apiKey, newRoundState(input.image, aspect)), signal, t0),
      ROUNDS_DEADLINE_MS,
    )
  },
}
