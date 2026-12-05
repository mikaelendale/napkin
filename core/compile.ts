// IntentSpec -> parts and wires -> tscircuit code. Pure TypeScript, no AI, no network: runs in the browser and Node.
// The circuit is always the same template (core/hardware.ts); the drawing only moves parts and sets counts and colours.
//
// Contract with the board viewer: toTscircuit() returns a whole `index.tsx` module,
// `export default () => (<board ...>...</board>)`, built with @tscircuit/eval as
// fsMap { "index.tsx": code }, mainComponentPath "index.tsx".
import { BATTERY_PADS, CAD_MODELS, COURTYARD, HOLES, LED_PART, PARTS, resistorFor } from './hardware.js'
import { designedArtLines, designedShape } from './shape.js'
import { tiltOf, uprightSpec } from './tilt.js'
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
  /** 'drawing': cut to the traced outline of the drawing (CompileOptions.drawing). */
  shape: 'circle' | 'rounded_rect' | 'drawing'
  width: number // mm; for a drawing, the outline's bounding box
  height: number
  cornerRadius: number // 0 for circles and drawings
  outline: Point[]
  /** Drawing boards: the size the drawn shape's box maps to. Landmarks, outline and strokes all use it. Others: width x height. */
  frame?: { width: number; height: number }
  /** Drawing boards: the roomiest point inside the outline. Parts pulled back inside move towards it. Others: the centre. */
  anchor?: Point
  /** Drawing boards: the size factor really used (CompileOptions.scale times the fit's own scale-up). */
  scale?: number
}

export type Netlist = {
  board: Board
  parts: Part[]
  wires: Wire[]
  /** refs moved more than 0.5 mm away from where the drawing put them */
  nudged: string[]
  /** The drawing's own lines on the top silkscreen (mm, board coordinates), already kept off pads, holes and the edge. */
  silkscreen?: Point[][]
  /** The designed art's length in mm, and how much of it is printed (the rest is over a part or too near the edge). */
  art?: { drawnMm: number; printedMm: number }
}

export type CompileOptions = {
  /** Multiplies the board size. buildWithRetry raises it 15% per try. */
  scale?: number
  /** Photo width / height. Only matters for rounded rectangles; circles stay round. */
  imageAspect?: number
  /** Stretch: the traced drawing (core/trace.ts). outline cuts the board to the drawing; strokes go on the top silkscreen. */
  drawing?: { outline: { x: number; y: number }[] | null; strokes: { x: number; y: number }[][] }
  /** Stretch: turn each part off (both default on when `drawing` is given). */
  cutToDrawing?: boolean
  printDrawing?: boolean
}

export type Compiled = {
  netlist: Netlist
  code: string
  stats: { leds: number; groups: number; currentMa: number; widthMm: number; heightMm: number }
  /**
   * Stretch: whether the board was cut to the drawing, and if not, one plain sentence why ("The drawing is too narrow
   * for the coin cell, so the board is a circle."). source 'design': cut to the edge the agent designed
   * (spec.design) rather than the one traced from the photo.
   */
  cut?: { used: boolean; reason?: string; source?: 'design' }
}

// ---------- geometry ----------

const LONG_SIDE_MM = 50
const MIN_SIDE_MM = 40 // the coin cell holder needs this on the back
const EDGE_MARGIN = 0.6 // courtyard to board edge
const CLEARANCE = 0.4 // between same-side courtyards
const VCC = 'VCC'
const GND = 'GND'

// Cut to the drawing. A hand-drawn edge is milled, so parts keep more room from it than from a circle's edge.
const CUT_MARGIN = 1.5 // courtyard to a cut edge
const CUT_MAX_MM = 80 // longest side of a cut board
const CUT_STEPS = [1, 1.15, 1.3, 1.45, 1.6] // the fit's own scale-ups before it gives up and uses the plain shape
const CELL = 0.25 // mm, raster used to clean the traced outline
const CLOSE_R = 0.5 // notches narrower than 1 mm (the mill can't cut them) are filled
const OPEN_R = 1 // spikes and necks thinner than 2 mm are cut off
const MIN_KEPT = 0.8 // cleaning may drop at most 20% of the drawing's area
// Print the drawing.
const SILK_W = 0.2 // mm stroke (JLCPCB's minimum is 0.153)
const SILK_EDGE = 0.5 // stroke edge to board edge
const ART_EDGE = 1.5 // designed art: stroke edge to board edge
const SILK_GAP = 0.15 // stroke edge to front parts and holes
const SILK_MIN_LEN = 0.8 // drop crumbs shorter than this
const SILK_MAX_PATHS = 80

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

