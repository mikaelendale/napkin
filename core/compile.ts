// IntentSpec -> parts and wires -> tscircuit code. Pure TypeScript, no AI, no network: runs in the browser and Node.
// The circuit is always the same template (core/hardware.ts); the drawing only moves parts and sets counts and colours.
//
// Contract with the board viewer: toTscircuit() returns a whole `index.tsx` module,
// `export default () => (<board ...>...</board>)`, built with @tscircuit/eval as
// fsMap { "index.tsx": code }, mainComponentPath "index.tsx".
import { BATTERY_PADS, CAD_MODELS, COURTYARD, HOLES, LED_PART, PARTS, resistorFor } from './hardware.js'
import { LIMITS, type IntentSpec, type LedColor } from './schema.js'

export type Layer = 'top' | 'bottom'
export type PartKind = keyof typeof COURTYARD
export type Point = { x: number; y: number }

export type Part = {
  ref: string // BAT1, SW_PWR, SW1, LED1, R1
  kind: PartKind
  props: Record<string, string | number>
  x: number // mm, board centre = 0, y up
  y: number
  rotation: 0 | 90 | 180 | 270 // degrees, counter-clockwise
  layer: Layer
  landmark?: string // landmark id an LED or control was placed on
  group?: string // group id for LEDs and controls
}

/** "BAT1.pin1" or "net.VCC" */
export type Wire = { from: string; to: string }

export type Board = {
  shape: 'circle' | 'rounded_rect'
  width: number // mm
  height: number
  cornerRadius: number // 0 for circles
  outline: Point[]
}

export type Netlist = {
  board: Board
  parts: Part[]
  wires: Wire[]
  /** refs moved more than 0.5 mm away from where the drawing put them */
  nudged: string[]
}

export type CompileOptions = {
  /** Multiplies the board size. buildWithRetry raises it 15% per try. */
  scale?: number
  /** Photo width / height. Only matters for rounded rectangles; circles stay round. */
  imageAspect?: number
}

export type Compiled = {
  netlist: Netlist
  code: string
  stats: { leds: number; groups: number; currentMa: number; widthMm: number; heightMm: number }
}

// ---------- geometry ----------

const LONG_SIDE_MM = 50
const MIN_SIDE_MM = 40 // the coin cell holder needs this on the back
const EDGE_MARGIN = 0.6 // courtyard to board edge
const CLEARANCE = 0.4 // between same-side courtyards
const VCC = 'VCC'
const GND = 'GND'

type Rect = { x0: number; x1: number; y0: number; y1: number }

const round2 = (n: number) => Math.round(n * 100) / 100

function rotateRect(r: Rect, rotation: number): Rect {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { x0: -r.y1, x1: -r.y0, y0: r.x0, y1: r.x1 }
    case 180:
      return { x0: -r.x1, x1: -r.x0, y0: -r.y1, y1: -r.y0 }
    case 270:
      return { x0: r.y0, x1: r.y1, y0: -r.x1, y1: -r.x0 }
    default:
      return r
  }
}

/** Rotate a part-relative point counter-clockwise, matching pcbRotation (and rotateRect). */
function rotatePoint(x: number, y: number, rotation: number): Point {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { x: -y, y: x }
    case 180:
      return { x: -x, y: -y }
    case 270:
      return { x: y, y: -x }
    default:
      return { x, y }
  }
}

/** The part's courtyard on the board. */
export function partRect(p: Pick<Part, 'kind' | 'x' | 'y' | 'rotation'>): Rect {
  const r = rotateRect(COURTYARD[p.kind], p.rotation)
  return { x0: p.x + r.x0, x1: p.x + r.x1, y0: p.y + r.y0, y1: p.y + r.y1 }
}

function grow(r: Rect, d: number): Rect {
  return { x0: r.x0 - d, x1: r.x1 + d, y0: r.y0 - d, y1: r.y1 + d }
}

// ---------- through-board holes ----------
// A non-plated hole goes through both layers, and the autorouter neither avoids it nor honours keepouts around it.
// So placement keeps holes off the other side's pads and parts (5 Dec: a front toggle switch over the coin cell's
// 17.8 mm negative pad gave "trace too close to non-plated hole" on a random-spec build).

const HOLE_KEEP = 0.6 // mm between a hole's edge and copper or courtyards on the other side

