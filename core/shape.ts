// The board the agent designs (spec.design), as geometry. The edge is a few simple shapes (ellipses, rounded rects,
// polygons, smooth closed curves) placed on the photo, optionally mirrored about the product's centre line, joined
// into one and rounded: every inside corner and every outside corner gets the fillet radius. The art is a few clean
// strokes (circles, arcs, lines, smooth polylines) printed on the board.
//
// How the edge is made: the shapes are filled into a fine grid in square photo space (x times the photo's width /
// height, so a circle stays round), closed (inside corners and gaps get radius r) and opened (outside corners and
// tips get radius r, anything thinner than 2r goes) with exact distance transforms, and the edge is traced off the
// last distance field with marching squares, so the arcs are smooth rather than stair-stepped. Pure, no DOM: the
// compiler, check_design, the board render and the photo overlay all use the same edge.
import { catmullRom, type Pt } from './outline.js'
import type { ArtPart, BoardDesign, ShapePart } from './schema.js'

/** The board's long side in mm before any growing (compile.ts LONG_SIDE_MM): sets the fillet's size on the photo. */
export const DESIGN_LONG_MM = 50
export const DEFAULT_FILLET_MM = 3
export const MIN_FILLET_MM = 2.5
/** Grid cells along the shape's long side: 0.16 mm on a 50 mm board. */
const GRID = 320

export type DesignedShape = {
  /** The edge, closed (first point not repeated), in photo coords (0-1000, y down). */
  photo: Pt[]
  /** Corner radius used, in mm on the 50 mm board. */
  filletMm: number
  /** 1 when the left and right halves match exactly (about mirror_x, or the shape's own centre). */
  symmetry: number
  /** Area of the finished edge over the area of the shapes as placed: under ~0.85, something was cut off. */
  kept: number
  /** Separate pieces the shapes made. Only the biggest is kept. */
  pieces: number
  /** Per design part: the share of it inside the finished edge (a part left out shows up here). */
  partsKept: number[]
  /** Parts that couldn't be drawn (an ellipse without a box, a polygon with 2 points), by index. */
  invalid: { index: number; why: string }[]
  /** The mirror line in photo x, when the design is mirrored. */
  axis?: number
}

const toSq = (p: readonly number[], aspect: number): Pt => ({ x: p[1] * aspect, y: p[0] })
const area = (poly: Pt[]) => poly.reduce((s, p, i) => s + p.x * poly[(i + 1) % poly.length].y - poly[(i + 1) % poly.length].x * p.y, 0) / 2

function ellipse(cx: number, cy: number, rx: number, ry: number, n = 96, from = 0, to = 2 * Math.PI, closed = true): Pt[] {
  const steps = closed ? n : Math.max(2, Math.ceil((n * Math.abs(to - from)) / (2 * Math.PI)))
  return Array.from({ length: closed ? n : steps + 1 }, (_, i) => {
    const t = from + ((to - from) * i) / (closed ? n : steps)
    return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) }
  })
}

function roundedRect(x0: number, y0: number, x1: number, y1: number, r: number): Pt[] {
  const rr = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2))
  if (rr < 1e-6)
    return [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ]
  const corner = (cx: number, cy: number, a: number) => ellipse(cx, cy, rr, rr, 48, a, a + Math.PI / 2, false)
  return [...corner(x1 - rr, y0 + rr, -Math.PI / 2), ...corner(x1 - rr, y1 - rr, 0), ...corner(x0 + rr, y1 - rr, Math.PI / 2), ...corner(x0 + rr, y0 + rr, Math.PI)]
}

/** A box in square space, or null if it is missing or empty. */
function sqBox(box: readonly number[] | undefined, aspect: number) {
  if (!box || box.length !== 4) return null
  const [ymin, xmin, ymax, xmax] = box
  if (!(ymax > ymin && xmax > xmin)) return null
  return { x0: xmin * aspect, y0: ymin, x1: xmax * aspect, y1: ymax }
}