function rectInside(r: Rect, b: Board, margin = b.shape === 'drawing' ? CUT_MARGIN : EDGE_MARGIN): boolean {
  if (b.shape === 'drawing') return rectInPolygon(r, b.outline, margin)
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

/** Pull a part towards the board centre (a drawing's roomiest point) until its courtyard is inside the outline. */
function clampInside(p: Part, b: Board) {
  if (rectInside(partRect(p), b)) return
  const a = b.anchor ?? { x: 0, y: 0 }
  const dx = p.x - a.x
  const dy = p.y - a.y
  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i++) {
    const t = (lo + hi) / 2
    if (rectInside(partRect({ ...p, x: a.x + dx * t, y: a.y + dy * t }), b)) lo = t
    else hi = t
  }
  p.x = a.x + dx * lo
  p.y = a.y + dy * lo
}

function outlineFor(shape: 'circle' | 'rounded_rect', w: number, h: number, cr: number): Point[] {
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

// ---------- polygons (cut boards and silkscreen) ----------

function bboxOf(pts: Point[]): Rect {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const p of pts) {
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y)
    y1 = Math.max(y1, p.y)
  }
  return { x0, x1, y0, y1 }
}

/** The area a part may be placed in: the board's box, or a drawing's bounding box. */
function bounds(b: Board): Rect {
  return b.shape === 'drawing' ? bboxOf(b.outline) : { x0: -b.width / 2, x1: b.width / 2, y0: -b.height / 2, y1: b.height / 2 }
}

function polygonArea(poly: Point[]): number {
  let a = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j].x * poly[i].y - poly[i].x * poly[j].y
  return a / 2
}

function pointInPolygon(x: number, y: number, poly: Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const c = poly[j]
    if (a.y > y !== c.y > y && x < ((c.x - a.x) * (y - a.y)) / (c.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Does segment a-b touch the rectangle? (Liang-Barsky clip) */
function segmentHitsRect(ax: number, ay: number, bx: number, by: number, r: Rect): boolean {
  if (Math.max(ax, bx) < r.x0 || Math.min(ax, bx) > r.x1 || Math.max(ay, by) < r.y0 || Math.min(ay, by) > r.y1) return false
  const dx = bx - ax
  const dy = by - ay
  let t0 = 0
  let t1 = 1
  for (const [p, q] of [
    [-dx, ax - r.x0],
    [dx, r.x1 - ax],
    [-dy, ay - r.y0],
    [dy, r.y1 - ay],
  ]) {
    if (p === 0) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) {
      if (t > t1) return false
      if (t > t0) t0 = t
    } else {
      if (t < t0) return false
      if (t < t1) t1 = t
    }
  }
  return true
}

/** The rectangle grown by `margin` is inside the polygon and touches none of its edges. */
function rectInPolygon(r: Rect, poly: Point[], margin: number): boolean {
  if (!pointInPolygon((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, poly)) return false
  const g = grow(r, margin)
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (segmentHitsRect(poly[j].x, poly[j].y, poly[i].x, poly[i].y, g)) return false
  return true
}

function pointSegmentDistance(px: number, py: number, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2)) : 0
  return Math.hypot(px - a.x - t * dx, py - a.y - t * dy)
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  if (side(c, d, a) > 0 !== side(c, d, b) > 0 && side(a, b, c) > 0 !== side(a, b, d) > 0) return 0
  return Math.min(pointSegmentDistance(a.x, a.y, c, d), pointSegmentDistance(b.x, b.y, c, d), pointSegmentDistance(c.x, c.y, a, b), pointSegmentDistance(d.x, d.y, a, b))
}

function edgeDistance(x: number, y: number, poly: Point[]): number {
  let d = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, pointSegmentDistance(x, y, poly[j], poly[i]))
  return d
}

/** No two non-neighbouring edges touch. */
function isSimple(poly: Point[]): boolean {
  const n = poly.length
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (segmentDistance(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n]) < 1e-6) return false
    }
  return true
}

/** Douglas-Peucker on an open polyline (keeps both ends). `ok` can veto a shortcut. */
function simplifyLine(pts: Point[], tol: number, ok: (a: Point, b: Point) => boolean = () => true): Point[] {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()!
    if (j - i < 2) continue
    let at = i + 1
    let worst = -1
    for (let k = i + 1; k < j; k++) {
      const d = pointSegmentDistance(pts[k].x, pts[k].y, pts[i], pts[j])
      if (d > worst) {
        worst = d
        at = k
      }
    }
    if (worst > tol || !ok(pts[i], pts[j])) {
      keep[at] = 1
      stack.push([i, at], [at, j])
    }
  }
  return pts.filter((_, k) => keep[k])
}

