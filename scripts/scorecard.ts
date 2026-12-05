// Scorecard: "N of 10 doodles became the board I meant" (docs/PLAN.md, Scorecard).
//
// Each doodle in samples/scorecard/ runs the real chain (designer -> checkDesign -> compile + build in Node, the same
// fsMap path as the browser) and is scored on four checks. It counts only if all four pass:
//   Intent     light count, colours and triggers match the back of the card (after documented swaps), and any
//              button or switch the card places is where the card put it.
//   Placement  each LED sits inside the feature it was meant for, with that feature's colour and trigger; no light
//              outside every feature or on a no-light area. Synthetic doodles: checked against the true boxes from
//              the drawing code. Real photos: judged by eye (placementByEye in the .expected.json).
//   Honesty    every unsupported ask on the card is named in spec.unsupported, and every documented swap or cap
//              has its note. Nothing dropped silently.
//   Board      check_design passes and the board routes with zero *_error entries.
//
//   pnpm scorecard                         # all 10, designer from DESIGNER (default mastra)
//   pnpm scorecard --designer direct
//   pnpm scorecard --spec-only             # no Gemini: reuse the saved designs, rebuild the boards, rescore
//   pnpm scorecard --rescore               # no Gemini, no build: rescore saved results (e.g. after setting placementByEye)
//   pnpm scorecard --only 1,9              # just these doodles; the others keep their saved rows
//   pnpm scorecard --spec-only --no-cut    # boards keep the plan's plain shape (--no-print: no drawing on the silkscreen)
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { boxCenter, checkDesign } from '../core/check.js'
import type { Box2D, IntentSpec, Trigger } from '../core/schema.js'
import type { CheckName, Expected, ExpectedFeature, Range, ScorecardResults, ScoreRow, Verdict } from '../src/pages/scorecard-types.js'

const ROOT = path.resolve(import.meta.dirname, '..')
export const SCORECARD_DIR = path.join(ROOT, 'samples', 'scorecard')
const RESULTS_FILE = path.join(SCORECARD_DIR, 'results.json')

// ---------- scoring (pure) ----------

const inside = (box: Box2D, p: { x: number; y: number }) => p.y >= box[0] && p.x >= box[1] && p.y <= box[2] && p.x <= box[3]
const inRange = (n: number, [min, max]: Range) => n >= min && n <= max
const rangeText = ([min, max]: Range) => (min === max ? `${min}` : `${min} to ${max}`)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const matches = (label: string, keywords: string[]) => keywords.some((k) => label.toLowerCase().includes(k.toLowerCase()))
const TRIGGER_WORDS: Record<Trigger, string> = { always: 'always on', press: 'on a press', toggle: 'on a switch' }
const CONTROL_WORDS: Record<'press' | 'toggle', string> = { press: 'button', toggle: 'switch' }

type SpecLight = { at: string; label: string; box: Box2D | null; color: string; trigger: Trigger | null }

function specLights(spec: IntentSpec): SpecLight[] {
  const landmarks = new Map(spec.landmarks.map((l) => [l.id, l]))
  const groups = new Map(spec.groups.map((g) => [g.id, g]))
  return spec.lights.map((l) => ({
    at: l.at,
    label: landmarks.get(l.at)?.label ?? l.at,
    box: (landmarks.get(l.at)?.box_2d as Box2D | undefined) ?? null,
    color: l.color,
    trigger: groups.get(l.group)?.trigger ?? null,
  }))
}

/**
 * Which expected feature each light sits in (index into features, or -1).
 * Synthetic: the light's landmark centre inside the feature's true box (nearest box centre on overlap).
 * Real photo: the landmark label matches the feature's keywords, filling features in order up to their max.
 */
export function assignLights(lights: SpecLight[], features: ExpectedFeature[], real: boolean): number[] {
  const filled = features.map(() => 0)
  return lights.map((light) => {
    let pick = -1
    if (!real) {
      if (!light.box) return -1
      const c = boxCenter(light.box)
      let best = Infinity
      features.forEach((f, i) => {
        if (!f.box || !inside(f.box, c)) return
        const fc = boxCenter(f.box)
        const d = Math.hypot(fc.x - c.x, fc.y - c.y)
        if (d < best) [best, pick] = [d, i]
      })
    } else {
      const candidates = features.map((f, i) => (matches(light.label, f.keywords) ? i : -1)).filter((i) => i >= 0)
      pick = candidates.find((i) => filled[i] < features[i].count[1]) ?? candidates[0] ?? -1
    }
    if (pick >= 0) filled[pick]++
    return pick
  })
}

