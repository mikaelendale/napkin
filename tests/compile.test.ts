// Compiler tests. The build tests run real tscircuit builds in Node through the same fsMap contract the
// browser worker uses, so they need the network (footprints and supplier data) and take ~3 s each.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { buildErrors, buildWithRetry, compile, partRect, type BuildResult, type CompileOptions, type Netlist, type Part, type Point } from '../core/compile.js'
import { BATTERY_PADS, HOLES } from '../core/hardware.js'
import { IntentSpec } from '../core/schema.js'

const FIXTURES = ['cat', 'robot', 'heart', 'flower', 'pumpkin', 'e2e-stress-toggle-center', 'circuit-sketch'] as const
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

  /** Where a landmark's centre maps on a plain (uncut) board: the compiler's toBoard. */
  const mapped = (spec: IntentSpec, board: { width: number; height: number }, id: string): Point => {
    const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
    const box = spec.landmarks.find((l) => l.id === id)!.box_2d
    const u = ((box[1] + box[3]) / 2 - xmin) / (xmax - xmin)
    const v = ((box[0] + box[2]) / 2 - ymin) / (ymax - ymin)
    return { x: (u - 0.5) * board.width, y: (0.5 - v) * board.height }
  }

  for (const imageAspect of [1, 16 / 9]) {
    test(`a drawn battery puts the coin cell behind it (photo ${imageAspect.toFixed(2)}:1)`, () => {
      const spec = load('circuit-sketch')
      const { netlist } = compile(spec, { imageAspect })
      const bat = netlist.parts.find((p) => p.kind === 'battery')!
      const target = mapped(spec, netlist.board, 'battery')
      const r = partRect(bat)
      assert.ok(target.x > r.x0 && target.x < r.x1 && target.y > r.y0 && target.y < r.y1, `the drawn battery (${target.x.toFixed(1)}, ${target.y.toFixed(1)}) is over the holder`)
      const plain = compile({ ...spec, power_at: undefined }, { imageAspect }).netlist.parts.find((p) => p.kind === 'battery')!
      const d = (p: Point) => Math.hypot(p.x - target.x, p.y - target.y)
      assert.ok(d(bat) < 12 && d(bat) < d(plain) - 5, `holder ${d(bat).toFixed(1)} mm from the drawn battery, ${d(plain).toFixed(1)} mm without power_at`)
    })
  }

  test('power_at on a missing landmark changes nothing; on a crowded spot the holder still lands cleanly', () => {
    const spec = load('heart')
    assert.equal(compile({ ...spec, power_at: 'nowhere' }).code, compile(spec).code)
    // A "battery" drawn right on the power switch's spot: the holder goes as near as it fits, never on the switch's holes.
    const crowded = { ...spec, landmarks: [...spec.landmarks, { id: 'cell', label: 'cell', box_2d: [720, 450, 820, 550] }], power_at: 'cell' }
    const { netlist } = compile(crowded)
    const parts = netlist.parts
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++) if (parts[i].layer === parts[j].layer) assert.ok(!overlap(parts[i], parts[j]), `${parts[i].ref} overlaps ${parts[j].ref}`)
    const bat = parts.find((p) => p.kind === 'battery')!
    const r = partRect(bat)
    // the centre pad (r 8.9 mm) is the same at any rotation
    for (const h of parts.filter((p) => p.layer === 'top').flatMap(holesOf)) assert.ok(Math.hypot(h.x - bat.x, h.y - bat.y) > 8.9 + h.r, 'no front hole on the coin cell pad')
    const plain = compile(spec).netlist.parts.find((p) => p.kind === 'battery')!
    assert.ok(bat.y < plain.y - 3 && r.y0 > -netlist.board.height / 2, 'the holder moved toward the bottom tip and stays on the board')
  })
})

/** Log one build, assert 0 errors, and check every built courtyard matches the compiler's model (catches rotation / offset mistakes). */
function checkBuild(name: string, result: BuildResult, ms: number) {
  const cj = result.circuitJson as any[]
  console.log(
    `  ${name}: ${result.stats.widthMm}x${result.stats.heightMm} mm, ${result.stats.leds} LEDs, ${ms} ms, tries ${result.tries}, scale ${result.scale}, ` +
      `${cj.filter((e) => e.type === 'pcb_trace').length} traces, ${cj.filter((e) => e.type === 'pcb_via').length} vias, nudged [${result.netlist.nudged.join(' ')}]` +
      (result.cut ? `, cut ${result.cut.used ? `at ${result.netlist.board.scale}x` : `no: ${result.cut.reason}`}, ${result.netlist.silkscreen?.length ?? 0} silkscreen paths` : ''),
  )
  assert.deepEqual(buildErrors(cj), [])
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
}

