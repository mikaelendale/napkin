// Doodle tracing: the drawing's own outline (to cut the board) and its ink strokes (to print on the silkscreen).
// Pure TS, no AI, no DOM: runs in the browser (canvas ImageData) and in Node (decoded PNG/JPEG).
//
// Steps, all on a copy shrunk to ~400 px on its long side:
//  1. ink mask: greyscale (alpha composed over white), adaptive threshold against the local mean,
//     only in a window round the shape box grown by 20% (Gemini's box often clips ears and antennae).
//  2. outline: close small gaps, flood the background in from the border, keep the biggest filled shape,
//     cut off thin spurs that lead nowhere (an arrow to a note) but keep thin bridges between blobs
//     (a robot's antenna stick) and small tips (ears, star points), push out by a margin, trace the contour,
//     smooth (short moving average) and simplify (Douglas-Peucker).
//  3. strokes: the ink inside the outline, thinned to one-pixel centre lines and traced into polylines. Notes outside drop
//     out; a straight line that crosses the edge (an arrow from a note) is erased inside too, with its arrowhead.
import type { Box2D } from './schema.js'

/** A point in Gemini's box space: x and y from 0 to 1000 across the photo, y grows DOWN. */
export type Pt = { x: number; y: number }

/** RGBA pixels, row-major, 4 bytes per pixel (canvas ImageData, or a decoded PNG/JPEG). */
export type RGBAImage = { width: number; height: number; data: Uint8ClampedArray | Uint8Array }

export type Traced = {
  /** Closed polygon of the drawing's outer silhouette (no repeated last point), simplified, in Pt space; null if no clean outline was found. */
  outline: Pt[] | null
  /** Simplified ink polylines that belong to the drawing (inside the outline; notes and arrows that leave it are dropped), in Pt space. */
  strokes: Pt[][]
}

export type TraceOptions = {
  /** Points (Pt space) that must end up inside the outline, e.g. the landmark centres. Blobs under them are always kept. */
  keep?: Pt[]
  /** Working resolution, long side in px. Default 400. */
  maxSide?: number
  /** Cap on the total number of stroke points. Default 1500. */
  maxStrokePoints?: number
}

/** Why the outline was dropped (or 'ok'), plus timing; for previews and tests. */
export type TraceReport = Traced & { reason: string; ms: number; solidity: number; fill: number }

/** Trace the drawing inside `shapeBox` (Gemini's shape.box_2d, [ymin, xmin, ymax, xmax] 0-1000). */
export function traceDoodle(img: RGBAImage, shapeBox: Box2D, opts: TraceOptions = {}): Traced {
  const { outline, strokes } = traceDoodleReport(img, shapeBox, opts)
  return { outline, strokes }
}