type Hole = { x: number; y: number; r: number }

function holesOf(parts: Part[]): Hole[] {
  return parts.flatMap((p) =>
    (HOLES[p.kind] ?? []).map((h) => {
      const o = rotatePoint(h.x, h.y, p.rotation)
      return { x: p.x + o.x, y: p.y + o.y, r: h.d / 2 }
    }),
  )
}

const holeRect = (h: Hole): Rect => grow({ x0: h.x, x1: h.x, y0: h.y, y1: h.y }, h.r + HOLE_KEEP)

/** How many holes land on the battery holder's pads if it sits at (x, y, rotation). */
function holesOnBatteryPads(x: number, y: number, rotation: number, holes: Hole[]): number {
  let n = 0
  for (const pad of BATTERY_PADS) {
    const c = rotatePoint(pad.x, pad.y, rotation)
    const px = x + c.x
    const py = y + c.y
    for (const h of holes) {
      if ('r' in pad) {
        if (Math.hypot(h.x - px, h.y - py) < pad.r + h.r + HOLE_KEEP) n++
      } else {
        const r = rotation % 180 === 0 ? { w: pad.w, h: pad.h } : { w: pad.h, h: pad.w }
        if (Math.abs(h.x - px) < r.w / 2 + h.r + HOLE_KEEP && Math.abs(h.y - py) < r.h / 2 + h.r + HOLE_KEEP) n++
      }
    }
  }
  return n
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
  return w > 0 && h > 0 ? w * h : 0
}

function rectInside(r: Rect, b: Board, margin = EDGE_MARGIN): boolean {
  const corners: Point[] = [
    { x: r.x0, y: r.y0 },
    { x: r.x1, y: r.y0 },
    { x: r.x0, y: r.y1 },
    { x: r.x1, y: r.y1 },
  ]
  if (b.shape === 'circle') {
    const R = b.width / 2 - margin
    return corners.every((c) => c.x * c.x + c.y * c.y <= R * R)
  }
  const hw = b.width / 2 - margin
  const hh = b.height / 2 - margin
  if (r.x0 < -hw || r.x1 > hw || r.y0 < -hh || r.y1 > hh) return false
  const cr = Math.max(0, b.cornerRadius - margin)
  const ccx = b.width / 2 - b.cornerRadius
  const ccy = b.height / 2 - b.cornerRadius
  return corners.every((c) => {
    const dx = Math.abs(c.x) - ccx
    const dy = Math.abs(c.y) - ccy
    return dx <= 0 || dy <= 0 || dx * dx + dy * dy <= cr * cr
  })
}

/** Pull a part towards the board centre until its courtyard is inside the outline. */
function clampInside(p: Part, b: Board) {
  if (rectInside(partRect(p), b)) return
  const ox = p.x
  const oy = p.y
  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i++) {
    const t = (lo + hi) / 2
    if (rectInside(partRect({ ...p, x: ox * t, y: oy * t }), b)) lo = t
    else hi = t
  }
  p.x = ox * lo
  p.y = oy * lo
}

function outlineFor(shape: Board['shape'], w: number, h: number, cr: number): Point[] {
  const pts: Point[] = []
  if (shape === 'circle') {
    const n = 64
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n
      pts.push({ x: round2((w / 2) * Math.cos(a)), y: round2((w / 2) * Math.sin(a)) })
    }
    return pts
  }
  const seg = 8
  const corners = [
    { cx: w / 2 - cr, cy: h / 2 - cr, a0: 0 },
    { cx: -w / 2 + cr, cy: h / 2 - cr, a0: Math.PI / 2 },
    { cx: -w / 2 + cr, cy: -h / 2 + cr, a0: Math.PI },
    { cx: w / 2 - cr, cy: -h / 2 + cr, a0: (3 * Math.PI) / 2 },
  ]
  for (const c of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = c.a0 + ((Math.PI / 2) * i) / seg
      pts.push({ x: round2(c.cx + cr * Math.cos(a)), y: round2(c.cy + cr * Math.sin(a)) })
    }
  }
  return pts
}

// ---------- placement ----------