describe('build (tscircuit, network)', () => {
  for (const name of FIXTURES) {
    test(`${name}: builds with 0 errors, courtyards where the compiler thinks`, { timeout: 120_000 }, async () => {
      const t0 = performance.now()
      const result = await buildWithRetry(load(name), buildInNode)
      checkBuild(name, result, Math.round(performance.now() - t0))
    })
  }
})

// ---------- cut to the drawing, print the drawing ----------
// fixtures/drawings/*.json are hand-made traces in traceDoodle()'s shape: 0-1000 photo coords, y down.

type Drawing = NonNullable<CompileOptions['drawing']>
const drawingOf = (name: string): Drawing => JSON.parse(readFileSync(new URL(`../fixtures/drawings/${name}.json`, import.meta.url), 'utf8'))
const CUT = ['cat', 'star', 'rocket'] as const
const cutOpts = (name: string): CompileOptions => ({ drawing: drawingOf(name), imageAspect: 1 })

/** The landmarks' transform, written out again here: shape box -> frame, y flipped, no clamp. */
function mapDrawing(spec: ReturnType<typeof load>, frame: { width: number; height: number }, pts: Point[]): Point[] {
  const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
  return pts.map((p) => ({ x: ((p.x - xmin) / (xmax - xmin) - 0.5) * frame.width, y: (0.5 - (p.y - ymin) / (ymax - ymin)) * frame.height }))
}

const inPoly = (x: number, y: number, poly: Point[]) => {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if (poly[i].y > y !== poly[j].y > y && x < ((poly[j].x - poly[i].x) * (y - poly[i].y)) / (poly[j].y - poly[i].y) + poly[i].x) inside = !inside
  return inside
}
const ptSeg = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}
const crosses = (a: Point, b: Point, c: Point, d: Point) => {
  const s = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x))
  return s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0
}
const segSeg = (a: Point, b: Point, c: Point, d: Point) => (crosses(a, b, c, d) ? 0 : Math.min(ptSeg(a, c, d), ptSeg(b, c, d), ptSeg(c, a, b), ptSeg(d, a, b)))
const edges = (poly: Point[]) => poly.map((p, i) => [poly[(i + poly.length - 1) % poly.length], p] as const)
/** Distance from a segment to the polygon's edge (0 if it crosses it). */
const toEdge = (a: Point, b: Point, poly: Point[]) => Math.min(...edges(poly).map(([c, d]) => segSeg(a, b, c, d)))
const toPolyline = (p: Point, poly: Point[]) => Math.min(...edges(poly).map(([c, d]) => ptSeg(p, c, d)))
const area = (poly: Point[]) => Math.abs(poly.reduce((s, p, i) => s + (poly[(i + poly.length - 1) % poly.length].x * p.y - p.x * poly[(i + poly.length - 1) % poly.length].y), 0) / 2)
const rectSegments = (r: { x0: number; x1: number; y0: number; y1: number }) => {
  const c = [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }]
  return c.map((p, i) => [p, c[(i + 1) % 4]] as const)
}

/** Every courtyard, both sides, inside the outline and at least `margin` from it. */
function assertPartsInside(netlist: Netlist, margin: number) {
  const poly = netlist.board.outline
  for (const p of netlist.parts) {
    const r = partRect(p)
    for (const [a, b] of rectSegments(r)) {
      assert.ok(inPoly(a.x, a.y, poly), `${p.ref} corner (${a.x.toFixed(2)}, ${a.y.toFixed(2)}) is off the board`)
      const d = toEdge(a, b, poly)
      assert.ok(d >= margin - 0.01, `${p.ref} is ${d.toFixed(2)} mm from the edge, wants ${margin}`)
    }
    for (const v of poly) assert.ok(!(v.x > r.x0 && v.x < r.x1 && v.y > r.y0 && v.y < r.y1), `the outline pokes into ${p.ref}`)
  }
}