/** One edge part as a closed polygon in square space, or why it can't be drawn. */
function partPolygon(part: ShapePart, aspect: number): Pt[] | string {
  if (part.kind === 'ellipse' || part.kind === 'rect') {
    const b = sqBox(part.box, aspect)
    if (!b) return `needs a box [ymin, xmin, ymax, xmax] with ymin < ymax and xmin < xmax`
    if (part.kind === 'ellipse') return ellipse((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2)
    return roundedRect(b.x0, b.y0, b.x1, b.y1, ((part.round ?? 0.3) * Math.min(b.x1 - b.x0, b.y1 - b.y0)) / 2)
  }
  const pts = (part.points ?? []).filter((p) => p.length === 2).map((p) => toSq(p, aspect))
  if (pts.length < 3) return `needs at least 3 points`
  const poly = part.kind === 'spline' ? catmullRom(pts, true, 3) : pts
  return Math.abs(area(poly)) < 1 ? 'has no area: its points are in a line' : poly
}

const mirrorPoly = (poly: Pt[], ax: number) => poly.map((p) => ({ x: 2 * ax - p.x, y: p.y })).reverse()

// ---------- grid ----------

type Grid = { nx: number; ny: number; x0: number; y0: number; cell: number }
const INF = 1e20

/** Fill polygons into the grid (a node is in if it is inside any of them): one scanline per row. */
function fill(polys: Pt[][], g: Grid, into = new Uint8Array(g.nx * g.ny)): Uint8Array {
  const xs: number[] = []
  for (let j = 0; j < g.ny; j++) {
    const y = g.y0 + j * g.cell
    for (const poly of polys) {
      xs.length = 0
      for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
        const a = poly[k]
        const b = poly[i]
        if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y))
      }
      xs.sort((p, q) => p - q)
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(0, Math.ceil((xs[k] - g.x0) / g.cell))
        const to = Math.min(g.nx - 1, Math.floor((xs[k + 1] - g.x0) / g.cell))
        for (let i = from; i <= to; i++) into[j * g.nx + i] = 1
      }
    }
  }
  return into
}

/** Exact Euclidean distance (in cells) from every node to the nearest node where `feature` is 1 (Felzenszwalb). */
function edt(feature: Uint8Array, nx: number, ny: number): Float64Array {
  const n = Math.max(nx, ny)
  const f = new Float64Array(n)
  const d = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  const out = new Float64Array(nx * ny)
  for (let k = 0; k < out.length; k++) out[k] = feature[k] ? 0 : INF
  const pass = (len: number, get: (q: number) => number, set: (q: number, val: number) => void) => {
    for (let q = 0; q < len; q++) f[q] = get(q)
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
      d[q] = (q - v[k]) ** 2 + f[v[k]]
    }
    for (let q = 0; q < len; q++) set(q, d[q])
  }
  for (let i = 0; i < nx; i++)
    pass(
      ny,
      (q) => out[q * nx + i],
      (q, val) => (out[q * nx + i] = val),
    )
  for (let j = 0; j < ny; j++)
    pass(
      nx,
      (q) => out[j * nx + q],
      (q, val) => (out[j * nx + q] = val),
    )
  for (let k = 0; k < out.length; k++) out[k] = Math.sqrt(out[k])
  return out
}