/** Push same-side parts apart (minimum translation, split by weight), keeping them inside the board. */
function relax(parts: Part[], b: Board, weight: (p: Part) => number, iterations = 400, obstacles: Rect[] = []) {
  for (let it = 0; it < iterations; it++) {
    let moved = false
    // fixed obstacles (holes from the other side): movable parts step fully out of them
    for (const p of parts) {
      if (!weight(p)) continue
      for (const o of obstacles) {
        const r = grow(partRect(p), CLEARANCE / 2)
        const ox = Math.min(r.x1, o.x1) - Math.max(r.x0, o.x0)
        const oy = Math.min(r.y1, o.y1) - Math.max(r.y0, o.y0)
        if (ox <= 0 || oy <= 0) continue
        moved = true
        const dx = (r.x0 + r.x1 - o.x0 - o.x1) / 2
        const dy = (r.y0 + r.y1 - o.y0 - o.y1) / 2
        if (ox < oy) p.x += (dx >= 0 ? 1 : -1) * (ox + 0.01)
        else p.y += (dy >= 0 ? 1 : -1) * (oy + 0.01)
        clampInside(p, b)
      }
    }
    for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i]
        const c = parts[j]
        if (a.layer !== c.layer) continue
        const wa = weight(a)
        const wc = weight(c)
        if (wa + wc === 0) continue
        const ra = grow(partRect(a), CLEARANCE / 2)
        const rc = grow(partRect(c), CLEARANCE / 2)
        const ox = Math.min(ra.x1, rc.x1) - Math.max(ra.x0, rc.x0)
        const oy = Math.min(ra.y1, rc.y1) - Math.max(ra.y0, rc.y0)
        if (ox <= 0 || oy <= 0) continue
        moved = true
        const dx = (rc.x0 + rc.x1 - ra.x0 - ra.x1) / 2
        const dy = (rc.y0 + rc.y1 - ra.y0 - ra.y1) / 2
        // push along the axis that needs the smaller move; alternate on stubborn pairs
        const alongX = it % 7 === 6 ? ox >= oy : ox < oy
        const sx = alongX ? (dx >= 0 ? 1 : -1) * (ox + 0.01) : 0
        const sy = alongX ? 0 : (dy >= 0 ? 1 : -1) * (oy + 0.01)
        const fa = wa / (wa + wc)
        const fc = wc / (wa + wc)
        a.x -= sx * fa
        a.y -= sy * fa
        c.x += sx * fc
        c.y += sy * fc
        if (wa) clampInside(a, b)
        if (wc) clampInside(c, b)
      }
    }
    if (!moved) return
  }
}

type Candidate = { x: number; y: number; rotation: Part['rotation']; score: number }

function gridCandidates(
  kind: PartKind,
  b: Board,
  rotations: Part['rotation'][],
  score: (p: { x: number; y: number; rotation: Part['rotation']; rect: Rect }) => number,
): Candidate[] {
  const out: Candidate[] = []
  const step = 1
  for (const rotation of rotations) {
    for (let x = -b.width / 2; x <= b.width / 2; x += step) {
      for (let y = -b.height / 2; y <= b.height / 2; y += step) {
        const rect = partRect({ kind, x, y, rotation })
        if (!rectInside(rect, b)) continue
        out.push({ x, y, rotation, score: score({ x, y, rotation, rect }) })
      }
    }
  }
  return out.sort((p, q) => p.score - q.score)
}