export function traceDoodleReport(img: RGBAImage, shapeBox: Box2D, opts: TraceOptions = {}): TraceReport {
  const t0 = now()
  const small = shrink(img, opts.maxSide ?? 400)
  const { w, h } = small
  const [ymin, xmin, ymax, xmax] = shapeBox

  // Work in a window around the shape box, grown by 20% (Gemini's box often clips ears and antennae),
  // plus padding so dilation never hits the canvas edge. Notes inside the window drop out later: they are separate
  // shapes, or long thin spurs (arrows) hanging off the drawing.
  const bw = ((xmax - xmin) / 1000) * w
  const bh = ((ymax - ymin) / 1000) * h
  const sz = Math.sqrt(Math.max(1, bw * bh))
  const rc = clamp(Math.round(sz / 120), 1, 4) // closing radius
  const ro = clamp(Math.round(sz * 0.025), 2, 12) // opening radius (what counts as "thin")
  const margin = clamp(Math.round(sz * 0.025), 2, 12) // outline push-out
  const gx0 = Math.max(0, Math.floor(((xmin - GROW * (xmax - xmin)) / 1000) * w))
  const gy0 = Math.max(0, Math.floor(((ymin - GROW * (ymax - ymin)) / 1000) * h))
  const gx1 = Math.min(w, Math.ceil(((xmax + GROW * (xmax - xmin)) / 1000) * w))
  const gy1 = Math.min(h, Math.ceil(((ymax + GROW * (ymax - ymin)) / 1000) * h))
  const pad = margin + rc + 3
  const cw = gx1 - gx0 + 2 * pad
  const ch = gy1 - gy0 + 2 * pad
  const ox = gx0 - pad // canvas pixel (x, y) = working pixel (x + ox, y + oy)
  const oy = gy0 - pad
  const empty = (reason: string): TraceReport => ({ outline: null, strokes: [], reason, ms: now() - t0, solidity: 0, fill: 0 })
  if (cw <= 2 * pad || ch <= 2 * pad) return empty('shape box is empty')

  // 1. Ink mask on the canvas.
  const ink = inkMask(small, ox, oy, cw, ch, pad)
  const toPt = (x: number, y: number): Pt => ({ x: ((x + ox + 0.5) / w) * 1000, y: ((y + oy + 0.5) / h) * 1000 })
  const keepPx = (opts.keep ?? []).map((p) => ({ x: Math.round((p.x / 1000) * w - ox - 0.5), y: Math.round((p.y / 1000) * h - oy - 0.5) }))
  const shapePx = { x0: (xmin / 1000) * w - ox, y0: (ymin / 1000) * h - oy, x1: (xmax / 1000) * w - ox, y1: (ymax / 1000) * h - oy }

  // 2. Outline.
  const out = silhouette(ink, cw, ch, { rc, ro, keepPx, shapePx })
  let outline: Pt[] | null = null
  let region: Uint8Array
  if (out.mask) {
    const dist = distanceTo(out.mask, cw, ch)
    const pushed = within(dist, cw, ch, margin)
    const ring = outerContour(pushed, cw, ch)
    if (ring.length >= 8) {
      // Smooth the pixel staircase with a short moving average (corners round by ~1% of the size, no more),
      // then simplify to 0.5% of the size (1% leaves visible facets on circles).
      const poly = simplifyClosed(smoothRing(ring, Math.max(1, Math.round(sz * 0.01))), Math.max(0.75, sz * 0.005))
      outline = poly.map((p) => toPt(p.x, p.y))
    }
    region = within(dist, cw, ch, 2)
  } else {
    // No outline: the board is Gemini's shape, so print only what lies inside the shape box.
    region = new Uint8Array(cw * ch)
    for (let y = Math.max(0, Math.floor(shapePx.y0)); y < Math.min(ch, Math.ceil(shapePx.y1)); y++)
      for (let x = Math.max(0, Math.floor(shapePx.x0)); x < Math.min(cw, Math.ceil(shapePx.x1)); x++) region[y * cw + x] = 1
  }

  // 3. Strokes: the ink inside the region (an arrow crossing the edge is cut there; notes mostly outside drop whole), thinned and traced.
  const strokes = strokeLines(ink, region, cw, ch, sz, opts.maxStrokePoints ?? 1500, outline !== null).map((line) => line.map((p) => toPt(p.x, p.y)))

  return { outline, strokes, reason: outline ? 'ok' : out.reason, ms: now() - t0, solidity: out.solidity, fill: out.fill }
}

// ---------- geometry helpers (exported for tests and the compiler) ----------

/** Shoelace area (absolute). */
export function polygonArea(poly: Pt[]): number {
  let a = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y)
  return Math.abs(a) / 2
}

/** Ray-casting point-in-polygon. */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Monotone-chain convex hull. */
export function convexHull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  if (pts.length < 3) return pts
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lower: Pt[] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: Pt[] = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

// ---------- image ----------

type Grey = { w: number; h: number; g: Float32Array }

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const GROW = 0.2