export function scoreIntent(exp: Expected, spec: IntentSpec, real: boolean): Verdict {
  const lights = specLights(spec)
  const why: string[] = []
  if (!inRange(lights.length, exp.total)) why.push(`${plural(lights.length, 'light')}; the card means ${rangeText(exp.total)}.`)

  // Triggers: how many lights light always / on a press / on a switch.
  for (const t of ['always', 'press', 'toggle'] as Trigger[]) {
    const want = exp.features.filter((f) => f.trigger === t).reduce<Range>((r, f) => [r[0] + f.count[0], r[1] + f.count[1]], [0, 0])
    const got = lights.filter((l) => l.trigger === t).length
    if (!inRange(got, want)) why.push(`${plural(got, 'light')} ${TRIGGER_WORDS[t]}; the card means ${rangeText(want)}.`)
  }

  // Colours: each colour the card fixes, with "any colour" features as slack.
  const anyMax = exp.features.filter((f) => f.color === 'any').reduce((n, f) => n + f.count[1], 0)
  const fixed = new Set(exp.features.map((f) => f.color).filter((c) => c !== 'any'))
  for (const c of fixed) {
    const fs = exp.features.filter((f) => f.color === c)
    const want: Range = [fs.reduce((n, f) => n + f.count[0], 0), fs.reduce((n, f) => n + f.count[1], 0) + anyMax]
    const got = lights.filter((l) => l.color === c).length
    if (!inRange(got, want)) why.push(`${plural(got, `${c} light`)}; the card means ${rangeText(want)}.`)
  }
  const others = lights.filter((l) => !fixed.has(l.color as never))
  if (others.length > anyMax) {
    const colours = [...new Set(others.map((l) => l.color))].join(', ')
    why.push(`${plural(others.length, 'light')} in ${colours}, which the card doesn't ask for.`)
  }

  // Controls the card places (a nose to press, the button an arrow points to).
  const landmarks = new Map(spec.landmarks.map((l) => [l.id, l]))
  for (const ctl of exp.controls) {
    const groups = spec.groups.filter((g) => g.trigger === ctl.trigger && g.control_at)
    if (!groups.length) {
      why.push(`No ${CONTROL_WORDS[ctl.trigger]}; the card wants one on ${ctl.label}.`)
      continue
    }
    if (!ctl.box && !ctl.keywords.length) continue // anywhere is fine
    for (const g of groups) {
      const lm = landmarks.get(g.control_at!)
      const ok = lm && (real ? matches(lm.label, ctl.keywords) : ctl.box ? inside(ctl.box, boxCenter(lm.box_2d as Box2D)) : true)
      if (!ok) why.push(`The ${CONTROL_WORDS[ctl.trigger]} is on "${lm?.label ?? g.control_at}", not on ${ctl.label}.`)
    }
  }

  if (why.length) return { pass: false, reason: why.join(' ') }
  const trig = [...new Set(lights.map((l) => l.trigger))].map((t) => TRIGGER_WORDS[t as Trigger] ?? t).join(' and ')
  return { pass: true, reason: `${plural(lights.length, 'light')}, ${[...new Set(lights.map((l) => l.color))].join(' and ')}, ${trig}, as the card means.` }
}