/** Place the battery holder and master switch on the back where they cover the fewest resistors. */
function placeBack(resistors: Part[], front: Part[], b: Board): { battery: Part; power: Part } {
  const resRects = resistors.map((r) => grow(partRect(r), CLEARANCE))
  const covered = (rect: Rect) => resRects.reduce((s, r) => s + overlapArea(rect, r), 0)
  const frontHoles = holesOf(front)
  const frontRects = front.map((p) => grow(partRect(p), HOLE_KEEP))

  const batteries = gridCandidates(
    'battery',
    b,
    [0, 90],
    ({ x, y, rotation, rect }) => holesOnBatteryPads(x, y, rotation, frontHoles) * 1e6 + covered(rect) * 100 + Math.hypot(x, y) * 0.1,
  )
  if (!batteries.length) throw new Error(`board ${b.width}x${b.height} mm is too small for the coin cell holder`)

  let best: { bat: Candidate; sw: Candidate; score: number } | undefined
  for (const bat of batteries.slice(0, 12)) {
    const batRect = grow(partRect({ kind: 'battery', ...bat }), CLEARANCE)
    const switches = gridCandidates('slide_switch', b, [0, 90, 180, 270], ({ x, y, rotation, rect }) => {
      const onBattery = overlapArea(rect, batRect)
      if (onBattery > 0) return 1e9 + onBattery
      // lever (-y at rotation 0) should face outwards, switch near the edge
      const a = (rotation * Math.PI) / 180
      const lever = { x: Math.sin(a), y: -Math.cos(a) }
      const r = Math.hypot(x, y) || 1
      const outward = (lever.x * x + lever.y * y) / r
      // its holes go through to the front: keep them out from under front parts
      const holes = holesOf([{ ref: 'SW_PWR', kind: 'slide_switch', props: {}, x, y, rotation, layer: 'bottom' }])
      const underFront = holes.reduce((n, h) => n + frontRects.filter((f) => overlapArea(holeRect(h), f) > 0).length, 0)
      return underFront * 1e6 + covered(rect) * 100 - r * 0.2 - outward
    })
    const sw = switches[0]
    if (!sw || sw.score >= 1e9) continue
    const score = bat.score + sw.score
    if (!best || score < best.score) best = { bat, sw, score }
  }
  if (!best) throw new Error(`board ${b.width}x${b.height} mm has no room for the coin cell holder and power switch`)
  return {
    battery: { ref: 'BAT1', kind: 'battery', props: {}, x: best.bat.x, y: best.bat.y, rotation: best.bat.rotation, layer: 'bottom' },
    power: { ref: 'SW_PWR', kind: 'slide_switch', props: {}, x: best.sw.x, y: best.sw.y, rotation: best.sw.rotation, layer: 'bottom' },
  }
}

// ---------- spec -> netlist ----------

function boardFor(spec: IntentSpec, opts: CompileOptions): Board {
  const scale = opts.scale ?? 1
  const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
  const bw = Math.max(1, xmax - xmin)
  const bh = Math.max(1, ymax - ymin)
  let w: number
  let h: number
  if (spec.shape.kind === 'circle') {
    w = h = LONG_SIDE_MM
  } else {
    const ratio = (bw / bh) * (opts.imageAspect ?? 1)
    if (ratio >= 1) {
      w = LONG_SIDE_MM
      h = Math.max(MIN_SIDE_MM, LONG_SIDE_MM / ratio)
    } else {
      h = LONG_SIDE_MM
      w = Math.max(MIN_SIDE_MM, LONG_SIDE_MM * ratio)
    }
  }
  w = round2(w * scale)
  h = round2(h * scale)
  const cornerRadius = spec.shape.kind === 'circle' ? 0 : round2(Math.min(w, h) * 0.15)
  return { shape: spec.shape.kind, width: w, height: h, cornerRadius, outline: outlineFor(spec.shape.kind, w, h, cornerRadius) }
}

/** Landmark centre (0-1000 photo coords) to board mm, relative to the drawn shape's box. Image y goes down, PCB y goes up. */
function toBoard(spec: IntentSpec, b: Board, box: number[] | undefined): Point {
  const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
  if (!box) return { x: 0, y: -b.height * 0.3 }
  const cy = (box[0] + box[2]) / 2
  const cx = (box[1] + box[3]) / 2
  const u = Math.min(1, Math.max(0, (cx - xmin) / Math.max(1, xmax - xmin)))
  const v = Math.min(1, Math.max(0, (cy - ymin) / Math.max(1, ymax - ymin)))
  return { x: (u - 0.5) * b.width, y: (0.5 - v) * b.height }
}

const netName = (groupId: string) => `G_${groupId.toUpperCase()}`