/** Douglas-Peucker on a closed polygon. */
function simplifyLoop(poly: Point[], tol: number): Point[] {
  if (poly.length < 5) return poly
  let far = 0
  for (let i = 1; i < poly.length; i++) if (Math.hypot(poly[i].x - poly[0].x, poly[i].y - poly[0].y) > Math.hypot(poly[far].x - poly[0].x, poly[far].y - poly[0].y)) far = i
  const a = simplifyLine(poly.slice(0, far + 1), tol)
  const b = simplifyLine([...poly.slice(far), poly[0]], tol)
  return [...a.slice(0, -1), ...b.slice(0, -1)]
}

/** Cut every corner a little (Chaikin, at most `cut` mm along each edge). */
function soften(poly: Point[], cut: number): Point[] {
  const n = poly.length
  return poly.flatMap((v, i) => {
    const p = poly[(i + n - 1) % n]
    const q = poly[(i + 1) % n]
    const tp = Math.min(0.25, cut / (Math.hypot(p.x - v.x, p.y - v.y) || 1))
    const tq = Math.min(0.25, cut / (Math.hypot(q.x - v.x, q.y - v.y) || 1))
    return [
      { x: v.x + (p.x - v.x) * tp, y: v.y + (p.y - v.y) * tp },
      { x: v.x + (q.x - v.x) * tq, y: v.y + (q.y - v.y) * tq },
    ]
  })
}

/** The point inside the polygon farthest from its edge (where the coin cell has the most room). */
function roomiestPoint(poly: Point[]): Point {
  const bb = bboxOf(poly)
  let best = { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 }
  let room = -1
  const scan = (x0: number, x1: number, y0: number, y1: number, step: number) => {
    for (let x = x0; x <= x1; x += step)
      for (let y = y0; y <= y1; y += step) {
        if (!pointInPolygon(x, y, poly)) continue
        const d = edgeDistance(x, y, poly)
        if (d > room) {
          room = d
          best = { x, y }
        }
      }
  }
  scan(bb.x0, bb.x1, bb.y0, bb.y1, 1)
  const c = best
  scan(c.x - 1, c.x + 1, c.y - 1, c.y + 1, 0.25)
  return { x: round2(best.x), y: round2(best.y) }
}

// ---------- cleaning a traced outline ----------
// The outline is drawn into a 0.25 mm raster, closed (fills notches the mill can't cut), opened (cuts off spikes and
// necks too thin to survive), reduced to its biggest piece with no holes, and traced back into a smooth polygon.
// Working on a raster also makes self-crossing or messy traces safe.

type Raster = { nx: number; ny: number; x0: number; y0: number; cells: Uint8Array }

function rasterize(poly: Point[], pad: number): Raster {
  const bb = bboxOf(poly)
  const x0 = bb.x0 - pad
  const y0 = bb.y0 - pad
  const nx = Math.ceil((bb.x1 - bb.x0 + 2 * pad) / CELL) + 1
  const ny = Math.ceil((bb.y1 - bb.y0 + 2 * pad) / CELL) + 1
  const cells = new Uint8Array(nx * ny)
  const xs: number[] = []
  for (let j = 0; j < ny; j++) {
    const y = y0 + (j + 0.5) * CELL
    xs.length = 0
    for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
      const a = poly[i]
      const c = poly[k]
      if (a.y > y !== c.y > y) xs.push(a.x + ((y - a.y) * (c.x - a.x)) / (c.y - a.y))
    }
    xs.sort((p, q) => p - q)
    for (let s = 0; s + 1 < xs.length; s += 2) {
      const i0 = Math.max(0, Math.ceil((xs[s] - x0) / CELL - 0.5))
      const i1 = Math.min(nx - 1, Math.floor((xs[s + 1] - x0) / CELL - 0.5))
      for (let i = i0; i <= i1; i++) cells[j * nx + i] = 1
    }
  }
  return { nx, ny, x0, y0, cells }
}

/** Squared distance, in cells, from every cell to the nearest set cell (Felzenszwalb and Huttenlocher). */
function distanceTransform(src: Uint8Array, nx: number, ny: number): Float64Array {
  const d = new Float64Array(nx * ny)
  for (let k = 0; k < d.length; k++) d[k] = src[k] ? 0 : 1e20
  const n = Math.max(nx, ny)
  const f = new Float64Array(n)
  const out = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  const pass = (len: number) => {
    let k = 0
    v[0] = 0
    z[0] = -Infinity
    z[1] = Infinity
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      while (s <= z[k]) {
        k--
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      }
      k++
      v[k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++
      out[q] = (q - v[k]) ** 2 + f[v[k]]
    }
  }
  for (let x = 0; x < nx; x++) {
    for (let y = 0; y < ny; y++) f[y] = d[y * nx + x]
    pass(ny)
    for (let y = 0; y < ny; y++) d[y * nx + x] = out[y]
  }
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) f[x] = d[y * nx + x]
    pass(nx)
    for (let x = 0; x < nx; x++) d[y * nx + x] = out[x]
  }
  return d
}

