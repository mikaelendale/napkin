// Compiler tests. The build tests run real tscircuit builds in Node through the same fsMap contract the
// browser worker uses, so they need the network (footprints and supplier data) and take ~3 s each.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { buildErrors, buildWithRetry, compile, partRect, type Part } from '../core/compile.js'
import { BATTERY_PADS, HOLES } from '../core/hardware.js'
import { IntentSpec } from '../core/schema.js'

const FIXTURES = ['cat', 'robot', 'heart', 'flower', 'pumpkin', 'e2e-stress-toggle-center'] as const
const load = (name: string) => IntentSpec.parse(JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8')))

// Loaded by name so `tsc -b` (nodenext) doesn't type-check tscircuit's shipped .ts sources.
type Runner = {
  executeWithFsMap(o: { fsMap: Record<string, string>; mainComponentPath: string }): Promise<void>
  renderUntilSettled(): Promise<void>
  getCircuitJson(): Promise<unknown[]>
}
const EVAL = '@tscircuit/eval'
const { CircuitRunner } = (await import(EVAL)) as { CircuitRunner: new () => Runner }

/** Exactly what the browser worker does: fsMap { "index.tsx": code }. */
async function buildInNode(code: string): Promise<{ circuitJson: unknown[] }> {
  const runner = new CircuitRunner()
  await runner.executeWithFsMap({ fsMap: { 'index.tsx': code }, mainComponentPath: 'index.tsx' })
  await runner.renderUntilSettled()
  return { circuitJson: (await runner.getCircuitJson()) as unknown[] }
}

const overlap = (a: Part, b: Part) => {
  const ra = partRect(a)
  const rb = partRect(b)
  return Math.min(ra.x1, rb.x1) - Math.max(ra.x0, rb.x0) > 0 && Math.min(ra.y1, rb.y1) - Math.max(ra.y0, rb.y0) > 0
}

/** World positions of a part's through-board holes (same rotation rule as pcbRotation: counter-clockwise). */
const holesOf = (p: Part) =>
  (HOLES[p.kind] ?? []).map((h) => {
    const [x, y] = p.rotation === 90 ? [-h.y, h.x] : p.rotation === 180 ? [-h.x, -h.y] : p.rotation === 270 ? [h.y, -h.x] : [h.x, h.y]
    return { x: p.x + x, y: p.y + y, r: h.d / 2 }
  })

describe('compile (pure)', () => {
  for (const name of FIXTURES) {
    test(`${name}: parts, layers, no same-side overlaps`, () => {
      const spec = load(name)
      const { netlist, code, stats } = compile(spec)
      const controls = spec.groups.filter((g) => g.trigger !== 'always' && spec.lights.some((l) => l.group === g.id))
      const kinds = (k: Part['kind'], layer?: Part['layer']) => netlist.parts.filter((p) => p.kind === k && (!layer || p.layer === layer)).length

      assert.equal(kinds('led', 'top'), spec.lights.length)
      assert.equal(kinds('resistor', 'bottom'), spec.lights.length)
      assert.equal(kinds('battery', 'bottom'), 1)
      assert.equal(netlist.parts.filter((p) => p.ref === 'SW_PWR' && p.layer === 'bottom').length, 1)
      assert.equal(netlist.parts.filter((p) => p.ref !== 'SW_PWR' && p.layer === 'top' && (p.kind === 'pushbutton' || p.kind === 'slide_switch')).length, controls.length)
      assert.equal(stats.leds, spec.lights.length)
      assert.equal(stats.currentMa, spec.lights.length * 2)

      for (let i = 0; i < netlist.parts.length; i++)
        for (let j = i + 1; j < netlist.parts.length; j++) {
          const a = netlist.parts[i]
          const b = netlist.parts[j]
          if (a.layer === b.layer) assert.ok(!overlap(a, b), `${a.ref} overlaps ${b.ref}`)
        }
      assert.match(code, /^export default \(\) => \(\n {2}<board outline=/)
    })
  }

  for (const name of FIXTURES) {
    test(`${name}: holes stay off the other side's pads and parts`, () => {
      const { netlist } = compile(load(name))
      const bat = netlist.parts.find((p) => p.kind === 'battery')!
      for (const side of ['top', 'bottom'] as const) {
        const holes = netlist.parts.filter((p) => p.layer === side).flatMap(holesOf)
        for (const other of netlist.parts.filter((p) => p.layer !== side)) {
          for (const h of holes) {
            const r = partRect(other)
            const inside = h.x > r.x0 - h.r && h.x < r.x1 + h.r && h.y > r.y0 - h.r && h.y < r.y1 + h.r
            if (other.kind === 'battery') {
              for (const pad of BATTERY_PADS) {
                const [px, py] = bat.rotation === 90 ? [-pad.y, pad.x] : [pad.x, pad.y]
                const d = 'r' in pad ? Math.hypot(h.x - bat.x - px, h.y - bat.y - py) - pad.r : 0
                if ('r' in pad) assert.ok(d > h.r, `${side} hole at (${h.x}, ${h.y}) sits on the coin cell's negative pad`)
              }
            } else {
              assert.ok(!inside, `${side} hole at (${h.x}, ${h.y}) is under ${other.ref}`)
            }
          }
        }
      }
    })
  }

  test('a toggle switch over the coin cell builds at the first size (regression, 5 Dec)', { timeout: 120_000 }, async () => {
    const result = await buildWithRetry(load('e2e-stress-toggle-center'), buildInNode)
    assert.deepEqual(buildErrors(result.circuitJson), [])
    assert.equal(result.tries, 1, 'no scale-up needed')
  })

  test('LEDs land on their landmarks (cat eyes left/right and above the nose)', () => {
    const { netlist } = compile(load('cat'))
    const at = (ref: string) => netlist.parts.find((p) => p.ref === ref)!
    assert.ok(at('LED1').x < 0 && at('LED2').x > 0, 'left eye on the left, right eye on the right')
    assert.ok(at('LED1').y > at('SW1').y, 'eyes above the nose button (PCB y is up)')
  })

  test('buildWithRetry scales up 15% on pcb errors, ignores warnings', async () => {
    const seen: number[] = []
    const fake = async (code: string) => {
      seen.push(Number(code.match(/x: ([\d.]+), y: 0 \}/)?.[1]))
      return { circuitJson: seen.length === 1 ? [{ type: 'pcb_placement_error', message: 'overlap' }, { type: 'source_missing_sheet_warning' }] : [{ type: 'pcb_x_warning' }] }
    }
    const r = await buildWithRetry(load('cat'), fake)
    assert.equal(r.tries, 2)
    assert.equal(r.scale, 1.15)
    assert.deepEqual(r.errors, [])
    assert.ok(seen[1] > seen[0] * 1.14, 'second build is bigger')
  })

  test('scale grows the board', () => {
    const a = compile(load('cat')).netlist.board
    const b = compile(load('cat'), { scale: 1.15 }).netlist.board
    assert.ok(b.width > a.width * 1.14)
  })
})

describe('build (tscircuit, network)', () => {
  for (const name of FIXTURES) {
    test(`${name}: builds with 0 errors, courtyards where the compiler thinks`, { timeout: 120_000 }, async () => {
      const t0 = performance.now()
      const result = await buildWithRetry(load(name), buildInNode)
      const ms = Math.round(performance.now() - t0)
      const cj = result.circuitJson as any[]
      console.log(
        `  ${name}: ${result.stats.widthMm}x${result.stats.heightMm} mm, ${result.stats.leds} LEDs, ${ms} ms, tries ${result.tries}, scale ${result.scale}, ` +
          `${cj.filter((e) => e.type === 'pcb_trace').length} traces, ${cj.filter((e) => e.type === 'pcb_via').length} vias, nudged [${result.netlist.nudged.join(' ')}]`,
      )
      assert.deepEqual(buildErrors(cj), [])

      // the built courtyard of every part must match the compiler's model (catches rotation / offset mistakes)
      for (const part of result.netlist.parts) {
        const src = cj.find((e) => e.type === 'source_component' && e.name === part.ref)
        assert.ok(src, `${part.ref} missing from the build`)
        const pcb = cj.find((e) => e.type === 'pcb_component' && e.source_component_id === src.source_component_id)
        assert.equal(pcb.layer, part.layer, `${part.ref} layer`)
        const pts = cj
          .filter((e) => /courtyard/.test(e.type) && e.pcb_component_id === pcb.pcb_component_id)
          .flatMap((k) => (k.outline ? k.outline : [{ x: k.center.x - k.width / 2, y: k.center.y - k.height / 2 }, { x: k.center.x + k.width / 2, y: k.center.y + k.height / 2 }]))
        const built = { x0: Math.min(...pts.map((p: any) => p.x)), x1: Math.max(...pts.map((p: any) => p.x)), y0: Math.min(...pts.map((p: any) => p.y)), y1: Math.max(...pts.map((p: any) => p.y)) }
        const model = partRect(part)
        for (const k of ['x0', 'x1', 'y0', 'y1'] as const) assert.ok(Math.abs(built[k] - model[k]) < 0.3, `${part.ref} courtyard ${k}: built ${built[k].toFixed(2)} vs model ${model[k].toFixed(2)}`)
      }
    })
  }
})