/** Closed loops where `field` crosses 0 (inside is < 0), in grid units, linearly interpolated (marching squares). */
function contours(field: Float64Array, nx: number, ny: number): Pt[][] {
  const H = (i: number, j: number) => j * nx + i // edge (i,j)-(i+1,j)
  const V = (i: number, j: number) => nx * ny + j * nx + i // edge (i,j)-(i,j+1)
  const nb = new Int32Array(2 * nx * ny * 2).fill(-1)
  const link = (a: number, b: number) => {
    nb[2 * a + (nb[2 * a] < 0 ? 0 : 1)] = b
    nb[2 * b + (nb[2 * b] < 0 ? 0 : 1)] = a
  }
  const point = (key: number): Pt => {
    const vertical = key >= nx * ny
    const k = vertical ? key - nx * ny : key
    const i = k % nx
    const j = Math.floor(k / nx)
    const fa = field[k]
    const fb = field[vertical ? k + nx : k + 1]
    const t = fa / (fa - fb)
    return vertical ? { x: i, y: j + t } : { x: i + t, y: j }
  }
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = field[j * nx + i] < 0
      const b = field[j * nx + i + 1] < 0
      const c = field[(j + 1) * nx + i + 1] < 0
      const d = field[(j + 1) * nx + i] < 0
      const kase = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0)
      if (kase === 0 || kase === 15) continue
      const top = H(i, j)
      const bottom = H(i, j + 1)
      const left = V(i, j)
      const right = V(i + 1, j)
      switch (kase) {
        case 1:
        case 14:
          link(left, bottom)
          break
        case 2:
        case 13:
          link(bottom, right)
          break
        case 3:
        case 12:
          link(left, right)
          break
        case 4:
        case 11:
          link(top, right)
          break
        case 6:
        case 9:
          link(top, bottom)
          break
        case 7:
        case 8:
          link(top, left)
          break
        case 5:
        case 10: {
          const centre = (field[j * nx + i] + field[j * nx + i + 1] + field[(j + 1) * nx + i + 1] + field[(j + 1) * nx + i]) / 4 < 0
          // centre on the same side as b and d (case 5: inside; case 10: outside): a and c are cut off on their own
          if ((kase === 5) === centre) {
            link(top, left)
            link(bottom, right)
          } else {
            link(top, right)
            link(left, bottom)
          }
        }
      }
    }
  }
  const seen = new Uint8Array(2 * nx * ny)
  const loops: Pt[][] = []
  for (let start = 0; start < 2 * nx * ny; start++) {
    if (seen[start] || nb[2 * start] < 0) continue
    const loop: Pt[] = []
    let prev = -1
    let cur = start
    while (!seen[cur]) {
      seen[cur] = 1
      loop.push(point(cur))
      const next = nb[2 * cur] !== prev ? nb[2 * cur] : nb[2 * cur + 1]
      if (next < 0) break
      prev = cur
      cur = next
    }
    if (loop.length >= 3) loops.push(loop)
  }
  return loops
}

/** Douglas-Peucker on a closed loop. */
function simplifyClosed(loop: Pt[], tol: number): Pt[] {
  if (loop.length < 8) return loop
  const keep = new Uint8Array(loop.length)
  // split at the point farthest from the first, so the loop is two open runs
  let far = 0
  for (let i = 1; i < loop.length; i++) if (Math.hypot(loop[i].x - loop[0].x, loop[i].y - loop[0].y) > Math.hypot(loop[far].x - loop[0].x, loop[far].y - loop[0].y)) far = i
  const run = (from: number, to: number) => {
    const stack: [number, number][] = [[from, to]]
    while (stack.length) {
      const [s, e] = stack.pop()!
      const a = loop[s % loop.length]
      const b = loop[e % loop.length]
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9
      let best = -1
      let bestD = tol
      for (let k = s + 1; k < e; k++) {
        const p = loop[k % loop.length]
        const dd = Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len
        if (dd > bestD) {
          bestD = dd
          best = k
        }
      }
      if (best > 0) {
        keep[best % loop.length] = 1
        stack.push([s, best], [best, e])
      }
    }
  }
  keep[0] = keep[far] = 1
  run(0, far)
  run(far, loop.length)
  return loop.filter((_, i) => keep[i])
}

// ---------- the edge ----------

const cache = new Map<string, DesignedShape | null>()

/**
 * The designed edge, or null when no part can be drawn. aspect: photo width / height. Memoised: check_design, the
 * compiler and the render all ask for the same design.
 */
export function designedShape(design: Pick<BoardDesign, 'parts' | 'mirror_x' | 'fillet_mm'> | undefined, aspect = 1): DesignedShape | null {
  if (!design?.parts?.length) return null
  const key = `${aspect.toFixed(5)}|${JSON.stringify([design.parts, design.mirror_x, design.fillet_mm])}`
  if (cache.has(key)) return cache.get(key)!
  const shape = buildShape(design, aspect)
  if (cache.size > 64) cache.delete(cache.keys().next().value!)
  cache.set(key, shape)
  return shape
}