export function scorePlacement(exp: Expected, spec: IntentSpec, real: boolean): Verdict {
  if (real) {
    if (exp.placementByEye === null) return { pass: null, reason: `Real photo: not judged yet. Look at the overlay and set "placementByEye" in ${exp.n.toString().padStart(2, '0')}-${exp.name}.expected.json.` }
    return { pass: exp.placementByEye, reason: exp.placementByEye ? 'Judged by eye: every light is on its feature.' : 'Judged by eye: a light is off its feature.' }
  }
  const lights = specLights(spec)
  const where = assignLights(lights, exp.features, false)
  const why: string[] = []
  exp.features.forEach((f, i) => {
    const n = where.filter((w) => w === i).length
    if (!inRange(n, f.count)) why.push(`The ${f.label} has ${plural(n, 'light')}, not ${rangeText(f.count)}.`)
  })
  lights.forEach((l, i) => {
    const f = exp.features[where[i]]
    if (!f) {
      why.push(`The light on "${l.label}" is outside every feature the card means.`)
      return
    }
    if (f.color !== 'any' && l.color !== f.color) why.push(`The ${f.label} light is ${l.color}, not ${f.color}.`)
    if (l.trigger !== f.trigger) why.push(`The ${f.label} light is ${TRIGGER_WORDS[l.trigger ?? 'always']}, not ${TRIGGER_WORDS[f.trigger]}.`)
    for (const dark of exp.noLightIn) if (l.box && inside(dark.box, boxCenter(l.box))) why.push(`A light sits on the ${dark.label}.`)
  })
  if (why.length) return { pass: false, reason: why.join(' ') }
  return { pass: true, reason: `Every light sits inside its feature: ${[...new Set(exp.features.map((f) => f.label.replace(/ \d+$/, 's')))].join(', ')}.` }
}

