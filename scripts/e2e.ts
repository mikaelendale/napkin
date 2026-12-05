// End to end on real AI output: photo -> designer -> checkDesign -> compile + build (Node, same fsMap path as the browser).
// Writes samples/results/<name>.json and prints one line per doodle. Becomes the scorecard runner (Phase 4)
// and the replay cache (Phase 3).
//
//   pnpm e2e                                  # every samples/*.png|jpg, designer from DESIGNER (default mastra)
//   pnpm e2e samples/test-cat.png --designer direct
//   pnpm e2e --spec-only                      # skip the AI: rebuild from the saved specs in samples/results/
//   pnpm e2e samples/test-cat.png --repeat 3  # run each doodle 3 times (results in samples/results/repeat/), print timing spread
//   pnpm e2e --spec-only --no-cut             # keep the plan's plain shape (the drawing still goes on the silkscreen)
//   pnpm e2e --spec-only --no-print           # cut to the drawing, but leave the silkscreen bare
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { checkDesign, type CheckResult } from '../core/check.js'
import { buildErrors, buildWithRetry, type BuildError } from '../core/compile.js'
import type { DesignEvent } from '../core/designer.js'
import { IntentSpec } from '../core/schema.js'
import { pickDesigner, type DesignerName } from '../designers/index.js'
import { MODEL } from '../designers/shared.js'
import { traceFile } from './read-image.js'

export type E2EResult = {
  name: string
  image: string // path relative to the project root
  designer: DesignerName
  model: string
  at: string // ISO time of the run
  steps: string[]
  spec: IntentSpec | null
  check: CheckResult | null
  stats: { leds: number; groups: number; currentMa: number; widthMm: number; heightMm: number } | null
  tries: number
  scale: number
  imageAspect: number // photo width / height, passed to the compiler
  nudged: string[]
  /** Board cut to the traced drawing? If not, why. Null when nothing was built. */
  cut: { used: boolean; reason?: string; source?: 'design' } | null
  traceMs: number // decoding the photo and tracing the doodle (in the browser this runs while the plan is on screen)
  errors: BuildError[] // *_error entries from the final build (empty = board is good)
  failure: string | null // designer or compiler exception, if any
  code: string | null // tscircuit index.tsx of the final build, for replay
  agentMs: number
  buildMs: number
  totalMs: number
}

const ROOT = path.resolve(import.meta.dirname, '..')
const SAMPLES = path.join(ROOT, 'samples')
const RESULTS = path.join(SAMPLES, 'results')

// ---------- args ----------

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const designerArg = (option('--designer') ?? process.env.DESIGNER ?? 'mastra') as DesignerName
const specOnly = flag('--spec-only')
const cutToDrawing = !flag('--no-cut')
const printDrawing = !flag('--no-print')
const repeat = Math.max(1, Number(option('--repeat') ?? 1) || 1)
const optionValues = new Set([option('--designer'), option('--repeat')].filter(Boolean))
let images = args.filter((a) => !a.startsWith('--') && !optionValues.has(a))
if (!images.length) {
  images = readdirSync(SAMPLES)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .sort()
    .map((f) => path.join(SAMPLES, f))
}

// ---------- Node build, the same contract as the browser worker ----------

type Runner = {
  executeWithFsMap(o: { fsMap: Record<string, string>; mainComponentPath: string }): Promise<void>
  renderUntilSettled(): Promise<void>
  getCircuitJson(): Promise<unknown[]>
}
const EVAL = '@tscircuit/eval' // loaded by name so tsc doesn't follow tscircuit's raw .ts sources
const { CircuitRunner } = (await import(EVAL)) as { CircuitRunner: new () => Runner }

async function buildInNode(code: string): Promise<{ circuitJson: unknown[] }> {
  const runner = new CircuitRunner()
  await runner.executeWithFsMap({ fsMap: { 'index.tsx': code }, mainComponentPath: 'index.tsx' })
  await runner.renderUntilSettled()
  return { circuitJson: (await runner.getCircuitJson()) as unknown[] }
}

// ---------- run ----------

const mime = (file: string) => {
  const ext = path.extname(file).toLowerCase()
  return ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
}
const dataUrl = (file: string) => `data:${mime(file)};base64,${readFileSync(file).toString('base64')}`

/** Width / height from the PNG or JPEG header (rounded_rect boards follow the photo's aspect). Unknown: 1. */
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
const nameOf = (file: string) => path.basename(file).replace(/\.[^.]+$/, '')
const resultPath = (name: string) => path.join(RESULTS, `${name}.json`)
const REPEATS = path.join(RESULTS, 'repeat')
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