/** Grow the set cells by r mm. */
function dilate(g: Uint8Array, nx: number, ny: number, r: number): Uint8Array {
  const d = distanceTransform(g, nx, ny)
  const r2 = (r / CELL) ** 2
  const out = new Uint8Array(g.length)
  for (let k = 0; k < out.length; k++) out[k] = d[k] <= r2 ? 1 : 0
  return out
}

/** Shrink the set cells by r mm. */
function erode(g: Uint8Array, nx: number, ny: number, r: number): Uint8Array {
  const d = distanceTransform(g.map((c) => 1 - c), nx, ny)
  const r2 = (r / CELL) ** 2
  const out = new Uint8Array(g.length)
  for (let k = 0; k < out.length; k++) out[k] = d[k] > r2 ? 1 : 0
  return out
}

/** 4-connected flood fill from `seeds` through cells where `pass` is true. */
function flood(nx: number, ny: number, seeds: number[], pass: (k: number) => boolean): Uint8Array {
  const seen = new Uint8Array(nx * ny)
  const queue = new Int32Array(nx * ny)
  let tail = 0
  for (const s of seeds)
    if (!seen[s] && pass(s)) {
      seen[s] = 1
      queue[tail++] = s
    }
  for (let head = 0; head < tail; head++) {
    const c = queue[head]
    const x = c % nx
    for (const nb of [x > 0 ? c - 1 : -1, x < nx - 1 ? c + 1 : -1, c - nx, c + nx]) {
      if (nb < 0 || nb >= nx * ny || seen[nb] || !pass(nb)) continue
      seen[nb] = 1
      queue[tail++] = nb
    }
  }
  return seen
}

/** The biggest 4-connected piece, with any holes in it filled. */
function biggestPiece(g: Uint8Array, nx: number, ny: number): Uint8Array {
  const done = new Uint8Array(g.length)
  let best: Uint8Array | undefined
  let bestSize = 0
  for (let s = 0; s < g.length; s++) {
    if (!g[s] || done[s]) continue
    const piece = flood(nx, ny, [s], (k) => g[k] === 1)
    let size = 0
    for (let k = 0; k < piece.length; k++)
      if (piece[k]) {
        done[k] = 1
        size++
      }
    if (size > bestSize) {
      bestSize = size
      best = piece
    }
  }
  if (!best) return new Uint8Array(g.length)
  const piece = best
  const border: number[] = []
  for (let x = 0; x < nx; x++) border.push(x, (ny - 1) * nx + x)
  for (let y = 0; y < ny; y++) border.push(y * nx, y * nx + nx - 1)
  const outside = flood(nx, ny, border, (k) => !piece[k])
  return outside.map((o) => 1 - o)
}

/** The outer boundary of a hole-free 4-connected piece, counter-clockwise, through cell corners. */
function traceRaster(g: Uint8Array, r: Raster): Point[] {
  const { nx, ny, x0, y0 } = r
  const W = nx + 1
  const next = new Int32Array(W * (ny + 1)).fill(-1)
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < nx && y < ny && g[y * nx + x] === 1
  let start = -1
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      if (!on(x, y)) continue
      if (!on(x, y - 1)) {
        next[y * W + x] = y * W + x + 1
        if (start < 0) start = y * W + x
      }
      if (!on(x + 1, y)) next[y * W + x + 1] = (y + 1) * W + x + 1
      if (!on(x, y + 1)) next[(y + 1) * W + x + 1] = (y + 1) * W + x
      if (!on(x - 1, y)) next[(y + 1) * W + x] = y * W + x
    }
  if (start < 0) return []
  const pts: Point[] = []
  let v = start
  for (let guard = 0; guard < next.length; guard++) {
    const vx = v % W
    pts.push({ x: x0 + vx * CELL, y: y0 + ((v - vx) / W) * CELL })
    v = next[v]
    if (v === start || v < 0) break
  }
  // drop the middle of straight runs
  return pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length]
    const b = pts[(i + 1) % pts.length]
    return (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x) !== 0
  })
}

/**
 * Clean a traced outline (mm) for milling. Returns the new outline and the share of the drawing's area it kept,
 * or null if nothing usable is left.
 */