/** Silkscreen lines inside the board, >= 0.5 mm from the edge (stroke edge), and off every front courtyard. */
function assertSilkscreen(netlist: Netlist) {
  const poly = netlist.board.outline
  const lines = netlist.silkscreen ?? []
  assert.ok(lines.length > 0, 'some of the drawing is printed')
  for (const line of lines)
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]]
      assert.ok(inPoly((a.x + b.x) / 2, (a.y + b.y) / 2, poly), 'silkscreen off the board')
      assert.ok(toEdge(a, b, poly) >= 0.5 + 0.1 - 0.01, `silkscreen ${toEdge(a, b, poly).toFixed(2)} mm from the edge`)
      for (const p of netlist.parts.filter((q) => q.layer === 'top')) {
        const d = Math.min(...rectSegments(partRect(p)).map(([c, e]) => segSeg(a, b, c, e)))
        const r = partRect(p)
        assert.ok(!(a.x > r.x0 && a.x < r.x1 && a.y > r.y0 && a.y < r.y1) && d > 0.1, `silkscreen over ${p.ref}`)
      }
    }
}

describe('cut to the drawing (pure)', () => {
  test('cat: the board is the cat, ears and all, mapped like the landmarks', () => {
    const spec = load('cat')
    const drawing = drawingOf('cat')
    const { netlist, stats, cut } = compile(spec, cutOpts('cat'))
    assert.deepEqual(cut, { used: true })
    const { board } = netlist
    assert.equal(board.shape, 'drawing')

    // the frame keeps the drawing's proportions and the 50 mm long side
    const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
    assert.ok(Math.abs(board.frame!.width / board.frame!.height - (xmax - xmin) / (ymax - ymin)) < 0.01)
    assert.equal(Math.max(board.frame!.width, board.frame!.height), 50 * board.scale!)

    // the outline is the traced polygon in board mm (cleaning only rounds the ear tips a little)
    const mapped = mapDrawing(spec, board.frame!, drawing.outline!)
    for (const p of mapped) assert.ok(toPolyline(p, board.outline) < 1.2, `traced point (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) is ${toPolyline(p, board.outline).toFixed(2)} mm from the cut`)
    for (const p of board.outline) assert.ok(toPolyline(p, mapped) < 1.2, `cut point (${p.x}, ${p.y}) is ${toPolyline(p, mapped).toFixed(2)} mm from the drawing`)
    assert.ok(Math.abs(area(board.outline) / area(mapped) - 1) < 0.05, 'same area within 5%')
    const ys = board.outline.map((p) => p.y)
    assert.ok(Math.max(...ys) > Math.max(...mapped.map((p) => p.y)) - 1.2, 'the ears survive')
    assert.equal(stats.widthMm, board.width)
    assert.equal(stats.heightMm, board.height)

    // same transform as the landmarks: the eyes land on the traced eyes
    const eye = (id: string) => {
      const b = spec.landmarks.find((l) => l.id === id)!.box_2d
      return mapDrawing(spec, board.frame!, [{ x: (b[1] + b[3]) / 2, y: (b[0] + b[2]) / 2 }])[0]
    }
    for (const [ref, id] of [['LED1', 'left_eye'], ['LED2', 'right_eye']] as const) {
      const led = netlist.parts.find((p) => p.ref === ref)!
      assert.ok(Math.hypot(led.x - eye(id).x, led.y - eye(id).y) < 0.05, `${ref} on the ${id}`)
    }
    assertPartsInside(netlist, 1.5)
    assertSilkscreen(netlist)
  })

  test('star: five points, grows until the coin cell fits between them', () => {
    const { netlist, cut, stats } = compile(load('star'), cutOpts('star'))
    assert.deepEqual(cut, { used: true })
    assert.ok(netlist.board.scale! > 1 && netlist.board.scale! <= 1.6, `scaled ${netlist.board.scale}`)
    assert.ok(Math.max(stats.widthMm, stats.heightMm) <= 80)
    const mapped = mapDrawing(load('star'), netlist.board.frame!, drawingOf('star').outline!)
    for (const p of mapped) assert.ok(toPolyline(p, netlist.board.outline) < 1.5, 'every point of the star is kept')
    assert.equal(netlist.parts.filter((p) => p.kind === 'led').length, 5)
    assertPartsInside(netlist, 1.5)
    assertSilkscreen(netlist)
  })

  test('rocket: too narrow for the coin cell, falls back to the plain shape with a reason', () => {
    const { netlist, cut } = compile(load('rocket'), cutOpts('rocket'))
    assert.equal(cut?.used, false)
    assert.match(cut!.reason!, /^The drawing is too narrow for the coin cell, so the board is a rounded rectangle\.$/)
    assert.equal(netlist.board.shape, 'rounded_rect')
    assert.deepEqual(netlist.board, compile(load('rocket'), { imageAspect: 1 }).netlist.board, 'the same board as without a drawing')
    assertSilkscreen(netlist) // the drawing is still printed, clipped to the rounded rectangle
  })

  test('spikes and thin necks are cut off, not milled', () => {
    const spec = load('cat')
    const drawing = drawingOf('cat')
    const outline = drawing.outline!
    // a 0.3 mm wide, 10 mm long spike off the right cheek (what a stray pen line traces into)
    const at = outline.reduce((best, p, i) => (p.x > outline[best].x ? i : best), 0)
    const p = outline[at]
    const spiky = [...outline.slice(0, at + 1), { x: p.x + 200, y: p.y + 2 }, { x: p.x + 200, y: p.y + 7 }, { x: p.x, y: p.y + 7 }, ...outline.slice(at + 1)]
    const { netlist, cut } = compile(spec, { drawing: { outline: spiky, strokes: [] }, imageAspect: 1 })
    assert.deepEqual(cut, { used: true })
    const right = Math.max(...netlist.board.outline.map((q) => q.x))
    const cheek = mapDrawing(spec, netlist.board.frame!, [p])[0].x
    assert.ok(right < cheek + 1, `spike removed (right edge ${right.toFixed(2)}, cheek ${cheek.toFixed(2)})`)

    // two blobs joined by a 0.2 mm neck: cleaning would drop half the drawing, so it is not cut
    const blob = (cx: number) => Array.from({ length: 24 }, (_, i) => ({ x: cx + 180 * Math.cos((-i * Math.PI) / 12), y: 500 + 180 * Math.sin((-i * Math.PI) / 12) }))
    const left = blob(300).filter((q) => q.x < 470)
    const rightBlob = blob(700).filter((q) => q.x > 530)
    const dumbbell = [...left.filter((q) => q.y < 500), { x: 470, y: 498 }, { x: 530, y: 498 }, ...rightBlob, { x: 530, y: 502 }, { x: 470, y: 502 }, ...left.filter((q) => q.y >= 500)]
    const thin = compile(spec, { drawing: { outline: dumbbell, strokes: [] }, imageAspect: 1 })
    assert.equal(thin.cut?.used, false)
    assert.match(thin.cut!.reason!, /too thin or too broken to cut cleanly, so the board is a circle\.$/)
  })

  test('no outline, or cutting turned off: the plain shape; printing turned off: no silkscreen', () => {
    const spec = load('cat')
    const plain = compile(spec, { imageAspect: 1 })
    assert.equal(plain.cut, undefined)
    assert.equal(plain.netlist.silkscreen, undefined)

    const lost = compile(spec, { drawing: { outline: null, strokes: drawingOf('cat').strokes } })
    assert.equal(lost.cut?.used, false)
    assert.match(lost.cut!.reason!, /^The drawing's outline couldn't be found, so the board is a circle\.$/)
    assert.deepEqual(lost.netlist.board, plain.netlist.board)
    assert.ok(lost.netlist.silkscreen!.length > 0, 'the strokes are still printed')

    const off = compile(spec, { ...cutOpts('cat'), cutToDrawing: false, printDrawing: false })
    assert.equal(off.cut, undefined)
    assert.deepEqual(off.netlist.board, plain.netlist.board)
    assert.equal(off.netlist.silkscreen, undefined)
    assert.equal(off.code, plain.code)

    const printOnly = compile(spec, { ...cutOpts('cat'), cutToDrawing: false })
    assert.match(printOnly.code, /<silkscreenpath route=\{\[\{ x: -?[\d.]+, y: -?[\d.]+ \}, .*\]\} strokeWidth="0.2mm" layer="top" \/>/)
    assert.equal(printOnly.code.match(/<silkscreenpath /g)!.length, printOnly.netlist.silkscreen!.length)
    assert.ok(printOnly.netlist.silkscreen!.length <= 80)
  })

  test('buildWithRetry grows the cut outline 15% too, from the size the cut already grew to', async () => {
    const failOnce = () => {
      let builds = 0
      return async () => ({ circuitJson: builds++ === 0 ? [{ type: 'pcb_autorouting_error', message: 'no route' }] : [] })
    }
    const w = (n: Netlist) => Math.max(...n.board.outline.map((p) => p.x)) - Math.min(...n.board.outline.map((p) => p.x))

    const cat = await buildWithRetry(load('cat'), failOnce(), 3, cutOpts('cat'))
    const first = compile(load('cat'), cutOpts('cat'))
    assert.equal(cat.tries, 2)
    assert.equal(cat.scale, 1.15)
    assert.deepEqual(cat.cut, { used: true })
    assert.equal(cat.netlist.board.scale, 1.15)
    assert.ok(w(cat.netlist) > w(first.netlist) * 1.13, `outline grew from ${w(first.netlist)} to ${w(cat.netlist)} mm`)

    // the star already needed 1.45x; 15% more is over 80 mm, so the retry is the plain circle at the plain 15% step
    const star = await buildWithRetry(load('star'), failOnce(), 3, cutOpts('star'))
    assert.equal(star.tries, 2)
    assert.equal(star.cut?.used, false)
    assert.match(star.cut!.reason!, /^A board cut to the drawing would be more than 80 mm across, so the board is a circle\.$/)
    assert.deepEqual(star.netlist.board, compile(load('star'), { scale: 1.15, imageAspect: 1 }).netlist.board)
  })

  test('existing fixtures compile exactly as before when no drawing is given', () => {
    for (const name of FIXTURES) assert.equal(compile(load(name)).code, compile(load(name), { drawing: undefined, cutToDrawing: true }).code)
  })
})