async function runOne(file: string): Promise<E2EResult> {
  const name = nameOf(file)
  const r: E2EResult = {
    name,
    image: path.relative(ROOT, path.resolve(file)),
    designer: designerArg,
    model: MODEL,
    at: new Date().toISOString(),
    steps: [],
    spec: null,
    check: null,
    stats: null,
    tries: 0,
    scale: 1,
    imageAspect: imageAspect(file),
    nudged: [],
    cut: null,
    traceMs: 0,
    errors: [],
    failure: null,
    code: null,
    agentMs: 0,
    buildMs: 0,
    totalMs: 0,
  }
  const t0 = performance.now()

  // 1. design (or reuse the saved spec)
  if (specOnly) {
    const prev = JSON.parse(readFileSync(resultPath(name), 'utf8')) as E2EResult
    if (!prev.spec) throw new Error(`${name}: no saved spec to rebuild`)
    Object.assign(r, { designer: prev.designer, model: prev.model, steps: prev.steps, spec: prev.spec, agentMs: prev.agentMs })
  } else {
    const ta = performance.now()
    try {
      for await (const e of pickDesigner(designerArg).run({ image: dataUrl(file) }) as AsyncIterable<DesignEvent>) {
        if (e.type === 'step') r.steps.push(e.label)
        else if (e.type === 'tool' && e.phase === 'end' && process.env.E2E_VERBOSE)
          console.log(`  ${((performance.now() - ta) / 1000).toFixed(1)}s ${e.name}: ${e.summary}`)
        else if (e.type === 'preview' && process.env.PREVIEW_DIR) {
          // Each design round's picture, as the model saw it: PREVIEW_DIR=dir pnpm e2e ...
          const m = /^data:image\/(\w+);base64,(.*)$/.exec(e.image)
          if (m) writeFileSync(`${process.env.PREVIEW_DIR}/${name}-r${e.round}.${m[1]}`, Buffer.from(m[2], 'base64'))
          console.log(`  round ${e.round}${e.note ? `: ${e.note}` : ''}`)
        } else if (e.type === 'done') r.spec = e.spec
        else if (e.type === 'error') r.failure = `designer: ${e.message}`
      }
    } catch (err) {
      r.failure = `designer: ${errMsg(err)}`
    }
    r.agentMs = Math.round(performance.now() - ta)
  }
  if (!r.spec) {
    r.failure ??= 'designer: no spec returned'
    r.totalMs = Math.round(performance.now() - t0)
    return r
  }

  // 2. check
  r.check = checkDesign(r.spec, { imageAspect: r.imageAspect })

  // 3. compile + build (even if check has errors: the compiler must still not crash on what the agent sends)
  const circuit = IntentSpec.safeParse(r.spec).data?.circuit
  if (circuit) {
    // A drawn circuit: build the agent's own code, as the app does.
    const tb = performance.now()
    try {
      const { circuitJson } = await buildInNode(circuit.code)
      const cj = circuitJson as { type?: string; ftype?: string; width?: number; height?: number }[]
      const pcb = cj.find((e) => e.type === 'pcb_board')
      Object.assign(r, {
        stats: { leds: cj.filter((e) => e.ftype === 'simple_led').length, groups: 0, currentMa: 0, widthMm: Number(pcb?.width ?? 0), heightMm: Number(pcb?.height ?? 0) },
        tries: 1,
        scale: 1,
        nudged: [],
        cut: null,
        errors: buildErrors(circuitJson),
        code: circuit.code,
      })
      if (process.env.PREVIEW_DIR) {
        const { schematicPng, pcbPng } = await import('../designers/circuit.js')
        const name = path.basename(file, path.extname(file))
        const [sch, board] = await Promise.all([schematicPng(circuitJson as never), pcbPng(circuitJson as never)])
        if (sch) writeFileSync(path.join(process.env.PREVIEW_DIR, `${name}-schematic.png`), Buffer.from(sch, 'base64'))
        if (board) writeFileSync(path.join(process.env.PREVIEW_DIR, `${name}-pcb.png`), Buffer.from(board, 'base64'))
      }
    } catch (err) {
      r.failure = `circuit build: ${errMsg(err)}`
    }
    r.traceMs = 0
    r.buildMs = Math.round(performance.now() - tb)
    r.totalMs = specOnly ? r.agentMs + r.buildMs : Math.round(performance.now() - t0)
    return r
  }
  const traced = await traceFile(file, r.spec)
  r.traceMs = traced.decodeMs + traced.traceMs
  const tb = performance.now()
  try {
    const built = await buildWithRetry(IntentSpec.parse(r.spec), buildInNode, 3, {
      imageAspect: r.imageAspect,
      drawing: traced.drawing,
      cutToDrawing,
      printDrawing,
    })
    Object.assign(r, {
      stats: built.stats,
      tries: built.tries,
      scale: built.scale,
      nudged: built.netlist.nudged,
      cut: built.cut ?? (traced.drawing ? null : { used: false, reason: "The drawing couldn't be traced." }),
      errors: buildErrors(built.circuitJson),
      code: built.code,
    })
  } catch (err) {
    r.failure = `compile: ${errMsg(err)}`
  }
  r.buildMs = Math.round(performance.now() - tb)
  // doodle to board: agent + build (with --spec-only the agent time is the saved one)
  r.totalMs = specOnly ? r.agentMs + r.traceMs + r.buildMs : Math.round(performance.now() - t0)
  return r
}