/** Box-filter shrink to `maxSide` on the long side, greyscale with alpha composed over white. */
function shrink(img: RGBAImage, maxSide: number): Grey {
  const W = img.width
  const H = img.height
  const s = Math.min(1, maxSide / Math.max(W, H))
  const w = Math.max(1, Math.round(W * s))
  const h = Math.max(1, Math.round(H * s))
  // Big photos: read every 2nd (or 3rd...) pixel each way; each output pixel still averages several samples.
  const step = Math.max(1, Math.floor(W / w / 1.5))
  const xmap = new Int32Array(W)
  const colN = new Float32Array(w)
  for (let x = 0; x < W; x += step) colN[(xmap[x] = Math.min(w - 1, Math.floor((x * w) / W)))]++
  const rowN = new Float32Array(h)
  const sum = new Float32Array(w * h)
  const d = img.data
  const di = 4 * step
  for (let y = 0; y < H; y += step) {
    const ty = Math.min(h - 1, Math.floor((y * h) / H))
    rowN[ty]++
    const row = ty * w
    let i = y * W * 4
    for (let x = 0; x < W; x += step, i += di) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      const a = d[i + 3]
      sum[row + xmap[x]] += a === 255 ? lum : 255 - ((255 - lum) * a) / 255
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sum[y * w + x] /= rowN[y] * colN[x] || 1
  return { w, h, g: sum }
}

/** Adaptive threshold: ink where a pixel is clearly darker than its neighbourhood. Only inside the grown box. */
function inkMask(img: Grey, ox: number, oy: number, cw: number, ch: number, pad: number): Uint8Array {
  const { w, h, g } = img
  // Integral image over the whole picture so windows near the box edge see real context.
  const ii = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += g[y * w + x]
      ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row
    }
  }
  const R = Math.max(6, Math.round(Math.max(w, h) / 16))
  const out = new Uint8Array(cw * ch)
  for (let cy = pad; cy < ch - pad; cy++) {
    const y = cy + oy
    if (y < 0 || y >= h) continue
    const y0 = Math.max(0, y - R)
    const y1 = Math.min(h, y + R + 1)
    for (let cx = pad; cx < cw - pad; cx++) {
      const x = cx + ox
      if (x < 0 || x >= w) continue
      const x0 = Math.max(0, x - R)
      const x1 = Math.min(w, x + R + 1)
      const mean = (ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0))
      const v = g[y * w + x]
      if (v < mean * 0.8 && mean - v > 20) out[cy * cw + cx] = 1
    }
  }
  return out
}

// ---------- morphology (chamfer 3-4 distance transform) ----------

/** Chamfer 3-4 distance (x3) to the nearest set pixel, on a grid padded by one INF pixel: index (y+1)*(w+2)+x+1. */
function distanceTo(set: Uint8Array, w: number, h: number): Uint16Array {
  const W = w + 2
  const d = new Uint16Array(W * (h + 2)).fill(60000)
  for (let y = 0; y < h; y++) for (let x = 0, i = (y + 1) * W + 1; x < w; x++, i++) if (set[y * w + x]) d[i] = 0
  for (let y = 1; y <= h; y++)
    for (let i = y * W + 1, end = i + w; i < end; i++) {
      let v = d[i]
      if (v === 0) continue
      let t = d[i - 1] + 3
      if (t < v) v = t
      t = d[i - W] + 3
      if (t < v) v = t
      t = d[i - W - 1] + 4
      if (t < v) v = t
      t = d[i - W + 1] + 4
      if (t < v) v = t
      d[i] = v
    }
  for (let y = h; y >= 1; y--)
    for (let i = y * W + w, end = y * W; i > end; i--) {
      let v = d[i]
      if (v === 0) continue
      let t = d[i + 1] + 3
      if (t < v) v = t
      t = d[i + W] + 3
      if (t < v) v = t
      t = d[i + W + 1] + 4
      if (t < v) v = t
      t = d[i + W - 1] + 4
      if (t < v) v = t
      d[i] = v
    }
  return d
}

/** Pixels within `r` of `d`'s set (d from distanceTo). */
function within(d: Uint16Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(w * h)
  const lim = 3 * r
  for (let y = 0; y < h; y++) for (let x = 0, i = (y + 1) * (w + 2) + 1; x < w; x++, i++) out[y * w + x] = d[i] <= lim ? 1 : 0
  return out
}

function dilate(a: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return within(distanceTo(a, w, h), w, h, r)
}

function erode(a: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const inv = new Uint8Array(w * h)
  for (let i = 0; i < inv.length; i++) inv[i] = a[i] ? 0 : 1
  const out = within(distanceTo(inv, w, h), w, h, r)
  for (let i = 0; i < out.length; i++) out[i] ^= 1
  return out
}

