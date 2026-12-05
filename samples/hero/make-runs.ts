// Saves a real run for each hero sample, so "Try a sample" still works if Gemini fails on stage.
// Photo -> designer (live) -> checkDesign -> compile -> build in Node, written to samples/hero/<id>.run.json.
// Run it after swapping a hero photo:
//   pnpm exec tsx --env-file=.env.local samples/hero/make-runs.ts [cat robot heart] [--designer mastra|direct]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { checkDesign } from '../../core/check.js'
import { buildWithRetry } from '../../core/compile.js'
import type { DesignEvent } from '../../core/designer.js'
import { IntentSpec } from '../../core/schema.js'
import { MODEL, pickDesigner, type DesignerName } from '../../designers/index.js'

const DIR = import.meta.dirname
const PHOTO = /^(cat|robot|heart)\.(png|jpe?g|webp)$/i

type Runner = {
  executeWithFsMap(o: { fsMap: Record<string, string>; mainComponentPath: string }): Promise<void>
  renderUntilSettled(): Promise<void>
  getCircuitJson(): Promise<unknown[]>
}
const EVAL = '@tscircuit/eval'
const { CircuitRunner } = (await import(EVAL)) as { CircuitRunner: new () => Runner }

async function buildInNode(code: string) {
  const runner = new CircuitRunner()
  await runner.executeWithFsMap({ fsMap: { 'index.tsx': code }, mainComponentPath: 'index.tsx' })
  await runner.renderUntilSettled()
  return { circuitJson: await runner.getCircuitJson() }
}

/** Width and height from a PNG or JPEG header. */
function imageSize(buf: Buffer): { width: number; height: number } {
  if (buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
  let i = 2
  while (i < buf.length) {
    const marker = buf[i + 1]
    const len = buf.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) }
    }
    i += 2 + len
  }
  throw new Error('unknown image format')
}

const args = process.argv.slice(2)
const flag = args.indexOf('--designer')
const designer = (flag >= 0 ? args[flag + 1] : 'mastra') as DesignerName
const only = args.filter((a, i) => !a.startsWith('--') && (flag < 0 || i !== flag + 1))

for (const file of readdirSync(DIR).filter((f) => PHOTO.test(f))) {
  const id = file.replace(/\.[^.]+$/, '').toLowerCase()
  if (only.length && !only.includes(id)) continue
  const bytes = readFileSync(path.join(DIR, file))
  const { width, height } = imageSize(bytes)
  const mime = file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
  const image = `data:${mime};base64,${bytes.toString('base64')}`

  const t0 = performance.now()
  const steps: { label: string; at: number }[] = []
  let spec: IntentSpec | undefined
  let agentMs = 0
  for await (const e of pickDesigner(designer).run({ image }) as AsyncIterable<DesignEvent>) {
    const at = Math.round(performance.now() - t0)
    if (e.type === 'step') steps.push({ label: e.label, at })
    if (e.type === 'done') {
      spec = e.spec
      agentMs = at
    }
    if (e.type === 'error') throw new Error(`${id}: ${e.message}`)
  }
  if (!spec) throw new Error(`${id}: no design`)
  const check = checkDesign(spec)
  if (!check.ok) throw new Error(`${id}: ${check.errors.join(' ')}`)

  const b0 = performance.now()
  const built = await buildWithRetry(IntentSpec.parse(spec), buildInNode, 3, { imageAspect: width / height })
  const buildMs = Math.round(performance.now() - b0)
  const run = {
    version: 1,
    id,
    photo: file,
    photoBytes: bytes.length,
    width,
    height,
    designer,
    model: MODEL,
    savedAt: new Date().toISOString(),
    steps,
    spec,
    agentMs,
    board: {
      code: built.code,
      circuitJson: built.circuitJson,
      errors: built.errors.map((e) => e.message),
      stats: built.stats,
      tries: built.tries,
      scale: built.scale,
      ms: buildMs,
    },
  }
  writeFileSync(path.join(DIR, `${id}.run.json`), JSON.stringify(run))
  console.log(`${id}: ${spec.lights.length} lights, ${spec.groups.length} groups, ${run.board.errors.length} errors, agent ${(agentMs / 1000).toFixed(1)} s, build ${(buildMs / 1000).toFixed(1)} s`)
}