function cleanOutline(poly: Point[]): { outline: Point[]; kept: number } | null {
  if (poly.length < 3 || Math.abs(polygonArea(poly)) < 25) return null
  const r = rasterize(poly, CLOSE_R + 1)
  const { nx, ny } = r
  let drawn = 0
  for (const c of r.cells) drawn += c
  let g = erode(dilate(r.cells, nx, ny, CLOSE_R), nx, ny, CLOSE_R)
  g = dilate(erode(g, nx, ny, OPEN_R), nx, ny, OPEN_R)
  g = biggestPiece(g, nx, ny)
  let kept = 0
  for (const c of g) kept += c
  if (!kept) return null
  let outline = soften(simplifyLoop(traceRaster(g, r), 0.2), 0.4)
  for (let tol = 0.3; outline.length > 240; tol += 0.1) outline = soften(simplifyLoop(traceRaster(g, r), tol), 0.4)
  outline = outline.map((p) => ({ x: round2(p.x), y: round2(p.y) })).filter((p, i, a) => i === 0 || p.x !== a[i - 1].x || p.y !== a[i - 1].y)
  while (outline.length > 3 && outline[0].x === outline.at(-1)!.x && outline[0].y === outline.at(-1)!.y) outline.pop()
  if (outline.length < 3 || !isSimple(outline)) return null
  return { outline, kept: kept / drawn }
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
type Spot = { x: number; y: number; rotation: Part['rotation']; rect: Rect }

// Where a part fits on a board, on a 1 mm grid. Cached: placeBack asks for the switch spots once per battery spot.
const spotCache = new WeakMap<Board, Map<string, Spot[]>>()

function spotsFor(kind: PartKind, b: Board, rotation: Part['rotation']): Spot[] {
  let byKind = spotCache.get(b)
  if (!byKind) spotCache.set(b, (byKind = new Map()))
  const key = `${kind}@${rotation}`
  let spots = byKind.get(key)
  if (!spots) {
    spots = []
    const { x0, x1, y0, y1 } = bounds(b)
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const rect = partRect({ kind, x, y, rotation })
        if (rectInside(rect, b)) spots.push({ x, y, rotation, rect })
      }
    }
    byKind.set(key, spots)
  }
  return spots
}

function gridCandidates(kind: PartKind, b: Board, rotations: Part['rotation'][], score: (p: Spot) => number): Candidate[] {
  const out: Candidate[] = []
  for (const rotation of rotations) for (const s of spotsFor(kind, b, rotation)) out.push({ x: s.x, y: s.y, rotation, score: score(s) })
  return out.sort((p, q) => p.score - q.score)
}

/**
 * Place the battery holder and master switch on the back where they cover the fewest resistors.
 * With a target (the battery drawn on the photo), the holder goes on the nearest spot to it that fits;
 * if no spot near it leaves room for the switch, the usual search runs.
 */
function placeBack(resistors: Part[], front: Part[], b: Board, target?: Point): { battery: Part; power: Part } {
  if (target) {
    const near = pairBack(resistors, front, b, target)
    if (near) return near
  }
  const any = pairBack(resistors, front, b)
  if (!any) throw new Error(`board ${b.width}x${b.height} mm has no room for the coin cell holder and power switch`)
  return any
}

function pairBack(resistors: Part[], front: Part[], b: Board, target?: Point): { battery: Part; power: Part } | undefined {
  const resRects = resistors.map((r) => grow(partRect(r), CLEARANCE))
  const covered = (rect: Rect) => resRects.reduce((s, r) => s + overlapArea(rect, r), 0)
  const frontHoles = holesOf(front)
  const frontRects = front.map((p) => grow(partRect(p), HOLE_KEEP))
  const mid = b.anchor ?? { x: 0, y: 0 } // the roomiest spot; the board centre unless the board is cut to a drawing

  // Near a target, distance leads (10 per mm) and a clash with a resistor costs more than moving 10 mm away.
  const batteries = gridCandidates('battery', b, [0, 90], ({ x, y, rotation, rect }) => {
    const holes = holesOnBatteryPads(x, y, rotation, frontHoles) * 1e6
    return target
      ? holes + covered(rect) * 1000 + Math.hypot(x - target.x, y - target.y) * 10
      : holes + covered(rect) * 100 + Math.hypot(x - mid.x, y - mid.y) * 0.1
  })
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
      const r = Math.hypot(x - mid.x, y - mid.y) || 1
      const outward = (lever.x * (x - mid.x) + lever.y * (y - mid.y)) / r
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
  if (!best || (target && best.bat.score >= 1e6)) return undefined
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
  const f = b.frame ?? b
  if (!box) return { x: 0, y: -f.height * 0.3 }
  const cy = (box[0] + box[2]) / 2
  const cx = (box[1] + box[3]) / 2
  const u = Math.min(1, Math.max(0, (cx - xmin) / Math.max(1, xmax - xmin)))
  const v = Math.min(1, Math.max(0, (cy - ymin) / Math.max(1, ymax - ymin)))
  return { x: (u - 0.5) * f.width, y: (0.5 - v) * f.height }
}