export function toNetlist(spec: IntentSpec, opts: CompileOptions = {}): Netlist {
  const board = boardFor(spec, opts)
  const landmark = new Map(spec.landmarks.map((l) => [l.id, l]))
  const lightsByGroup = new Map<string, number>()
  for (const l of spec.lights) lightsByGroup.set(l.group, (lightsByGroup.get(l.group) ?? 0) + 1)

  const front: Part[] = []
  const wanted = new Map<string, Point>()
  const wires: Wire[] = []

  // controls: one per group that has lights and needs one
  const groupLine = new Map<string, string>()
  let sw = 0
  for (const g of spec.groups) {
    if (g.trigger === 'always' || !lightsByGroup.get(g.id)) {
      groupLine.set(g.id, VCC)
      continue
    }
    const ref = `SW${++sw}`
    const net = netName(g.id)
    groupLine.set(g.id, net)
    const at = toBoard(spec, board, g.control_at ? landmark.get(g.control_at)?.box_2d : undefined)
    const kind: PartKind = g.trigger === 'press' ? 'pushbutton' : 'slide_switch'
    front.push({ ref, kind, props: {}, ...at, rotation: 0, layer: 'top', landmark: g.control_at, group: g.id })
    wanted.set(ref, at)
    if (kind === 'pushbutton') {
      wires.push({ from: `${ref}.${PARTS.pushbutton.pins.a}`, to: `net.${VCC}` }, { from: `${ref}.${PARTS.pushbutton.pins.b}`, to: `net.${net}` })
    } else {
      wires.push({ from: `${ref}.${PARTS.slideSwitch.pins.common}`, to: `net.${VCC}` }, { from: `${ref}.${PARTS.slideSwitch.pins.on}`, to: `net.${net}` })
    }
  }

  // lights
  const leds: Part[] = []
  spec.lights.forEach((light, i) => {
    const color = light.color as LedColor
    const jlc = LED_PART[color]
    if (!jlc) throw new Error(`unsupported LED colour: ${String(light.color)}`)
    const ref = `LED${i + 1}`
    const at = toBoard(spec, board, landmark.get(light.at)?.box_2d ?? [500, 500, 500, 500])
    const led: Part = { ref, kind: 'led', props: { color, jlcpcb: jlc }, ...at, rotation: 0, layer: 'top', landmark: light.at, group: light.group }
    leds.push(led)
    front.push(led)
    wanted.set(ref, at)
  })

  for (const p of front) clampInside(p, board)
  relax(front, board, (p) => (p.kind === 'led' ? 1 : 2))

  // resistors right behind their LEDs, on the back
  const resistors: Part[] = leds.map((led, i) => ({
    ref: `R${i + 1}`,
    kind: 'resistor',
    props: { resistance: resistorFor(led.props.color as LedColor) },
    x: led.x,
    y: led.y,
    rotation: 0,
    layer: 'bottom',
    group: led.group,
  }))
  for (const r of resistors) wanted.set(r.ref, { x: r.x, y: r.y })

  const { battery, power } = placeBack(resistors, front, board)
  const back = [battery, power, ...resistors]
  relax(back, board, (p) => (p.kind === 'resistor' ? 1 : 0), 400, holesOf(front).map(holeRect))

  leds.forEach((led, i) => {
    const r = resistors[i]
    wires.push(
      { from: `${r.ref}.${PARTS.resistor.pins.a}`, to: `net.${groupLine.get(led.group ?? '') ?? VCC}` },
      { from: `${r.ref}.${PARTS.resistor.pins.b}`, to: `${led.ref}.${PARTS.led.pins.anode}` },
      { from: `${led.ref}.${PARTS.led.pins.cathode}`, to: `net.${GND}` },
    )
  })
  wires.unshift(
    { from: `BAT1.${PARTS.battery.pins.pos}`, to: `SW_PWR.${PARTS.slideSwitch.pins.common}` },
    { from: `SW_PWR.${PARTS.slideSwitch.pins.on}`, to: `net.${VCC}` },
    { from: `BAT1.${PARTS.battery.pins.neg}`, to: `net.${GND}` },
  )

  const parts = [battery, power, ...front, ...resistors]
  for (const p of parts) {
    p.x = round2(p.x)
    p.y = round2(p.y)
  }
  const nudged = parts
    .filter((p) => {
      const w = wanted.get(p.ref)
      return w && Math.hypot(w.x - p.x, w.y - p.y) > 0.5
    })
    .map((p) => p.ref)

  return { board, parts, wires, nudged }
}

// ---------- netlist -> tscircuit ----------

const sel = (end: string) => (end.startsWith('net.') ? end : `.${end.split('.')[0]} > .${end.split('.')[1]}`)
const num = (n: number) => String(round2(n))

/** The part's jscad body model (the KiCad 3D models for these footprints don't exist). */
const cad = (kind: keyof typeof CAD_MODELS) => ` cadModel={{ jscad: ${JSON.stringify(CAD_MODELS[kind].body)} }}`