function buildShape(design: Pick<BoardDesign, 'parts' | 'mirror_x' | 'fillet_mm'>, aspect: number): DesignedShape | null {
  const invalid: DesignedShape['invalid'] = []
  const ax = design.mirror_x === undefined ? undefined : design.mirror_x * aspect
  // per part: its polygon and, when mirrored, its mirror image
  const parts: { index: number; polys: Pt[][] }[] = []
  design.parts.forEach((part, index) => {
    const poly = partPolygon(part, aspect)
    if (typeof poly === 'string') invalid.push({ index, why: poly })
    else parts.push({ index, polys: ax === undefined ? [poly] : [poly, mirrorPoly(poly, ax)] })
  })
  if (!parts.length) return null
  const all = parts.flatMap((p) => p.polys)
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const poly of all)
    for (const p of poly) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
  const long = Math.max(maxX - minX, maxY - minY)
  if (!(long > 1)) return null
  const filletMm = Math.max(MIN_FILLET_MM, design.fillet_mm ?? DEFAULT_FILLET_MM)
  const cell = long / GRID
  const r = (filletMm / DESIGN_LONG_MM) * GRID // fillet in cells
  const pad = Math.ceil(r) + 3
  // A mirrored design gets a grid that is mirrored too (node i <-> node nx-1-i), so the edge is exactly symmetric.
  let x0: number
  let nx: number
  if (ax !== undefined) {
    const half = Math.ceil(Math.max(ax - minX, maxX - ax) / cell) + pad
    x0 = ax - half * cell
    nx = 2 * half + 1
  } else {
    x0 = minX - pad * cell
    nx = Math.ceil((maxX - minX) / cell) + 2 * pad + 1
  }
  const y0 = minY - pad * cell
  const ny = Math.ceil((maxY - minY) / cell) + 2 * pad + 1
  const g: Grid = { nx, ny, x0, y0, cell }
  const N = nx * ny

  const shapes = fill(all, g)
  // close: grow by r, then shrink by r (inside corners and gaps narrower than 2r fill with radius-r curves)
  const toShapes = edt(shapes, nx, ny)
  const grown = new Uint8Array(N)
  for (let k = 0; k < N; k++) grown[k] = toShapes[k] <= r ? 0 : 1 // 1 = outside the grown shape
  const toOutside = edt(grown, nx, ny)
  // open: keep the centres at least r inside, then grow them back by r (outside corners get radius r)
  const centres = new Uint8Array(N)
  for (let k = 0; k < N; k++) centres[k] = toOutside[k] > r && toOutside[k] - r >= r + 0.5 ? 1 : 0
  const toCentres = edt(centres, nx, ny)
  const field = new Float64Array(N)
  for (let k = 0; k < N; k++) field[k] = toCentres[k] - r

  const loops = contours(field, nx, ny)
    .map((l) => ({ l, a: Math.abs(area(l)) }))
    .sort((p, q) => q.a - p.a)
  if (!loops.length) return null
  const main = loops[0]
  // other pieces: loops outside the main one (a loop inside it is a hole, which the cut fills)
  const pieces = 1 + loops.slice(1).filter((l) => l.a > 0.02 * main.a && !insideLoop(l.l[0], main.l)).length

  // the finished board as a mask (the main loop only), for the shares and symmetry
  const sq = main.l.map((p) => ({ x: x0 + p.x * cell, y: y0 + p.y * cell }))
  const board = fill([sq], g)
  let shapeCells = 0
  let boardCells = 0
  for (let k = 0; k < N; k++) {
    shapeCells += shapes[k]
    boardCells += board[k]
  }
  const partsKept = design.parts.map((_, index) => {
    const part = parts.find((p) => p.index === index)
    if (!part) return 0
    const own = fill(part.polys, g)
    let n = 0
    let inside = 0
    for (let k = 0; k < N; k++)
      if (own[k]) {
        n++
        inside += board[k]
      }
    return n ? inside / n : 0
  })
  const symmetry = mirrorMatch(board, g, ax === undefined ? undefined : (ax - x0) / cell)

  const photo = simplifyClosed(sq, cell * 0.12).map((p) => ({ x: p.x / aspect, y: p.y }))
  return {
    photo,
    filletMm,
    symmetry,
    kept: shapeCells ? boardCells / shapeCells : 0,
    pieces,
    partsKept,
    invalid,
    ...(design.mirror_x !== undefined ? { axis: design.mirror_x } : {}),
  }
}

