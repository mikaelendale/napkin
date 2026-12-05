// Curves and measures for the board the agent designs (core/shape.ts builds it): smooth curves through points, and
// the measures check_design uses on the finished edge (crossings, tight turns, thin necks). Pure, no DOM.

export type Pt = { x: number; y: number }

/** Spacing of the sampled curve, in square photo units (0.4% of the photo's height). */
const STEP = 4

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** Drop points within half a unit of the one before (and, on a loop, of the first). */
function dedupe(pts: Pt[], closed: boolean): Pt[] {
  const out = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 0.5)
  while (closed && out.length > 2 && dist(out[0], out[out.length - 1]) <= 0.5) out.pop()
  return out
}

/** One centripetal Catmull-Rom segment from p1 to p2 (Barry-Goldman), sampled at `k` steps (p2 itself not included). */
function segment(p0: Pt, p1: Pt, p2: Pt, p3: Pt, k: number, out: Pt[]) {
  const knot = (a: Pt, b: Pt) => Math.max(1e-4, Math.sqrt(dist(a, b)))
  const t0 = 0
  const t1 = t0 + knot(p0, p1)
  const t2 = t1 + knot(p1, p2)
  const t3 = t2 + knot(p2, p3)
  const lerp = (a: Pt, b: Pt, ta: number, tb: number, t: number): Pt => {
    const u = (t - ta) / (tb - ta)
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }
  }
  for (let j = 0; j < k; j++) {
    const t = t1 + ((t2 - t1) * j) / k
    const a1 = lerp(p0, p1, t0, t1, t)
    const a2 = lerp(p1, p2, t1, t2, t)
    const a3 = lerp(p2, p3, t2, t3, t)
    const b1 = lerp(a1, a2, t0, t2, t)
    const b2 = lerp(a2, a3, t1, t3, t)
    out.push(lerp(b1, b2, t1, t2, t))
  }
}

/**
 * A smooth curve through every point (centripetal Catmull-Rom: no loops or cusps between close points), sampled at
 * most `step` apart. A closed curve returns each point once (no repeated first point); an open one keeps both ends.
 */
export function catmullRom(points: Pt[], closed: boolean, step = STEP): Pt[] {
  const pts = dedupe(points, closed)
  const n = pts.length
  if (n < 2 || (closed && n < 3)) return pts
  const reflect = (a: Pt, b: Pt): Pt => ({ x: 2 * a.x - b.x, y: 2 * a.y - b.y })
  const at = (i: number): Pt => {
    if (closed) return pts[((i % n) + n) % n]
    if (i < 0) return reflect(pts[0], pts[1])
    if (i >= n) return reflect(pts[n - 1], pts[n - 2])
    return pts[i]
  }
  const out: Pt[] = []
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p1 = at(i)
    const p2 = at(i + 1)
    segment(at(i - 1), p1, p2, at(i + 2), Math.max(1, Math.ceil(dist(p1, p2) / step)), out)
  }
  if (!closed) out.push(pts[n - 1])
  return out
}

/** Even-odd point in polygon. */
export function insidePolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
}

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(c, d, a)
  const d2 = cross(c, d, b)
  const d3 = cross(a, b, c)
  const d4 = cross(a, b, d)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** The first place a closed polygon crosses itself, or null. */
export function selfCrossing(poly: Pt[]): Pt | null {
  const n = poly.length
  for (let i = 0; i < n; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % n]
    const lo = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }
    const hi = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const c = poly[j]
      const d = poly[(j + 1) % n]
      if (Math.max(c.x, d.x) < lo.x || Math.min(c.x, d.x) > hi.x || Math.max(c.y, d.y) < lo.y || Math.min(c.y, d.y) > hi.y) continue
      if (segmentsCross(a, b, c, d)) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
  }
  return null
}

/**
 * The tightest turn of a closed polygon in mm (radius of the circle through points ~`reach` mm before and after each
 * point), and where it is (index). Straight runs count as infinite.
 */
export function tightestTurn(mm: Pt[], reach = 1.5): { radius: number; index: number } {
  const n = mm.length
  const seg = mm.map((p, i) => dist(p, mm[(i + 1) % n]))
  const mean = seg.reduce((s, d) => s + d, 0) / Math.max(1, n)
  const k = Math.max(1, Math.min(Math.floor(n / 4), Math.round(reach / Math.max(1e-6, mean))))
  let best = { radius: Infinity, index: 0 }
  for (let i = 0; i < n; i++) {
    const a = mm[(i - k + n) % n]
    const b = mm[i]
    const c = mm[(i + k) % n]
    const area2 = Math.abs(cross(a, b, c))
    if (area2 < 1e-9) continue
    const r = (dist(a, b) * dist(b, c) * dist(c, a)) / (2 * area2)
    if (r < best.radius) best = { radius: r, index: i }
  }
  return best
}

/**
 * The narrowest neck of a closed polygon in mm: two points of the edge closer than `width` across the inside, where
 * the cut between them would split the board into two real pieces (each at least `minPiece` of the area). An ear or a
 * point is not a neck: one side of it is small. Null when there is none.
 */
export function narrowestNeck(mm: Pt[], width = 12, minPiece = 0.12): { width: number; i: number; j: number } | null {
  const n = mm.length
  if (n < 6) return null
  // prefix sums of the shoelace terms and of the edge length
  const term = mm.map((p, i) => {
    const q = mm[(i + 1) % n]
    return p.x * q.y - q.x * p.y
  })
  const pre = [0]
  const len = [0]
  for (let i = 0; i < n; i++) {
    pre.push(pre[i] + term[i])
    len.push(len[i] + dist(mm[i], mm[(i + 1) % n]))
  }
  const total = Math.abs(pre[n]) / 2
  const perimeter = len[n]
  let best: { width: number; i: number; j: number } | null = null
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      const d = dist(mm[i], mm[j])
      if (d >= width || (best && d >= best.width)) continue
      const along = len[j] - len[i]
      if (Math.min(along, perimeter - along) < Math.PI * width) continue // the same bend, not across the board
      const mid = { x: (mm[i].x + mm[j].x) / 2, y: (mm[i].y + mm[j].y) / 2 }
      if (!insidePolygon(mid, mm)) continue
      // the piece i..j closed by the chord j->i
      const piece = Math.abs(pre[j] - pre[i] + (mm[j].x * mm[i].y - mm[i].x * mm[j].y)) / 2
      if (Math.min(piece, total - piece) < minPiece * total) continue
      best = { width: d, i, j }
    }
  return best
}