/** 8-connected component labels (0 = background) and their sizes (index = label). Ignores the 1-px border. */
function components(a: Uint8Array, w: number, h: number): { labels: Int32Array; sizes: number[] } {
  const labels = new Int32Array(w * h)
  const sizes = [0]
  const stack = new Int32Array(w * h)
  // Border pixels are never labelled (and never reached: every mask here keeps a few empty pixels round the edge).
  for (let x = 0; x < w; x++) labels[x] = labels[(h - 1) * w + x] = -1
  for (let y = 0; y < h; y++) labels[y * w] = labels[y * w + w - 1] = -1
  const o0 = -w - 1, o1 = -w, o2 = -w + 1, o3 = -1, o4 = 1, o5 = w - 1, o6 = w, o7 = w + 1
  for (let start = w + 1; start < a.length - w - 1; start++) {
    if (!a[start] || labels[start]) continue
    const id = sizes.length
    let n = 0
    let sp = 0
    stack[sp++] = start
    labels[start] = id
    while (sp) {
      const i = stack[--sp]
      n++
      let j = i + o0
      if (a[j] && !labels[j]) (labels[j] = id), (stack[sp++] = j)
      j = i + o1
      if (a[j] && !labels[j]) (labels[j] = id), (stack[sp++] = j)
      j = i + o2
      if (a[j] && !labels[j]) (labels[j] = id), (stack[sp++] = j)
      j = i + o3
      if (a[j] && !labels[j]) (labels[j] = id), (stack[sp++] = j)
      j = i + o4
      if (a[j] && !labels[j]) (labels[j] = id), (stack[sp++] = j)
      j = i + o5
      if (a[j] && !labels[j]) (labels[j] = id), (stack[sp++] = j)
      j = i + o6
      if (a[j] && !labels[j]) (labels[j] = id), (stack[sp++] = j)
      j = i + o7
      if (a[j] && !labels[j]) (labels[j] = id), (stack[sp++] = j)
    }
    sizes.push(n)
  }
  for (let x = 0; x < w; x++) labels[x] = labels[(h - 1) * w + x] = 0
  for (let y = 0; y < h; y++) labels[y * w] = labels[y * w + w - 1] = 0
  return { labels, sizes }
}

// ---------- outline ----------

type Silhouette = { mask: Uint8Array | null; reason: string; solidity: number; fill: number }

