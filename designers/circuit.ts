// A drawn schematic, built as its real circuit on the server: the agent writes tscircuit code, build_circuit runs it
// here (@tscircuit/eval in Node: parts auto-placed and auto-routed, about 3 s for a small circuit), and the agent gets
// back the errors, the parts as built, and two pictures to compare with the drawing: the schematic and the PCB.
// The app later builds the accepted code again in the browser for the 3D board and the factory files.
import { convertCircuitJsonToPcbSvg, convertCircuitJsonToSchematicSvg } from 'circuit-to-svg'
import type { Box2D, CircuitPart, IntentSpec } from '../core/schema.js'
import { svgToPng, toBase64 } from './render-png.js'

/** A circuit build that runs longer than this is given up (the autorouter on a dense board). */
const BUILD_TIMEOUT_MS = 30_000
/** The app's preview stays under this (it goes down the NDJSON stream). */
const PREVIEW_MAX_BYTES = 60_000

// biome-ignore lint: circuit JSON is a large union.
type El = Record<string, any>

export type CircuitBuild = {
  /** It ran and has no `*_error` entries. */
  ok: boolean
  /** Plain error lines, deduplicated, at most 10. */
  errors: string[]
  warnings: number
  parts: CircuitPart[]
  /** Connections written (source traces) and copper traces the router drew. */
  connections: number
  routed: number
  board?: { width: number; height: number }
  ms: number
  circuitJson: El[]
}