describe('cut to the drawing (tscircuit, network)', () => {
  for (const name of CUT) {
    test(`${name}: builds with 0 errors; outline, parts, silkscreen and traces where the compiler says`, { timeout: 180_000 }, async () => {
      const t0 = performance.now()
      const result = await buildWithRetry(load(name), buildInNode, 3, cutOpts(name))
      checkBuild(name, result, Math.round(performance.now() - t0))
      const cj = result.circuitJson as any[]
      const { netlist } = result
      const poly = netlist.board.outline

      // the board in the circuit JSON is exactly the compiler's outline
      const board = cj.find((e) => e.type === 'pcb_board')
      assert.equal(board.outline.length, poly.length)
      board.outline.forEach((p: Point, i: number) => assert.ok(Math.abs(p.x - poly[i].x) < 0.006 && Math.abs(p.y - poly[i].y) < 0.006, `outline point ${i}`))
      if (result.cut?.used) assertPartsInside(netlist, 1.5)
      else assert.ok(result.cut?.reason, 'a fallback says why')

      // every trace stays on the board
      for (const t of cj.filter((e) => e.type === 'pcb_trace'))
        for (const p of t.route) assert.ok(inPoly(p.x, p.y, poly) && toPolyline(p, poly) > 0.1, `trace point (${p.x.toFixed(2)}, ${p.y.toFixed(2)}) off the board`)

      // the drawing is on the top silkscreen, one element per line, and never on a front pad or a hole
      const silk = cj.filter((e) => e.type === 'pcb_silkscreen_path' && !e.pcb_component_id)
      assert.equal(silk.length, netlist.silkscreen!.length)
      assert.ok(silk.length > 0)
      const pads = cj
        .filter((e) => (e.type === 'pcb_smtpad' && e.layer === 'top') || e.type === 'pcb_plated_hole' || e.type === 'pcb_hole')
        .map((e) => {
          const pts: Point[] = e.points ?? []
          if (pts.length) return { x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) }
          const rx = (e.width ?? e.outer_diameter ?? e.hole_diameter ?? 2 * (e.radius ?? 0)) / 2
          const ry = (e.height ?? e.outer_diameter ?? e.hole_diameter ?? 2 * (e.radius ?? 0)) / 2
          const r = e.ccw_rotation ? Math.hypot(rx, ry) : 0 // rotated pads: their bounding circle
          return { x0: e.x - (r || rx), x1: e.x + (r || rx), y0: e.y - (r || ry), y1: e.y + (r || ry) }
        })
      assert.ok(pads.length >= netlist.parts.filter((p) => p.layer === 'top').length * 2, 'front pads found')
      for (const s of silk) {
        assert.equal(s.layer, 'top')
        assert.equal(s.stroke_width, 0.2)
        for (let i = 0; i + 1 < s.route.length; i++)
          for (const r of pads) {
            const d = Math.min(...rectSegments(r).map(([c, e]) => segSeg(s.route[i], s.route[i + 1], c, e)))
            const inside = (p: Point) => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1
            assert.ok(!inside(s.route[i]) && d > s.stroke_width / 2, `silkscreen within ${d.toFixed(2)} mm of a pad`)
          }
      }
    })
  }
})