function silhouette(
  ink: Uint8Array,
  w: number,
  h: number,
  p: { rc: number; ro: number; keepPx: { x: number; y: number }[]; shapePx: { x0: number; y0: number; x1: number; y1: number } },
): Silhouette {
  const none = (reason: string, solidity = 0, fill = 0): Silhouette => ({ mask: null, reason, solidity, fill })
  // Close small gaps, then flood the background in from the border (4-connected, so diagonal pinholes don't leak).
  const closed = erode(dilate(ink, w, h, p.rc), w, h, p.rc)
  // `filled` starts as "not reached"; the border is background (the ink mask leaves it empty), so start there.
  const filled = new Uint8Array(w * h).fill(1)
  const stack = new Int32Array(w * h)
  let sp = 0
  for (let x = 0; x < w; x++) (filled[x] = filled[(h - 1) * w + x] = 0), (stack[sp++] = x), (stack[sp++] = (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) (filled[y * w] = filled[y * w + w - 1] = 0), (stack[sp++] = y * w), (stack[sp++] = y * w + w - 1)
  while (sp) {
    const i = stack[--sp]
    const x = i % w
    let j = i - 1
    if (x > 0 && filled[j] && !closed[j]) (filled[j] = 0), (stack[sp++] = j)
    j = i + 1
    if (x < w - 1 && filled[j] && !closed[j]) (filled[j] = 0), (stack[sp++] = j)
    j = i - w
    if (j >= 0 && filled[j] && !closed[j]) (filled[j] = 0), (stack[sp++] = j)
    j = i + w
    if (j < filled.length && filled[j] && !closed[j]) (filled[j] = 0), (stack[sp++] = j)
  }

  // The biggest filled shape (separate notes drop out here), plus any shape under a keep point.
  const comp = components(filled, w, h)
  let best = 0
  for (let id = 1; id < comp.sizes.length; id++) if (comp.sizes[id] > comp.sizes[best]) best = id
  if (!best) return none('no ink found')
  const keepIds = new Set([best])
  for (const k of p.keepPx) if (k.x >= 0 && k.y >= 0 && k.x < w && k.y < h && comp.labels[k.y * w + k.x]) keepIds.add(comp.labels[k.y * w + k.x])
  const main = new Uint8Array(w * h)
  for (let i = 0; i < main.length; i++) main[i] = keepIds.has(comp.labels[i]) ? 1 : 0

  // Thin parts: open the shape; what survives are blobs, what's left over are spurs and bridges.
  const opened = dilate(erode(main, w, h, p.ro), w, h, p.ro)
  for (let i = 0; i < opened.length; i++) opened[i] &= main[i]
  const blobs = components(opened, w, h)
  let mainBlob = 0
  for (let id = 1; id < blobs.sizes.length; id++) if (blobs.sizes[id] > blobs.sizes[mainBlob]) mainBlob = id
  if (!mainBlob) return none('drawing is all thin lines')
  const keptBlob = new Uint8Array(blobs.sizes.length)
  keptBlob[mainBlob] = 1
  for (const k of p.keepPx) if (k.x >= 0 && k.y >= 0 && k.x < w && k.y < h && blobs.labels[k.y * w + k.x]) keptBlob[blobs.labels[k.y * w + k.x]] = 1
  for (let id = 1; id < blobs.sizes.length; id++) if (blobs.sizes[id] >= 0.015 * blobs.sizes[mainBlob]) keptBlob[id] = 1

  // Leftovers: keep bridges between kept blobs (an antenna stick) and short tips (ears, star points); drop long spurs (arrows to notes).
  const rest = new Uint8Array(w * h)
  for (let i = 0; i < rest.length; i++) rest[i] = main[i] && !opened[i] ? 1 : 0
  const spurs = components(rest, w, h)
  const touches: Set<number>[] = spurs.sizes.map(() => new Set<number>())
  const box = spurs.sizes.map(() => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }))
  for (let i = 0; i < rest.length; i++) {
    const id = spurs.labels[i]
    if (!id) continue
    const x = i % w
    const y = (i - x) / w
    const b = box[id]
    if (x < b.x0) b.x0 = x
    if (x > b.x1) b.x1 = x
    if (y < b.y0) b.y0 = y
    if (y > b.y1) b.y1 = y
    for (let k = 0; k < 4; k++) {
      const bl = blobs.labels[k === 0 ? i - 1 : k === 1 ? i + 1 : k === 2 ? i - w : i + w]
      if (bl && keptBlob[bl]) touches[id].add(bl)
    }
  }
  const keepSpur = new Uint8Array(spurs.sizes.length)
  for (let id = 1; id < spurs.sizes.length; id++) {
    const b = box[id]
    const extent = Math.hypot(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1)
    if (touches[id].size >= 2 || (touches[id].size === 1 && extent <= 6 * p.ro)) keepSpur[id] = 1
  }
  const mask = new Uint8Array(w * h)
  let area = 0
  for (let i = 0; i < mask.length; i++) {
    if ((opened[i] && keptBlob[blobs.labels[i]]) || (rest[i] && keepSpur[spurs.labels[i]])) {
      mask[i] = 1
      area++
    }
  }
  // Keep one piece: kept blobs whose bridge was dropped would float free.
  const pieces = components(mask, w, h)
  let piece = 0
  for (let id = 1; id < pieces.sizes.length; id++) if (pieces.sizes[id] > pieces.sizes[piece]) piece = id
  area = 0
  for (let i = 0; i < mask.length; i++) {
    mask[i] = pieces.labels[i] === piece ? 1 : 0
    area += mask[i]
  }

  // Quality gates: big enough, not too spiky.
  const shapeArea = Math.max(1, (p.shapePx.x1 - p.shapePx.x0) * (p.shapePx.y1 - p.shapePx.y0))
  const fill = area / shapeArea
  const pts: Pt[] = []
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const x = i % w
    const y = (i - x) / w
    if (!mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]) pts.push({ x, y })
  }
  const solidity = area / Math.max(1, polygonArea(convexHull(pts)))
  if (fill < 0.25) return none('outline covers too little of the shape box (open drawing?)', solidity, fill)
  if (solidity < 0.4) return none('outline is too spiky or fragmented', solidity, fill)
  return { mask, reason: 'ok', solidity, fill }
}