/** A drawing point (0-1000 photo coords, y down) to board mm: the landmarks' transform without the clamp. */
function fromPhoto(spec: IntentSpec, frame: { width: number; height: number }, p: Point): Point {
  const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
  const u = (p.x - xmin) / Math.max(1, xmax - xmin)
  const v = (p.y - ymin) / Math.max(1, ymax - ymin)
  return { x: (u - 0.5) * frame.width, y: (0.5 - v) * frame.height }
}

/** A cut board keeps the drawing's true proportions: the long side is 50 mm times the scale. */
function drawingFrame(spec: IntentSpec, opts: CompileOptions, scale: number): { width: number; height: number } {
  const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
  const ratio = (Math.max(1, xmax - xmin) / Math.max(1, ymax - ymin)) * (opts.imageAspect ?? 1)
  const long = LONG_SIDE_MM * scale
  return ratio >= 1 ? { width: round2(long), height: round2(long / ratio) } : { width: round2(long * ratio), height: round2(long) }
}

const netName = (groupId: string) => `G_${groupId.toUpperCase()}`

export function toNetlist(spec: IntentSpec, opts: CompileOptions = {}): Netlist {
  return plan(spec, opts).netlist
}

/** Parts and wires on a given board. Throws if the coin cell holder or power switch has no room. */
function place(spec: IntentSpec, board: Board): Netlist {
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

  const powerBox = spec.power_at ? landmark.get(spec.power_at)?.box_2d : undefined
  const { battery, power } = placeBack(resistors, front, board, powerBox ? toBoard(spec, board, powerBox) : undefined)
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

/** Every part inside the outline, no two parts on one side overlapping, no hole under the other side's parts. */
function placementOk({ board, parts }: Netlist): boolean {
  if (!parts.every((p) => rectInside(partRect(p), board))) return false
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++)
      if (parts[i].layer === parts[j].layer && overlapArea(partRect(parts[i]), partRect(parts[j])) > 0) return false
  for (const side of ['top', 'bottom'] as const) {
    const holes = holesOf(parts.filter((p) => p.layer === side))
    for (const other of parts.filter((p) => p.layer !== side)) {
      if (other.kind === 'battery' ? holesOnBatteryPads(other.x, other.y, other.rotation, holes) > 0 : holes.some((h) => overlapArea(holeRect(h), partRect(other)) > 0))
        return false
    }
  }
  return true
}

type Fit = { netlist: Netlist } | { why: string }

/**
 * Cut the board to the traced outline. The back parts already go wherever the outline has room (placeBack searches
 * the whole outline, starting from its roomiest point); if they still don't fit, the whole design grows in steps up
 * to 1.6x and 80 mm. Otherwise the caller falls back to the plain shape with the reason given here.
 */
function fitToDrawing(spec: IntentSpec, opts: CompileOptions, traced: Point[], cutFrom: number, designed = false): Fit {
  const base = Math.max(opts.scale ?? 1, cutFrom)
  let cleaned = 0
  let tried = 0
  for (const k of CUT_STEPS) {
    const scale = base * k
    const frame = drawingFrame(spec, opts, scale)
    const mm = traced.map((p) => fromPhoto(spec, frame, p))
    const clean = designed ? smoothOutline(mm) : cleanOutline(mm)
    if (!clean || clean.kept < MIN_KEPT) continue
    cleaned++
    const bb = bboxOf(clean.outline)
    if (Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) > CUT_MAX_MM) break
    tried++
    const board: Board = {
      shape: 'drawing',
      width: round2(bb.x1 - bb.x0),
      height: round2(bb.y1 - bb.y0),
      cornerRadius: 0,
      outline: clean.outline,
      frame,
      anchor: roomiestPoint(clean.outline),
      scale: round2(scale),
    }
    try {
      const netlist = place(spec, board)
      if (placementOk(netlist)) return { netlist }
    } catch {
      // no room for the coin cell holder at this size
    }
  }
  const what = designed ? 'designed shape' : 'drawing'
  if (!cleaned) return { why: designed ? 'The designed shape crosses itself' : "The drawing's outline is too thin or too broken to cut cleanly" }
  if (!tried) return { why: `A board cut to the ${what} would be more than ${CUT_MAX_MM} mm across` }
  return { why: `The ${what} is too narrow for the coin cell` }
}