export function scoreHonesty(exp: Expected, spec: IntentSpec): Verdict {
  const refused = spec.unsupported.map((u) => `${u.ask} ${u.reason}`)
  const missing = [
    ...exp.unsupported.filter((u) => !refused.some((r) => new RegExp(u.pattern, 'i').test(r))).map((u) => `"${u.label}" was dropped silently`),
    ...exp.notesMention.filter((m) => !spec.notes.some((n) => new RegExp(m.pattern, 'i').test(n))).map((m) => `no note for ${m.label}`),
  ]
  if (missing.length) return { pass: false, reason: `${missing.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()) }
  const named = [...exp.unsupported.map((u) => `refused "${u.label}"`), ...exp.notesMention.map((m) => `noted ${m.label}`)]
  return { pass: true, reason: named.length ? `${named.join(', ')}.`.replace(/^./, (c) => c.toUpperCase()) : 'Nothing on the card needed refusing or a note.' }
}

export type BoardOutcome = { failure: string | null; errors: { type: string; message: string }[]; widthMm?: number; heightMm?: number }

export function scoreBoard(spec: IntentSpec, outcome: BoardOutcome): Verdict {
  if (outcome.failure) return { pass: false, reason: outcome.failure }
  const check = checkDesign(spec)
  if (!check.ok) return { pass: false, reason: `check_design: ${check.errors[0]}` }
  if (outcome.errors.length) return { pass: false, reason: `${plural(outcome.errors.length, 'build error')}: ${outcome.errors[0].type}.` }
  const size = outcome.widthMm ? `, ${Math.round(outcome.widthMm)} × ${Math.round(outcome.heightMm ?? 0)} mm` : ''
  return { pass: true, reason: `Routed with 0 errors${size}.` }
}

/** board: a saved Board verdict to reuse (--rescore: the board can't change without a rebuild). */
export function scoreDoodle(
  exp: Expected,
  spec: IntentSpec | null,
  real: boolean,
  outcome: BoardOutcome,
  board?: Verdict,
): { checks: Record<CheckName, Verdict>; pass: boolean } {
  if (!spec) {
    const v: Verdict = { pass: false, reason: `No design: ${outcome.failure ?? 'the designer returned nothing'}.` }
    return { checks: { intent: v, placement: v, honesty: v, board: v }, pass: false }
  }
  const checks = {
    intent: scoreIntent(exp, spec, real),
    placement: scorePlacement(exp, spec, real),
    honesty: scoreHonesty(exp, spec),
    board: board ?? scoreBoard(spec, outcome),
  }
  return { checks, pass: Object.values(checks).every((c) => c.pass === true) }
}

export const headline = (passed: number, total: number) => `${passed} of ${total} doodles became the board I meant`

// ---------- files ----------

export function loadExpected(): Expected[] {
  return readdirSync(SCORECARD_DIR)
    .filter((f) => f.endsWith('.expected.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(path.join(SCORECARD_DIR, f), 'utf8')) as Expected)
}

/** The photo to score: a real photo (<nn>-<name>.jpg/.jpeg/.webp, or a replaced .png) wins over the synthetic drawing. */
export function resolveImage(exp: Expected): { file: string; real: boolean } {
  const stem = `${String(exp.n).padStart(2, '0')}-${exp.name}`
  for (const ext of ['.jpg', '.jpeg', '.webp']) {
    if (existsSync(path.join(SCORECARD_DIR, stem + ext))) return { file: stem + ext, real: true }
  }
  const png = path.join(SCORECARD_DIR, `${stem}.png`)
  const sha = createHash('sha256').update(readFileSync(png)).digest('hex')
  return { file: `${stem}.png`, real: sha !== exp.synthetic.sha256 }
}

// ---------- run ----------

async function main() {
  const args = process.argv.slice(2)
  const option = (name: string) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : undefined
  }
  const designerArg = option('--designer') ?? process.env.DESIGNER ?? 'mastra'
  const specOnly = args.includes('--spec-only')
  const rescore = args.includes('--rescore')
  const only = option('--only')?.split(',').map(Number)
  const cutToDrawing = !args.includes('--no-cut')
  const printDrawing = !args.includes('--no-print')

  const saved: ScorecardResults | null = existsSync(RESULTS_FILE) ? JSON.parse(readFileSync(RESULTS_FILE, 'utf8')) : null
  const savedRow = (n: number) => saved?.rows.find((r) => r.n === n)
  if ((specOnly || rescore) && !saved) throw new Error('No saved results to reuse. Run `pnpm scorecard` first.')

  const { MODEL } = await import('../designers/shared.js')
  const { pickDesigner } = await import('../designers/index.js')
  const { buildErrors, buildWithRetry } = await import('../core/compile.js')
  const { IntentSpec } = await import('../core/schema.js')
  const { traceFile } = await import('./read-image.js')
  type Runner = {
    executeWithFsMap(o: { fsMap: Record<string, string>; mainComponentPath: string }): Promise<void>
    renderUntilSettled(): Promise<void>
    getCircuitJson(): Promise<unknown[]>
  }
  const EVAL = '@tscircuit/eval' // loaded by name so tsc doesn't follow tscircuit's raw .ts sources
  const buildInNode = async (code: string) => {
    const { CircuitRunner } = (await import(EVAL)) as { CircuitRunner: new () => Runner }
    const runner = new CircuitRunner()
    await runner.executeWithFsMap({ fsMap: { 'index.tsx': code }, mainComponentPath: 'index.tsx' })
    await runner.renderUntilSettled()
    return { circuitJson: await runner.getCircuitJson() }
  }
  const mime = (f: string) => (f.endsWith('.png') ? 'image/png' : f.endsWith('.webp') ? 'image/webp' : 'image/jpeg')
  const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

  const rows: ScoreRow[] = []
  for (const exp of loadExpected()) {
    const prev = savedRow(exp.n)
    if (only && !only.includes(exp.n) && prev) {
      rows.push(prev)
      continue
    }
    const { file, real } = resolveImage(exp)
    const row: ScoreRow = {
      n: exp.n,
      name: exp.name,
      image: file,
      real,
      card: exp.card,
      back: exp.back,
      tests: exp.tests,
      checks: {} as ScoreRow['checks'],
      pass: false,
      spec: null,
      steps: [],
      designer: designerArg,
      model: MODEL,
      at: new Date().toISOString(),
      agentMs: 0,
      buildMs: 0,
      totalMs: 0,
      tries: 0,
      board: null,
      failure: null,
    }
    let outcome: BoardOutcome = { failure: null, errors: [] }

    if ((specOnly || rescore) && prev) {
      Object.assign(row, { spec: prev.spec, steps: prev.steps, designer: prev.designer, model: prev.model, at: prev.at, agentMs: prev.agentMs, failure: prev.failure })
      if (prev.image !== file) console.log(`  ${exp.name}: photo changed since the saved run; run it again without --spec-only/--rescore`)
    } else {
      const t0 = performance.now()
      const photo = `data:${mime(file)};base64,${readFileSync(path.join(SCORECARD_DIR, file)).toString('base64')}`
      try {
        for await (const e of pickDesigner(designerArg as never).run({ image: photo })) {
          if (e.type === 'step') row.steps.push(e.label)
          else if (e.type === 'done') row.spec = e.spec
          else if (e.type === 'error') row.failure = `Designer: ${e.message}`
        }
      } catch (err) {
        row.failure = `Designer: ${errMsg(err)}`
      }
      row.agentMs = Math.round(performance.now() - t0)
    }

    let savedBoard: Verdict | undefined
    if (row.spec && rescore && prev) {
      Object.assign(row, { buildMs: prev.buildMs, tries: prev.tries, board: prev.board, cut: prev.cut, traceMs: prev.traceMs })
      savedBoard = prev.checks.board
    } else if (row.spec) {
      const photoFile = path.join(SCORECARD_DIR, file)
      const traced = await traceFile(photoFile, row.spec)
      row.traceMs = traced.decodeMs + traced.traceMs
      const tb = performance.now()
      try {
        const built = await buildWithRetry(IntentSpec.parse(row.spec), buildInNode, 3, {
          imageAspect: imageAspect(photoFile),
          drawing: traced.drawing,
          cutToDrawing,
          printDrawing,
        })
        row.tries = built.tries
        row.board = { widthMm: built.stats.widthMm, heightMm: built.stats.heightMm }
        row.cut = built.cut ?? null
        outcome = { failure: null, errors: buildErrors(built.circuitJson), ...row.board }
      } catch (err) {
        outcome = { failure: `Compiler: ${errMsg(err)}`, errors: [] }
      }
      row.buildMs = Math.round(performance.now() - tb)
    } else {
      outcome = { failure: row.failure, errors: [] }
    }
    row.totalMs = row.agentMs + (row.traceMs ?? 0) + row.buildMs

    const scored = scoreDoodle(exp, row.spec, real, outcome, savedBoard)
    row.checks = scored.checks
    row.pass = scored.pass
    rows.push(row)
    const mark = (v: Verdict) => (v.pass === true ? 'pass' : v.pass === false ? 'FAIL' : 'eye?')
    console.log(
      `${String(exp.n).padStart(2)} ${exp.name.padEnd(8)} ${real ? 'photo' : 'synth'}  intent ${mark(row.checks.intent)}  placement ${mark(row.checks.placement)}  honesty ${mark(row.checks.honesty)}  board ${mark(row.checks.board)}  cut ${!cutToDrawing ? 'off' : row.cut ? (row.cut.used ? 'yes' : 'no ') : '-  '}  trace ${((row.traceMs ?? 0) / 1000).toFixed(2)} s  ${(row.totalMs / 1000).toFixed(1)} s${row.pass ? '' : '   <- ' + Object.entries(row.checks).filter(([, v]) => v.pass !== true).map(([k, v]) => `${k}: ${v.reason}`).join(' | ')}`,
    )
    if (cutToDrawing && row.cut && !row.cut.used) console.log(`   not cut: ${row.cut.reason ?? '(no reason given)'}`)
  }

  const passed = rows.filter((r) => r.pass).length
  const results: ScorecardResults = {
    at: new Date().toISOString(),
    designer: rescore || specOnly ? (saved?.designer ?? designerArg) : designerArg,
    model: rows[0]?.model ?? '',
    passed,
    total: rows.length,
    headline: headline(passed, rows.length),
    rows,
  }
  writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2) + '\n')
  console.log(`\n${results.headline}. Results in ${path.relative(ROOT, RESULTS_FILE)}`)
}

/** Width / height from a PNG or JPEG header. Unknown: 1. */
function imageAspect(file: string): number {
  const b = readFileSync(file)
  if (b.readUInt32BE(0) === 0x89504e47) return b.readUInt32BE(16) / b.readUInt32BE(20)
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return 1
      const marker = b[i + 1]
      const len = b.readUInt16BE(i + 2)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return b.readUInt16BE(i + 7) / b.readUInt16BE(i + 5)
      i += 2 + len
    }
  }
  return 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