/** Moore-neighbour trace of the outer boundary of the top-left-most blob. Pixel centres. */
function outerContour(a: Uint8Array, w: number, h: number): Pt[] {
  let start = -1
  for (let i = 0; i < a.length; i++)
    if (a[i]) {
      start = i
      break
    }
  if (start < 0) return []
  const DX = [1, 1, 0, -1, -1, -1, 0, 1] // E SE S SW W NW N NE (clockwise, y down)
  const DY = [0, 1, 1, 1, 0, -1, -1, -1]
  const fg = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && a[y * w + x] === 1
  const sx = start % w
  const sy = (start - sx) / w
  let cx = sx
  let cy = sy
  let back = 4 // we arrived from the west (raster scan: the pixel to the left is background)
  const out: Pt[] = [{ x: cx, y: cy }]
  const startBack = back
  for (let steps = 0; steps < 4 * a.length; steps++) {
    let found = -1
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8
      if (fg(cx + DX[d], cy + DY[d])) {
        found = d
        break
      }
    }
    if (found < 0) break // single pixel
    const prev = (found + 7) % 8 // the background cell checked just before `found`, seen from the current pixel
    const bx = cx + DX[prev]
    const by = cy + DY[prev]
    cx += DX[found]
    cy += DY[found]
    // direction from the new pixel back to that background cell
    back = DX.findIndex((dx, i) => dx === bx - cx && DY[i] === by - cy)
    if (back < 0) back = (found + 4) % 8
    if (cx === sx && cy === sy && back === startBack) break
    out.push({ x: cx, y: cy })
  }
  return out
}

function perpDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len
}

function simplifyOpen(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [s, e] = stack.pop()!
    let idx = -1
    let max = eps
    for (let i = s + 1; i < e; i++) {
      const d = perpDist(pts[i], pts[s], pts[e])
      if (d > max) {
        max = d
        idx = i
      }
    }
    if (idx >= 0) {
      keep[idx] = 1
      stack.push([s, idx], [idx, e])
    }
  }
  return pts.filter((_, i) => keep[i])
}

function simplifyClosed(ring: Pt[], eps: number): Pt[] {
  if (ring.length < 4) return ring
  // split at the point farthest from the first, simplify both halves
  let far = 0
  let max = -1
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i].x - ring[0].x, ring[i].y - ring[0].y)
    if (d > max) {
      max = d
      far = i
    }
  }
  const a = simplifyOpen(ring.slice(0, far + 1), eps)
  const b = simplifyOpen([...ring.slice(far), ring[0]], eps)
  return [...a.slice(0, -1), ...b.slice(0, -1)]
}

/** Chaikin corner cutting on an open line (ends stay put): turns a pixel staircase into a smooth pen line. */
function chaikin(pts: Pt[]): Pt[] {
  if (pts.length < 3) return pts
  const out: Pt[] = [pts[0]]
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    out.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y }, { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y })
  }
  out.push(pts[pts.length - 1])
  return out
}

/** Circular moving average over a closed pixel chain. */
function smoothRing(ring: Pt[], k: number): Pt[] {
  const n = ring.length
  if (n < 2 * k + 3) return ring
  return ring.map((_, i) => {
    let x = 0
    let y = 0
    for (let j = -k; j <= k; j++) {
      const p = ring[(i + j + n) % n]
      x += p.x
      y += p.y
    }
    return { x: x / (2 * k + 1), y: y / (2 * k + 1) }
  })
}

// ---------- strokes ----------

function strokeLines(ink: Uint8Array, region: Uint8Array, w: number, h: number, sz: number, maxPoints: number, edgeIsDrawing: boolean): Pt[][] {
  // Whole ink components first: one that is mostly outside (a note, a letter grazing the edge) is dropped entirely.
  const comp = components(ink, w, h)
  const inside = new Array<number>(comp.sizes.length).fill(0)
  for (let i = 0; i < ink.length; i++) if (comp.labels[i] && region[i]) inside[comp.labels[i]]++
  const kept = new Uint8Array(w * h)
  for (let i = 0; i < ink.length; i++) {
    const id = comp.labels[i]
    if (id && inside[id] >= 0.5 * comp.sizes[id]) kept[i] = 1
  }
  const skel = thin(kept, w, h)
  // A straight line that comes in across the drawing's edge is a pointer (an arrow from a note): erase it inside too.
  if (edgeIsDrawing) dropPointers(skel, region, w, sz)
  for (let i = 0; i < skel.length; i++) if (!region[i]) skel[i] = 0
  // Specks: dust, and the stub left where a cut line met the edge.
  const pieces = components(skel, w, h)
  const minLen = Math.max(3, Math.round(sz * 0.015))
  for (let i = 0; i < skel.length; i++) if (pieces.labels[i] && pieces.sizes[pieces.labels[i]] < minLen) skel[i] = 0
  // Lines shorter than 2% of the drawing are noise (paper grain, a dot of ink), not pen strokes.
  const minStroke = Math.max(3, sz * 0.02)
  const lines = traceSkeleton(skel, w)
    .filter((l) => l.length >= 2 && pathLength(l) >= minStroke)
    .map((l) => chaikin(chaikin(l)))
  // Simplify to 0.3% of the drawing: smooth curves, no visible facets.
  let eps = Math.max(0.5, sz * 0.003)
  let out = lines.map((l) => simplifyOpen(l, eps))
  while (out.reduce((n, l) => n + l.length, 0) > maxPoints && eps < 8) {
    eps *= 1.5
    out = lines.map((l) => simplifyOpen(l, eps))
  }
  return out
}