/** Code fences off, a bare <board> wrapped as a module, React imports dropped (the runner provides JSX). */
export function normalizeCode(raw: string): { code: string; problem?: string } {
  let code = raw.trim().replace(/^```[a-z]*\s*\n?/i, '').replace(/\n?```\s*$/, '').trim()
  const imports = code.match(/^\s*import\s.+$/gm) ?? []
  const foreign = imports.filter((l) => !/from\s+["'](react|tscircuit)["']/.test(l))
  if (foreign.length) return { code, problem: `Only tscircuit's built-in elements can be used: remove ${foreign.map((l) => l.trim()).join('; ')}.` }
  code = code.replace(/^\s*import\s.+$/gm, '').trim()
  if (!/<board[\s>]/.test(code)) return { code, problem: 'The code has no <board>. Write export default () => (<board>…</board>).' }
  if (!/export\s+default/.test(code)) code = `export default () => (\n${code}\n)`
  return { code: `${code}\n` }
}

const KIND: Record<string, string> = {
  simple_resistor: 'resistor',
  simple_capacitor: 'capacitor',
  simple_led: 'LED',
  simple_diode: 'diode',
  simple_battery: 'battery',
  simple_switch: 'switch',
  simple_push_button: 'push button',
  simple_transistor: 'transistor',
  simple_mosfet: 'MOSFET',
  simple_chip: 'chip',
  simple_potentiometer: 'potentiometer',
  simple_inductor: 'inductor',
  simple_crystal: 'crystal',
  simple_resonator: 'resonator',
  simple_fuse: 'fuse',
  simple_pin_header: 'pin header',
  simple_connector: 'connector',
  simple_voltage_source: 'voltage source',
  simple_test_point: 'test point',
  simple_op_amp: 'op-amp',
  simple_power_source: 'battery',
}

function partOf(c: El): CircuitPart {
  const kind = KIND[c.ftype] ?? String(c.ftype ?? 'part').replace(/^simple_/, '').replace(/_/g, ' ')
  const value =
    c.display_resistance ??
    c.display_capacitance ??
    c.display_inductance ??
    c.display_max_resistance ??
    (c.ftype === 'simple_led' ? c.color : undefined) ??
    (typeof c.voltage === 'number' ? `${c.voltage} V` : undefined) ??
    (c.transistor_type ? String(c.transistor_type).toUpperCase() : undefined) ??
    (c.mosfet_mode ? `${c.channel_type ?? ''} ${c.mosfet_mode}`.trim() : undefined) ??
    c.manufacturer_part_number ??
    (typeof c.pin_count === 'number' ? `${c.pin_count} pins` : undefined)
  return { ref: String(c.name ?? '?'), kind, ...(value !== undefined && value !== '' ? { value: String(value) } : {}) }
}

const OUTSIDE = /outside board boundaries/i
/** Room added around a self-sized board whose parts poke past its edge, mm. */
const MARGIN_MM = 4

/**
 * Run the code in Node and read back what was built. Never throws: a failure is an error line. A self-sized board
 * (no width, height or outline) whose parts poke past its edge is built once more with a margin all round.
 */
export async function buildCircuit(raw: string): Promise<CircuitBuild & { code: string }> {
  const t0 = performance.now()
  const first = await buildOnce(raw)
  const attrs = /<board([^>]*)>/.exec(first.code)?.[1] ?? ''
  const selfSized = !/\b(width|height|outline)\s*=/.test(attrs)
  if (!first.board || !selfSized || !first.errors.some((e) => OUTSIDE.test(e))) return first
  const w = Math.ceil(first.board.width + 2 * MARGIN_MM)
  const h = Math.ceil(first.board.height + 2 * MARGIN_MM)
  const again = await buildOnce(first.code.replace(/<board([^>]*)>/, `<board width="${w}mm" height="${h}mm"$1>`))
  return { ...again, ms: Math.round(performance.now() - t0) }
}

async function buildOnce(raw: string): Promise<CircuitBuild & { code: string }> {
  const t0 = performance.now()
  const { code, problem } = normalizeCode(raw)
  const empty = { warnings: 0, parts: [], connections: 0, routed: 0, circuitJson: [] }
  if (problem) return { ok: false, errors: [problem], ms: 0, code, ...empty }
  let cj: El[] = []
  let thrown: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const { CircuitRunner } = await import('@tscircuit/eval')
    const runner = new CircuitRunner()
    await Promise.race([
      (async () => {
        await runner.executeWithFsMap({ fsMap: { 'index.tsx': code }, mainComponentPath: 'index.tsx' })
        await runner.renderUntilSettled()
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`the build took over ${BUILD_TIMEOUT_MS / 1000} s; use fewer parts or a bigger board`)), BUILD_TIMEOUT_MS)
      }),
    ])
    cj = (await runner.getCircuitJson()) as El[]
  } catch (err) {
    thrown = err instanceof Error ? err.message : String(err)
  } finally {
    clearTimeout(timer)
  }
  const errorLines = cj
    .filter((e) => typeof e?.type === 'string' && e.type.endsWith('_error'))
    .map((e) => `${e.type}: ${String(e.message ?? '').trim()}`)
  const errors = [...new Set([...(thrown ? [`The code didn't run: ${thrown.split('\n')[0].slice(0, 300)}`] : []), ...errorLines])].slice(0, 10)
  const board = cj.find((e) => e.type === 'pcb_board')
  return {
    ok: !thrown && cj.length > 0 && errorLines.length === 0,
    errors: errors.length || cj.length ? errors : ['The code built nothing.'],
    warnings: cj.filter((e) => typeof e?.type === 'string' && e.type.endsWith('_warning')).length,
    parts: cj.filter((e) => e.type === 'source_component').map(partOf),
    connections: cj.filter((e) => e.type === 'source_trace').length,
    routed: cj.filter((e) => e.type === 'pcb_trace').length,
    ...(board ? { board: { width: Number(board.width), height: Number(board.height) } } : {}),
    ms: Math.round(performance.now() - t0),
    circuitJson: cj,
    code,
  }
}

/** The schematic as built, for the model to hold against the drawing. PNG base64. */
export async function schematicPng(cj: El[], width = 900): Promise<string | undefined> {
  try {
    const svg = convertCircuitJsonToSchematicSvg(cj as never, { width: 1200, height: 800 } as never)
    const png = await svgToPng(svg, { text: true, width })
    return png ? toBase64(png) : undefined
  } catch {
    return undefined
  }
}

/** The PCB, top view: green solder mask, copper, white legend. PNG base64. */
export async function pcbPng(cj: El[], width = 700): Promise<string | undefined> {
  try {
    const svg = convertCircuitJsonToPcbSvg(cj as never, {
      width: 1000,
      height: 750,
      showSolderMask: true,
      backgroundColor: '#ecebe6',
      colorOverrides: { substrate: '#1f6b46', boardOutline: '#0f3f28', silkscreen: { top: '#f6f6f0', bottom: '#f6f6f0' } },
    } as never)
    const png = await svgToPng(svg, { text: true, width })
    return png ? toBase64(png) : undefined
  } catch {
    return undefined
  }
}