mkdirSync(RESULTS, { recursive: true })
const pad = (s: string | number, n: number) => String(s).padEnd(n)
const looks = [cutToDrawing ? '' : 'no cut', printDrawing ? '' : 'no print'].filter(Boolean).join(', ')
console.log(`designer ${designerArg}${specOnly ? ' (saved specs)' : ''}, model ${MODEL}, ${images.length} doodle(s)${looks ? `, ${looks}` : ''}`)
console.log(`${pad('doodle', 18)}${pad('lights', 8)}${pad('groups', 8)}${pad('check', 10)}${pad('errors', 8)}${pad('tries', 7)}${pad('cut', 8)}${pad('agent s', 9)}${pad('trace s', 9)}${pad('build s', 9)}total s`)

let bad = 0
let runs = 0
const spread = new Map<string, number[]>() // name -> agent seconds per run
if (repeat > 1) mkdirSync(REPEATS, { recursive: true })
for (const file of images) {
  for (let i = 1; i <= repeat; i++) {
    const r = await runOne(file)
    runs++
    writeFileSync(repeat > 1 ? path.join(REPEATS, `${r.name}-${i}.json`) : resultPath(r.name), JSON.stringify(r, null, 2) + '\n')
    spread.set(r.name, [...(spread.get(r.name) ?? []), r.agentMs / 1000])
    const checkCol = r.check ? (r.check.ok ? 'ok' : `${r.check.errors.length} err`) : '-'
    const cutCol = !cutToDrawing ? 'off' : r.cut ? (r.cut.used ? (r.cut.source === 'design' ? 'design' : 'trace') : 'no') : '-'
    console.log(
      `${pad(repeat > 1 ? `${r.name}#${i}` : r.name, 18)}${pad(r.spec?.lights.length ?? '-', 8)}${pad(r.spec?.groups.length ?? '-', 8)}${pad(checkCol, 10)}${pad(r.failure ? 'FAIL' : r.errors.length, 8)}${pad(r.tries, 7)}${pad(cutCol, 8)}` +
        `${pad((r.agentMs / 1000).toFixed(1), 9)}${pad((r.traceMs / 1000).toFixed(2), 9)}${pad((r.buildMs / 1000).toFixed(1), 9)}${(r.totalMs / 1000).toFixed(1)}`,
    )
    if (cutToDrawing && r.cut && !r.cut.used) console.log(`  not cut: ${r.cut.reason ?? '(no reason given)'}`)
    if (r.failure) console.log(`  ${r.failure}`)
    for (const e of r.errors.slice(0, 3)) console.log(`  ${e.type}: ${e.message.slice(0, 160)}`)
    if (r.check && !r.check.ok) for (const e of r.check.errors.slice(0, 3)) console.log(`  check: ${e.slice(0, 160)}`)
    if (r.failure || r.errors.length) bad++
  }
}
if (repeat > 1) {
  console.log('\nagent seconds per doodle (min / mean / max):')
  for (const [name, s] of spread) {
    const mean = s.reduce((a, b) => a + b, 0) / s.length
    console.log(`${pad(name, 18)}${Math.min(...s).toFixed(1)} / ${mean.toFixed(1)} / ${Math.max(...s).toFixed(1)}`)
  }
}
console.log(`${runs - bad}/${runs} became a board with 0 errors. Results in ${path.relative(ROOT, repeat > 1 ? REPEATS : RESULTS)}/`)
process.exit(bad ? 1 : 0)