/**
 * Erase skeleton lines that cross the region's edge and run straight on inside it: arrows from notes, a cut stem.
 * From each crossing, walk inward while the line stays within a narrow band around its incoming direction (straight
 * through crossings, stopping at a bend, an end or a T), erase the walk, then erase short barbs at its end that point
 * back along it (an arrowhead). The drawing's own lines never cross the edge: the region contains them.
 */
function dropPointers(sk: Uint8Array, region: Uint8Array, w: number, sz: number) {
  const OFF = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]
  const X = (i: number) => i % w
  const Y = (i: number) => (i - (i % w)) / w
  const band = Math.max(2, sz * 0.03)
  const maxSteps = Math.round(sz)
  const barbMax = Math.max(4, sz * 0.08)
  const starts: number[] = []
  for (let i = w + 1; i < sk.length - w - 1; i++) {
    if (!sk[i] || !region[i]) continue
    for (const o of OFF) if (sk[i + o] && !region[i + o]) {
      starts.push(i)
      break
    }
  }
  for (const s of starts) {
    if (!sk[s]) continue
    // Incoming direction: from a point ~8 px back along the outside part to the crossing.
    let o = s
    const seenOut = new Set<number>([s])
    for (let k = 0; k < 8; k++) {
      const next = OFF.map((d) => o + d).find((j) => sk[j] && !region[j] && !seenOut.has(j))
      if (next === undefined) break
      seenOut.add(next)
      o = next
    }
    let dx = X(s) - X(o)
    let dy = Y(s) - Y(o)
    const len = Math.hypot(dx, dy)
    if (len < 3) continue
    dx /= len
    dy /= len
    const along = (i: number) => (X(i) - X(s)) * dx + (Y(i) - Y(s)) * dy
    const off = (i: number) => Math.abs((X(i) - X(s)) * dy - (Y(i) - Y(s)) * dx)
    const path = [s]
    const on = new Set<number>(path)
    let cur = s
    for (let step = 0; step < maxSteps; step++) {
      // Next pixel: within 45 degrees of the line's direction and close to the line; at a crossing the straight way
      // on beats the other stroke. Nothing there: hop over the crossing's clutter (up to 4 px) to where the line resumes.
      let best = -1
      let bestScore = -Infinity
      const a0 = along(cur)
      for (const d of OFF) {
        const j = cur + d
        if (!sk[j] || !region[j] || on.has(j) || off(j) > band) continue
        const sx = X(j) - X(cur)
        const sy = Y(j) - Y(cur)
        const proj = sx * dx + sy * dy
        if (proj < 0.7 * Math.hypot(sx, sy)) continue
        const score = proj - 1.5 * off(j)
        if (score > bestScore) (best = j), (bestScore = score)
      }
      if (best < 0) {
        const cx = X(cur)
        const cy = Y(cur)
        for (let yy = Math.max(1, cy - 4); yy <= Math.min(sk.length / w - 2, cy + 4); yy++)
          for (let xx = Math.max(1, cx - 4); xx <= Math.min(w - 2, cx + 4); xx++) {
            const j = yy * w + xx
            if (!sk[j] || !region[j] || on.has(j)) continue
            const da = along(j) - a0
            const dj = off(j)
            if (da < 1.5 || da > 5 || dj > 2.5) continue
            const score = -dj - 0.2 * da
            if (score > bestScore) (best = j), (bestScore = score)
          }
      }
      if (best < 0) break
      path.push(best)
      on.add(best)
      cur = best
    }
    if (along(cur) < 3) continue // barely went in: leave it to the speck filter
    for (const i of path) sk[i] = 0
    // Arrowhead barbs: short pieces left floating next to the erased end of the line.
    const ex = X(cur)
    const ey = Y(cur)
    const near = (i: number) => Math.hypot(X(i) - ex, Y(i) - ey) <= barbMax
    const seen = new Set<number>()
    for (const p of path) {
      if (!near(p)) continue
      for (const d of OFF) {
        const q = p + d
        if (!sk[q] || seen.has(q)) continue
        // collect the piece q belongs to, giving up once it gets long or wanders off
        const piece = [q]
        seen.add(q)
        let ok = true
        for (let k = 0; k < piece.length && ok; k++)
          for (const e of OFF) {
            const r = piece[k] + e
            if (!sk[r] || seen.has(r)) continue
            if (!near(r) || piece.length > 2 * barbMax) {
              ok = false
              break
            }
            seen.add(r)
            piece.push(r)
          }
        if (ok) for (const r of piece) sk[r] = 0
      }
    }
  }
}