/** The small PCB picture for the app's round tiles, as a data URL under PREVIEW_MAX_BYTES. */
export async function pcbPreview(cj: El[]): Promise<string | undefined> {
  for (const w of [320, 220]) {
    const b64 = await pcbPng(cj, w)
    if (b64 && (b64.length * 3) / 4 <= PREVIEW_MAX_BYTES) return `data:image/png;base64,${b64}`
  }
  return undefined
}

/** Where the agent found each part on the photo. */
export type PartOnPhoto = { ref: string; label: string; box_2d: Box2D }

const idOf = (ref: string, taken: Set<string>) => {
  let id = ref.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
  if (!/^[a-z]/.test(id)) id = `part_${id}`
  let n = id
  for (let i = 2; taken.has(n); i++) n = `${id}_${i}`
  taken.add(n)
  return n
}

/** The parts found on the photo as landmarks (snake_case ids, valid boxes only): the app marks them over the photo. */
export function foundLandmarks(found: Partial<PartOnPhoto>[] | undefined): { id: string; label: string; box_2d: Box2D }[] {
  const taken = new Set<string>()
  return (found ?? [])
    .filter((p): p is PartOnPhoto => Array.isArray(p?.box_2d) && p.box_2d.length === 4 && p.box_2d.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000))
    .map((p) => ({ id: idOf(String(p.ref || p.label || 'part'), taken), label: String(p.label || p.ref || 'part').trim(), box_2d: p.box_2d }))
}

/**
 * The IntentSpec for a built circuit: the parts found on the photo become landmarks (the app marks them over the
 * photo), no lights or groups of its own, and the circuit itself.
 */
export function circuitSpec(input: {
  title: string
  summary: string
  code: string
  parts: CircuitPart[]
  found?: PartOnPhoto[]
  notes?: string[]
  unsupported?: IntentSpec['unsupported']
}): IntentSpec {
  const landmarks = foundLandmarks(input.found)
  const box: Box2D = landmarks.length
    ? [
        Math.min(...landmarks.map((l) => l.box_2d[0])),
        Math.min(...landmarks.map((l) => l.box_2d[1])),
        Math.max(...landmarks.map((l) => l.box_2d[2])),
        Math.max(...landmarks.map((l) => l.box_2d[3])),
      ]
    : [100, 100, 900, 900]
  return {
    theme: input.title.trim().toLowerCase().slice(0, 40) || 'circuit',
    shape: { kind: 'rounded_rect', box_2d: box },
    landmarks,
    groups: [],
    lights: [],
    notes: input.notes ?? [],
    unsupported: input.unsupported ?? [],
    circuit: { title: input.title.trim(), summary: input.summary.trim(), code: input.code, parts: input.parts },
  }
}

const mm = (n: number) => (Math.round(n * 10) / 10).toString()
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "R1 resistor 1kΩ, D1 LED red, …" */
export const partsLine = (parts: CircuitPart[]) => parts.map((p) => `${p.ref} ${p.kind}${p.value ? ` ${p.value}` : ''}`).join(', ')

/** The plain report the model reads with the pictures. */
export function circuitReport(b: CircuitBuild, round: number): string {
  const lines = [
    `Round ${round}: ${b.ok ? 'built with no errors' : `${plural(b.errors.length, 'error')}`} in ${(b.ms / 1000).toFixed(1)} s.`,
    `Parts as built (${b.parts.length}): ${partsLine(b.parts) || 'none'}.`,
    `${plural(b.connections, 'connection')} written; ${plural(b.routed, 'copper trace')} routed.${b.board ? ` Board ${mm(b.board.width)} x ${mm(b.board.height)} mm.` : ''}`,
  ]
  if (b.errors.length) lines.push(`Errors (fix these):\n${b.errors.map((e) => `- ${e}`).join('\n')}`)
  return lines.join('\n')
}

/** One plain line for the work log. */
export const circuitSummary = (b: CircuitBuild) =>
  b.ok
    ? `${plural(b.parts.length, 'part')}, ${plural(b.connections, 'connection')}, routed, 0 errors`
    : `${plural(b.errors.length, 'error')} to fix`