function partJsx(p: Part): string {
  const at = `name=${JSON.stringify(p.ref)} pcbX={${num(p.x)}} pcbY={${num(p.y)}}${p.rotation ? ` pcbRotation={${p.rotation}}` : ''}${p.layer === 'bottom' ? ' layer="bottom"' : ''}`
  switch (p.kind) {
    case 'battery':
      return `<battery ${at} footprint=${JSON.stringify(PARTS.battery.footprint)}${cad('battery')} />`
    case 'slide_switch':
      return `<switch ${at} spdt footprint=${JSON.stringify(PARTS.slideSwitch.footprint)}${cad('slide_switch')} />`
    case 'pushbutton':
      return `<pushbutton ${at} footprint=${JSON.stringify(PARTS.pushbutton.footprint)}${cad('pushbutton')} />`
    case 'led':
      return `<led ${at} color=${JSON.stringify(String(p.props.color))} footprint="0603" supplierPartNumbers={{ jlcpcb: [${JSON.stringify(String(p.props.jlcpcb))}] }} />`
    case 'resistor':
      return `<resistor ${at} resistance=${JSON.stringify(String(p.props.resistance))} footprint="0603" />`
  }
}

export function toTscircuit(netlist: Netlist): string {
  const outline = netlist.board.outline.map((p) => `{ x: ${num(p.x)}, y: ${num(p.y)} }`).join(', ')
  const lines = [
    'export default () => (',
    // JLCPCB's standard 2-layer via: 0.3 mm hole, 0.6 mm pad. The router's default (0.2/0.3) costs extra to fabricate.
    `  <board outline={[${outline}]} minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm">`,
    ...netlist.parts.map((p) => `    ${partJsx(p)}`),
    ...netlist.wires.map((w) => `    <trace from=${JSON.stringify(sel(w.from))} to=${JSON.stringify(sel(w.to))} />`),
    '  </board>',
    ')',
    '',
  ]
  return lines.join('\n')
}

// ---------- compile and build ----------

export function compile(spec: IntentSpec, opts: CompileOptions = {}): Compiled {
  const netlist = toNetlist(spec, opts)
  const leds = netlist.parts.filter((p) => p.kind === 'led').length
  return {
    netlist,
    code: toTscircuit(netlist),
    stats: {
      leds,
      groups: new Set(spec.lights.map((l) => l.group)).size,
      currentMa: leds * LIMITS.ledTargetMa,
      widthMm: netlist.board.width,
      heightMm: netlist.board.height,
    },
  }
}

export type BuildError = { type: string; message: string }

/** Only `*_error` entries count. Warnings (missing schematic sheet, spare pins, MPNs) are expected on every build. */
export function buildErrors(circuitJson: unknown[]): BuildError[] {
  return (circuitJson as { type?: string; message?: string }[])
    .filter((e) => typeof e?.type === 'string' && e.type.endsWith('_error'))
    .map((e) => ({ type: e.type as string, message: String(e.message ?? '') }))
}

/** Placement, overlap and routing problems that a bigger board can fix. */
const fixableBySize = (e: BuildError) => e.type.startsWith('pcb_')

export type BuildResult = Compiled & {
  circuitJson: unknown[]
  errors: BuildError[]
  tries: number
  scale: number
}

/** Compile and build; on placement or routing errors, scale the board up 15% and rebuild (up to maxTries builds). */
export async function buildWithRetry(
  spec: IntentSpec,
  build: (code: string) => Promise<{ circuitJson: unknown[] }>,
  maxTries = 3,
  opts: CompileOptions = {},
): Promise<BuildResult> {
  let last: BuildResult | undefined
  for (let i = 0; i < maxTries; i++) {
    const scale = round2((opts.scale ?? 1) * 1.15 ** i)
    let compiled: Compiled
    try {
      compiled = compile(spec, { ...opts, scale })
    } catch (err) {
      // board too small for the holder: grow and try again
      if (i < maxTries - 1) continue
      throw err
    }
    const { circuitJson } = await build(compiled.code)
    const errors = buildErrors(circuitJson)
    last = { ...compiled, circuitJson, errors, tries: i + 1, scale }
    if (!errors.some(fixableBySize)) return last
  }
  return last!
}