function insideLoop(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Overlap of a mask with its mirror image (intersection over union) about column `axis` (default: its centroid). */
function mirrorMatch(mask: Uint8Array, g: Grid, axis?: number): number {
  let sx = 0
  let n = 0
  for (let k = 0; k < mask.length; k++)
    if (mask[k]) {
      sx += k % g.nx
      n++
    }
  if (!n) return 0
  const a = axis ?? sx / n
  let both = 0
  let either = 0
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const m = Math.round(2 * a - i)
      const here = mask[j * g.nx + i] === 1
      const there = m >= 0 && m < g.nx && mask[j * g.nx + m] === 1
      if (here && there) both++
      if (here || there) either++
    }
  return either ? both / either : 0
}

// ---------- the art ----------

/** One art part as polylines in square space (two when mirrored), or why it can't be drawn. */
function artLines(part: ArtPart, aspect: number, axis: number | undefined): Pt[][] | string {
  let line: Pt[]
  switch (part.kind) {
    case 'circle':
    case 'ellipse':
    case 'arc': {
      const b = sqBox(part.box, aspect)
      if (!b) return 'needs a box [ymin, xmin, ymax, xmax]'
      const cx = (b.x0 + b.x1) / 2
      const cy = (b.y0 + b.y1) / 2
      let rx = (b.x1 - b.x0) / 2
      let ry = (b.y1 - b.y0) / 2
      if (part.kind === 'circle') rx = ry = (rx + ry) / 2
      if (part.kind === 'arc') {
        const from = ((part.from ?? 30) * Math.PI) / 180
        let to = ((part.to ?? 150) * Math.PI) / 180
        if (to <= from) to += 2 * Math.PI
        line = ellipse(cx, cy, rx, ry, 72, from, to, false)
      } else {
        line = ellipse(cx, cy, rx, ry, 72)
        line.push(line[0])
      }
      break
    }
    case 'rect': {
      const b = sqBox(part.box, aspect)
      if (!b) return 'needs a box [ymin, xmin, ymax, xmax]'
      line = roundedRect(b.x0, b.y0, b.x1, b.y1, ((part.round ?? 0.3) * Math.min(b.x1 - b.x0, b.y1 - b.y0)) / 2)
      line.push(line[0])
      break
    }
    case 'line':
    case 'polyline': {
      const pts = (part.points ?? []).filter((p) => p.length === 2).map((p) => toSq(p, aspect))
      if (pts.length < 2) return 'needs at least 2 points'
      const closed = part.kind === 'polyline' && part.closed === true && pts.length >= 3
      line = part.kind === 'polyline' && part.smooth !== false ? catmullRom(pts, closed, 3) : [...pts]
      if (closed) line.push(line[0])
      break
    }
  }
  if (!part.mirror || axis === undefined) return [line]
  return [line, line.map((p) => ({ x: 2 * axis - p.x, y: p.y }))]
}

/**
 * The designed art as polylines in photo space (a closed one ends on its first point). Mirrored parts are mirrored
 * about mirror_x (or the edge's centre line when there is none).
 */
export function designedArtLines(design: Pick<BoardDesign, 'art' | 'parts' | 'mirror_x' | 'fillet_mm'> | undefined, aspect = 1): Pt[][] {
  if (!design?.art?.length) return []
  let axis = design.mirror_x
  if (axis === undefined && design.art.some((a) => a.mirror)) {
    const edge = designedShape(design, aspect)?.photo
    if (edge) axis = (Math.min(...edge.map((p) => p.x)) + Math.max(...edge.map((p) => p.x))) / 2
  }
  return design.art.flatMap((part) => {
    const lines = artLines(part, aspect, axis === undefined ? undefined : axis * aspect)
    return typeof lines === 'string' ? [] : lines.map((l) => l.map((p) => ({ x: p.x / aspect, y: p.y })))
  })
}

/** Art parts that can't be drawn, by index, with why. */
export function invalidArt(design: Pick<BoardDesign, 'art'> | undefined): { index: number; why: string }[] {
  return (design?.art ?? []).flatMap((part, index) => {
    const lines = artLines(part, 1, 0)
    return typeof lines === 'string' ? [{ index, why: lines }] : []
  })
}