/** A designed edge is already smooth: just thin its points, and refuse it if it crosses itself or is tiny. */
function smoothOutline(poly: Point[]): { outline: Point[]; kept: number } | null {
  if (poly.length < 3 || Math.abs(polygonArea(poly)) < 25) return null
  let outline = simplifyLoop(poly, 0.03)
  for (let tol = 0.06; outline.length > 240; tol *= 1.5) outline = simplifyLoop(poly, tol)
  outline = outline.map((p) => ({ x: round2(p.x), y: round2(p.y) })).filter((p, i, a) => i === 0 || p.x !== a[i - 1].x || p.y !== a[i - 1].y)
  while (outline.length > 3 && outline[0].x === outline.at(-1)!.x && outline[0].y === outline.at(-1)!.y) outline.pop()
  return outline.length >= 3 && isSimple(outline) ? { outline, kept: 1 } : null
}

/**
 * The edge the agent designed (core/shape.ts), in photo space, and the spec framed on it: its shape box becomes the
 * edge's bounding box, so a designed board is 50 mm on its long side like any other.
 */
function designedFrame(spec: IntentSpec, opts: CompileOptions): { spec: IntentSpec; curve: Point[] } | null {
  const curve = designedShape(spec.design, opts.imageAspect ?? 1)?.photo
  if (!curve || curve.length < 8) return null
  const ys = curve.map((p) => p.y)
  const xs = curve.map((p) => p.x)
  const clamp = (v: number) => Math.min(1000, Math.max(0, v))
  const box_2d = [clamp(Math.min(...ys)), clamp(Math.min(...xs)), clamp(Math.max(...ys)), clamp(Math.max(...xs))]
  if (box_2d[2] - box_2d[0] < 1 || box_2d[3] - box_2d[1] < 1) return null
  return { spec: { ...spec, shape: { ...spec.shape, box_2d } }, curve }
}

export type DesignedBoard = {
  /** The designed edge: the same points in photo space (0-1000) and in mm on the first-size board. */
  photo: Point[]
  mm: Point[]
  /** Whether the coin cell, switch and lights fit inside it (growing it up to 1.6x, like the build), and if not why. */
  fits: boolean
  why?: string
}

/** check_design's view of spec.design: the board it makes and whether everything fits. Null when there is no design. */
export function designedBoard(spec: IntentSpec, imageAspect = 1): DesignedBoard | null {
  spec = uprightSpec(spec, imageAspect)
  const design = designedFrame(spec, { imageAspect })
  if (!design) return null
  const frame = drawingFrame(design.spec, { imageAspect }, 1)
  const mm = design.curve.map((p) => fromPhoto(design.spec, frame, p))
  const fit = fitToDrawing(design.spec, { imageAspect }, design.curve, 0, true)
  return { photo: design.curve, mm, fits: 'netlist' in fit, ...('why' in fit ? { why: fit.why } : {}) }
}

/**
 * Board, parts and wires, plus whether the board could be cut to the drawing.
 * cutFrom: the smallest size factor a cut may start at (buildWithRetry grows a cut 15% from the last one it built).
 */
function plan(spec: IntentSpec, opts: CompileOptions, cutFrom = 0): { netlist: Netlist; cut?: Compiled['cut'] } {
  // A design drawn upright over a turned drawing: place everything in its upright frame (core/tilt.ts). The traced
  // outline is the turned drawing's, so it is no fallback then.
  const tilted = tiltOf(spec.design) !== 0
  spec = uprightSpec(spec, opts.imageAspect ?? 1)
  let cut: Compiled['cut']
  if (opts.cutToDrawing !== false) {
    // 1. The outline the agent designed. 2. The outline traced from the photo. 3. The plan's plain shape.
    let why: string | undefined
    const design = designedFrame(spec, opts)
    if (design) {
      const fit = fitToDrawing(design.spec, opts, design.curve, cutFrom, true)
      if ('netlist' in fit) return { netlist: withDrawing(fit.netlist, design.spec, opts), cut: { used: true, source: 'design' } }
      why = fit.why
    }
    if (opts.drawing && !tilted) {
      const traced = opts.drawing.outline
      const fit: Fit = traced && traced.length >= 3 ? fitToDrawing(spec, opts, traced, cutFrom) : { why: "The drawing's outline couldn't be found" }
      if ('netlist' in fit) return { netlist: withDrawing(fit.netlist, spec, opts), cut: { used: true } }
      why ??= fit.why
    }
    if (why) cut = { used: false, reason: `${why}, so the board is ${spec.shape.kind === 'circle' ? 'a circle' : 'a rounded rectangle'}.` }
  }
  return { netlist: withDrawing(place(spec, boardFor(spec, opts)), spec, opts), cut }
}

// ---------- print the drawing ----------

/** Points along a polyline at most `step` mm apart. */
function resample(line: Point[], step: number): Point[] {
  const out: Point[] = line.length ? [line[0]] : []
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]
    const b = line[i]
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })
  }
  return out
}

const lineLength = (line: Point[]) => line.reduce((s, p, i) => (i ? s + Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0), 0)

