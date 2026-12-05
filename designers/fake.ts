// DESIGNER=fake: a believable live run over fixtures/cat.json, no AI call. For UI work.
// Same events as a real run, in the real order: skill load, thought summaries, the plan forming landmark by landmark,
// a check_design that fails (a real error from checkDesign), the design-review fix, a passing check, then done.
// A change (input.current) gets a short run that ends with input.current unchanged.
import { checkDesign } from '../core/check.js'
import type { Designer, DesignEvent, DesignInput, DraftSpec } from '../core/designer.js'
import { checkEndSummary, checkStartSummary } from '../core/live.js'
import { IntentSpec } from '../core/schema.js'
import cat from '../fixtures/cat.json' with { type: 'json' }
import { FIXING_LABEL, checkLabel, draftLabel, fixedLabel, specLabel, startLabel } from './shared.js'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const THOUGHTS = [
  `**Reading the sketch**

A round face with two pointed ears, two almond eyes and a small triangle nose. The whiskers are thin strokes, decoration rather than places for parts, so the board follows the round outline of the face.`,
  `**Picking the lights**

The eyes are where the lights belong: one LED in each. Pink eyes would look best, but a pink LED needs more voltage than a coin cell gives, so both eyes are red and the note says why.`,
  `**Choosing a control**

One button can light both eyes together. I'll put it just under the left eye, where there is room, and press it to turn the eyes on.`,
]
const FIX_THOUGHT = `**Moving the button**

The check is right: a button can't share a spot with a light. The nose is free and sits between the eyes, so the button goes there and pressing the nose lights both eyes.`

/** A thought arrives a few words at a time, like a model writing it. */
async function* stream(text: string, newPara: boolean): AsyncGenerator<DesignEvent> {
  const words = text.split(/(?<=\s)/)
  for (let i = 0; i < words.length; i += 5) {
    await wait(50)
    yield { type: 'thought', text: (i === 0 && newPara ? '\n\n' : '') + words.slice(i, i + 5).join('') }
  }
}

function* check(n: number, plan: unknown, revised: boolean): Generator<DesignEvent, ReturnType<typeof checkDesign>> {
  const r = checkDesign(plan)
  yield { type: 'tool', id: `check-${n}`, name: 'check_design', phase: 'start', summary: checkStartSummary(plan, revised) }
  return r
}
const checkEnd = (n: number, r: ReturnType<typeof checkDesign>): DesignEvent => ({
  type: 'tool',
  id: `check-${n}`,
  name: 'check_design',
  phase: 'end',
  summary: checkEndSummary(r),
  ok: r.ok,
  ...(r.ok ? {} : { detail: r.errors }),
})

async function* newDesign(input: DesignInput, t0: number): AsyncGenerator<DesignEvent> {
  const final = IntentSpec.parse(cat)
  yield { type: 'step', label: startLabel(input) }

  await wait(120)
  yield { type: 'tool', id: 'skill-1', name: 'skill', phase: 'start', summary: 'Loading the reading-doodles skill' }
  await wait(380)
  yield { type: 'tool', id: 'skill-1', name: 'skill', phase: 'end', summary: 'Loaded reading-doodles', ok: true }
  yield { type: 'step', label: 'Loaded reading-doodles' }

  for (const [i, t] of THOUGHTS.entries()) {
    if (i > 0) await wait(160)
    yield* stream(t, i > 0)
  }

  // The plan forms: the outline, each landmark, then the lights and the (flawed) group.
  const flawed: DraftSpec = { theme: final.theme, shape: final.shape, landmarks: [] }
  await wait(200)
  yield { type: 'draft', spec: { ...flawed } }
  for (const l of final.landmarks) {
    await wait(280)
    flawed.landmarks = [...(flawed.landmarks ?? []), l]
    yield { type: 'draft', spec: { ...flawed } }
  }
  await wait(260)
  flawed.lights = final.lights
  yield { type: 'draft', spec: { ...flawed } }
  await wait(220)
  flawed.groups = [{ ...final.groups[0], control_at: 'left_eye' }]
  flawed.notes = final.notes
  flawed.unsupported = []
  yield { type: 'draft', spec: { ...flawed } }
  yield { type: 'step', label: draftLabel(flawed) ?? 'Drafted a design' }

  await wait(120)
  const first = yield* check(1, flawed, false)
  await wait(420)
  yield checkEnd(1, first)
  yield { type: 'step', label: checkLabel(first) }

  yield { type: 'step', label: FIXING_LABEL }
  await wait(100)
  yield { type: 'tool', id: 'skill-2', name: 'skill', phase: 'start', summary: 'Loading the design-review skill' }
  await wait(300)
  yield { type: 'tool', id: 'skill-2', name: 'skill', phase: 'end', summary: 'Loaded design-review', ok: true }
  yield* stream(FIX_THOUGHT, true)

  await wait(240)
  yield { type: 'draft', spec: { ...flawed, groups: final.groups } }
  await wait(120)
  const second = yield* check(2, final, true)
  await wait(360)
  yield checkEnd(2, second)
  yield { type: 'step', label: second.ok ? fixedLabel(first.errors.length) : checkLabel(second) }

  await wait(250)
  yield { type: 'step', label: specLabel(final) }
  yield { type: 'done', spec: final, ms: Date.now() - t0 }
}

async function* change(input: DesignInput & { current: IntentSpec }, t0: number): AsyncGenerator<DesignEvent> {
  const spec = IntentSpec.parse(input.current)
  yield { type: 'step', label: startLabel(input) }
  const asked = input.text?.trim()
  yield* stream(
    `**Reading the change**

${asked ? `The note asks: “${asked}”. ` : ''}The board keeps its shape and its ${spec.landmarks.length} landmarks; only the lights and groups the note is about change.`,
    false,
  )
  await wait(200)
  const { theme, shape, landmarks, notes, unsupported } = spec
  yield { type: 'draft', spec: { theme, shape, landmarks } }
  await wait(260)
  yield { type: 'draft', spec: { theme, shape, landmarks, lights: spec.lights, groups: spec.groups, notes, unsupported } }
  await wait(120)
  const r = yield* check(1, spec, true)
  await wait(340)
  yield checkEnd(1, r)
  yield { type: 'step', label: checkLabel(r) }
  await wait(200)
  yield { type: 'step', label: specLabel(spec) }
  yield { type: 'done', spec, ms: Date.now() - t0 }
}

export const fakeDesigner: Designer = {
  async *run(input): AsyncIterable<DesignEvent> {
    const t0 = Date.now()
    if (input.current) yield* change({ ...input, current: input.current }, t0)
    else yield* newDesign(input, t0)
  },
}