function pathLength(l: Pt[]): number {
  let s = 0
  for (let i = 1; i < l.length; i++) s += Math.hypot(l[i].x - l[i - 1].x, l[i].y - l[i - 1].y)
  return s
}

/** Zhang–Suen thinning to one-pixel centre lines. Visits only foreground pixels; the 1-px border must be empty. */
function thin(src: Uint8Array, w: number, h: number): Uint8Array {
  const a = src.slice()
  const list = new Int32Array(a.length)
  let n = 0
  for (let y = 1; y < h - 1; y++) for (let i = y * w + 1, end = y * w + w - 1; i < end; i++) if (a[i]) list[n++] = i
  const del = new Int32Array(n)
  let changed = true
  while (changed) {
    changed = false
    for (let pass = 0; pass < 2; pass++) {
      let nd = 0
      for (let k = 0; k < n; k++) {
        const i = list[k]
        const p2 = a[i - w], p3 = a[i - w + 1], p4 = a[i + 1], p5 = a[i + w + 1]
        const p6 = a[i + w], p7 = a[i + w - 1], p8 = a[i - 1], p9 = a[i - w - 1]
        const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
        if (b < 2 || b > 6) continue
        const t =
          (p2 < p3 ? 1 : 0) + (p3 < p4 ? 1 : 0) + (p4 < p5 ? 1 : 0) + (p5 < p6 ? 1 : 0) +
          (p6 < p7 ? 1 : 0) + (p7 < p8 ? 1 : 0) + (p8 < p9 ? 1 : 0) + (p9 < p2 ? 1 : 0)
        if (t !== 1) continue
        if (pass === 0 ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0 : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0) del[nd++] = i
      }
      for (let k = 0; k < nd; k++) a[del[k]] = 0
      if (nd) {
        changed = true
        let m = 0
        for (let k = 0; k < n; k++) if (a[list[k]]) list[m++] = list[k]
        n = m
      }
    }
  }
  return a
}

/** Walk a one-pixel skeleton into polylines: from endpoints first, then leftover loops. */
function traceSkeleton(sk: Uint8Array, w: number): Pt[][] {
  const N4 = [-1, 1, -w, w]
  const ND = [-w - 1, -w + 1, w - 1, w + 1]
  const nbrs = (i: number) => {
    const out: number[] = []
    const x = i % w
    for (const d of [...N4, ...ND]) {
      const j = i + d
      if (j < 0 || j >= sk.length) continue
      const jx = j % w
      if (Math.abs(jx - x) > 1) continue
      if (sk[j]) out.push(j)
    }
    return out
  }
  const seen = new Uint8Array(sk.length)
  const lines: Pt[][] = []
  const walk = (start: number) => {
    const line = [start]
    seen[start] = 1
    let cur = start
    let prev = -1
    for (;;) {
      const next = nbrs(cur).find((j) => !seen[j])
      if (next === undefined) {
        // connect to a junction already drawn, so branches meet
        const join = nbrs(cur).find((j) => j !== prev && j !== start && line.length > 1)
        if (join !== undefined && !line.includes(join)) line.push(join)
        else if (line.length > 2 && nbrs(cur).includes(start)) line.push(start)
        break
      }
      seen[next] = 1
      line.push(next)
      prev = cur
      cur = next
    }
    lines.push(line.map((i) => ({ x: i % w, y: Math.floor(i / w) })))
  }
  for (let i = 0; i < sk.length; i++) if (sk[i] && !seen[i] && nbrs(i).length === 1) walk(i)
  for (let i = 0; i < sk.length; i++) if (sk[i] && !seen[i]) walk(i)
  return lines
}