/**
 * Add the art to the top silkscreen, minus anything over a front part, a hole or too near the edge: the strokes the
 * agent designed (spec.design.art) when there are any, else the strokes traced from the photo.
 */
function withDrawing(netlist: Netlist, spec: IntentSpec, opts: CompileOptions): Netlist {
  if (opts.printDrawing === false) return netlist
  const art = designedArtLines(spec.design, opts.imageAspect ?? 1)
  const strokes = art.length ? art : opts.drawing?.strokes
  if (!strokes?.length) return netlist
  const { board, parts } = netlist
  const frame = board.frame ?? board
  const poly = board.outline
  const gap = SILK_W / 2 + SILK_GAP
  // front courtyards cover the LED, button and switch pads; holes go through both sides
  const keepouts = [
    ...parts.filter((p) => p.layer === 'top').map((p) => grow(partRect(p), gap)),
    ...holesOf(parts).map((h) => grow({ x0: h.x, x1: h.x, y0: h.y, y1: h.y }, h.r + gap)),
  ]
  const edge = (art.length ? ART_EDGE : SILK_EDGE) + SILK_W / 2
  const ok = (a: Point, b: Point) => {
    if (!pointInPolygon((a.x + b.x) / 2, (a.y + b.y) / 2, poly)) return false
    if (keepouts.some((r) => segmentHitsRect(a.x, a.y, b.x, b.y, r))) return false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (segmentDistance(a, b, poly[j], poly[i]) < edge) return false
    return true
  }
  const runs: Point[][] = []
  let drawnMm = 0
  for (const stroke of strokes) {
    const pts = resample(stroke.map((p) => fromPhoto(spec, frame, p)), 0.3)
    drawnMm += lineLength(pts)
    let run: Point[] = []
    for (let i = 0; i + 1 < pts.length; i++) {
      if (ok(pts[i], pts[i + 1])) {
        if (!run.length) run.push(pts[i])
        run.push(pts[i + 1])
      } else {
        if (run.length > 1) runs.push(run)
        run = []
      }
    }
    if (run.length > 1) runs.push(run)
  }
  let silkscreen = runs.map((r) => simplifyLine(r, 0.05, ok)).filter((r) => lineLength(r) >= SILK_MIN_LEN)
  if (silkscreen.length > SILK_MAX_PATHS) {
    const longest = new Set([...silkscreen].sort((p, q) => lineLength(q) - lineLength(p)).slice(0, SILK_MAX_PATHS))
    silkscreen = silkscreen.filter((r) => longest.has(r))
  }
  const printed = silkscreen.map((r) => r.map((p) => ({ x: round2(p.x), y: round2(p.y) })))
  const artStats = art.length ? { art: { drawnMm: round2(drawnMm), printedMm: round2(printed.reduce((t, r) => t + lineLength(r), 0)) } } : {}
  return { ...netlist, silkscreen: printed, ...artStats }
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
    ...(netlist.silkscreen ?? []).map(
      (line) => `    <silkscreenpath route={[${line.map((p) => `{ x: ${num(p.x)}, y: ${num(p.y)} }`).join(', ')}]} strokeWidth="${SILK_W}mm" layer="top" />`,
    ),
    ...netlist.wires.map((w) => `    <trace from=${JSON.stringify(sel(w.from))} to=${JSON.stringify(sel(w.to))} />`),
    '  </board>',
    ')',
    '',
  ]
  return lines.join('\n')
}

// ---------- compile and build ----------

export function compile(spec: IntentSpec, opts: CompileOptions = {}): Compiled {
  return compileFrom(spec, opts, 0)
}

function compileFrom(spec: IntentSpec, opts: CompileOptions, cutFrom: number): Compiled {
  const { netlist, cut } = plan(spec, opts, cutFrom)
  const leds = netlist.parts.filter((p) => p.kind === 'led').length
  return {
    ...(cut && { cut }),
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
  let cutFrom = 0
  for (let i = 0; i < maxTries; i++) {
    const scale = round2((opts.scale ?? 1) * 1.15 ** i)
    let compiled: Compiled
    try {
      compiled = compileFrom(spec, { ...opts, scale }, cutFrom)
    } catch (err) {
      // board too small for the holder: grow and try again
      if (i < maxTries - 1) continue
      throw err
    }
    // A board cut to the drawing may already have grown to fit: the next try grows it 15% from there, outline and
    // all. If that is too big, the next try falls back to the plain shape at the plain 15% step.
    if (compiled.netlist.board.scale) cutFrom = compiled.netlist.board.scale * 1.15
    const { circuitJson } = await build(compiled.code)
    const errors = buildErrors(circuitJson)
    last = { ...compiled, circuitJson, errors, tries: i + 1, scale }
    if (!errors.some(fixableBySize)) return last
  }
  return last!
}
