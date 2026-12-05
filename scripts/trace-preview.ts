// Trace previews: for every sample photo with a saved spec, draw what core/trace.ts finds.
// Faded photo, the board outline (thick), the printed strokes (thin), the shape box (grey) and landmark centres (dots).
//
//   pnpm exec tsx scripts/trace-preview.ts                  # writes samples/trace/<name>.png
//   pnpm exec tsx scripts/trace-preview.ts --only cat,star  # names containing these
//   pnpm exec tsx scripts/trace-preview.ts --sheet /tmp/sheet.png   # also one contact sheet of all previews
//
// The sample loader and decoder are exported for tests/trace.test.ts.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import jpeg from 'jpeg-js'
import { PNG } from 'pngjs'
import type { Box2D, IntentSpec } from '../core/schema.js'
import { traceDoodleReport, type Pt, type RGBAImage } from '../core/trace.js'

const ROOT = path.resolve(import.meta.dirname, '..')
export const TRACE_DIR = path.join(ROOT, 'samples', 'trace')

export type Sample = { name: string; file: string; spec: IntentSpec }

/** Every sample photo that has a saved spec: e2e results, scorecard rows, hero runs, and samples/trace/*.json (webcam). */
export function loadSamples(): Sample[] {
  const out: Sample[] = []
  const add = (name: string, file: string, spec: IntentSpec | null | undefined) => {
    if (spec && existsSync(file)) out.push({ name, file, spec })
  }
  const json = (f: string) => JSON.parse(readFileSync(f, 'utf8'))
  const results = path.join(ROOT, 'samples', 'results')
  for (const f of readdirSync(results).filter((f) => f.endsWith('.json')).sort()) {
    const r = json(path.join(results, f))
    if (typeof r.image === 'string') add(f.replace(/\.json$/, ''), path.join(ROOT, r.image), r.spec)
  }
  const scorecard = path.join(ROOT, 'samples', 'scorecard', 'results.json')
  if (existsSync(scorecard))
    for (const r of json(scorecard).rows as { image: string; spec: IntentSpec | null }[])
      add(`scorecard-${r.image.replace(/\.[^.]+$/, '')}`, path.join(ROOT, 'samples', 'scorecard', r.image), r.spec)
  const hero = path.join(ROOT, 'samples', 'hero')
  for (const f of readdirSync(hero).filter((f) => f.endsWith('.run.json')).sort()) {
    const r = json(path.join(hero, f))
    if (typeof r.photo === 'string') add(`hero-${f.replace(/\.run\.json$/, '')}`, path.join(hero, r.photo), r.spec)
  }
  // Extra photos saved for tracing (the webcam capture): { image, spec }. Other JSON here (board dumps) is skipped.
  for (const f of readdirSync(TRACE_DIR).filter((f) => f.endsWith('.json')).sort()) {
    const r = json(path.join(TRACE_DIR, f))
    if (typeof r.image === 'string' && r.spec) add(f.replace(/\.json$/, ''), path.join(ROOT, r.image), r.spec)
  }
  return out
}

/** PNG (any bit depth, with or without alpha) or JPEG to 8-bit RGBA. */
export function decodeImage(file: string): RGBAImage {
  const buf = readFileSync(file)
  if (buf.readUInt32BE(0) === 0x89504e47) {
    const png = PNG.sync.read(buf)
    return { width: png.width, height: png.height, data: png.data }
  }
  const j = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true })
  return { width: j.width, height: j.height, data: j.data }
}

export const boxCentre = ([ymin, xmin, ymax, xmax]: Box2D): Pt => ({ x: (xmin + xmax) / 2, y: (ymin + ymax) / 2 })
export const landmarkCentres = (spec: IntentSpec): Pt[] => spec.landmarks.map((l) => boxCentre(l.box_2d))

// ---------- drawing ----------

type RGB = [number, number, number]
type Canvas = { w: number; h: number; d: Uint8Array }

function faded(img: RGBAImage, maxSide: number): Canvas {
  const s = Math.min(1, maxSide / Math.max(img.width, img.height))
  const w = Math.round(img.width * s)
  const h = Math.round(img.height * s)
  const d = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // nearest sample is enough for a preview; alpha over white, then fade to 45% so the overlay reads
      const i = (Math.min(img.height - 1, Math.floor(y / s)) * img.width + Math.min(img.width - 1, Math.floor(x / s))) * 4
      const a = img.data[i + 3] / 255
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) d[o + c] = Math.round(255 - 0.45 * (255 - (img.data[i + c] * a + 255 * (1 - a))))
      d[o + 3] = 255
    }
  return { w, h, d }
}

function dot(cv: Canvas, x: number, y: number, r: number, col: RGB) {
  for (let yy = Math.floor(y - r); yy <= Math.ceil(y + r); yy++)
    for (let xx = Math.floor(x - r); xx <= Math.ceil(x + r); xx++) {
      if (xx < 0 || yy < 0 || xx >= cv.w || yy >= cv.h || (xx - x) ** 2 + (yy - y) ** 2 > r * r) continue
      const o = (yy * cv.w + xx) * 4
      cv.d[o] = col[0]
      cv.d[o + 1] = col[1]
      cv.d[o + 2] = col[2]
    }
}

function line(cv: Canvas, a: Pt, b: Pt, r: number, col: RGB, dash = 0) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2))
  for (let i = 0; i <= n; i++) {
    if (dash && Math.floor((i / 2 / dash) % 2) === 1) continue
    dot(cv, a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n, r, col)
  }
}

const OUTLINE: RGB = [230, 80, 20]
const STROKE: RGB = [20, 90, 220]
const BOX: RGB = [150, 150, 150]
const MARK: RGB = [0, 160, 80]

export function renderPreview(img: RGBAImage, spec: IntentSpec, traced: { outline: Pt[] | null; strokes: Pt[][] }, maxSide = 500): Canvas {
  const cv = faded(img, maxSide)
  const px = (p: Pt): Pt => ({ x: (p.x / 1000) * cv.w, y: (p.y / 1000) * cv.h })
  const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
  const corners = [{ x: xmin, y: ymin }, { x: xmax, y: ymin }, { x: xmax, y: ymax }, { x: xmin, y: ymax }].map(px)
  for (let i = 0; i < 4; i++) line(cv, corners[i], corners[(i + 1) % 4], 0.5, BOX, 4)
  if (traced.outline) {
    const o = traced.outline.map(px)
    for (let i = 0; i < o.length; i++) line(cv, o[i], o[(i + 1) % o.length], 1.6, OUTLINE)
  } else {
    line(cv, corners[0], corners[2], 1.2, OUTLINE, 6) // no outline: a dashed cross over the shape box
    line(cv, corners[1], corners[3], 1.2, OUTLINE, 6)
  }
  for (const s of traced.strokes) {
    const p = s.map(px)
    for (let i = 1; i < p.length; i++) line(cv, p[i - 1], p[i], 0.6, STROKE)
  }
  for (const c of landmarkCentres(spec)) dot(cv, px(c).x, px(c).y, 3, MARK)
  return cv
}

function encode(cv: Canvas): Buffer {
  const png = new PNG({ width: cv.w, height: cv.h })
  png.data = Buffer.from(cv.d)
  return PNG.sync.write(png)
}

function sheet(tiles: Canvas[], cols: number, cell: number): Canvas {
  const rows = Math.ceil(tiles.length / cols)
  const cv: Canvas = { w: cols * cell, h: rows * cell, d: new Uint8Array(cols * cell * rows * cell * 4).fill(255) }
  tiles.forEach((t, k) => {
    const s = Math.min(1, (cell - 6) / Math.max(t.w, t.h))
    const ox = (k % cols) * cell + 3
    const oy = Math.floor(k / cols) * cell + 3
    for (let y = 0; y < Math.floor(t.h * s); y++)
      for (let x = 0; x < Math.floor(t.w * s); x++) {
        const i = (Math.floor(y / s) * t.w + Math.floor(x / s)) * 4
        const o = ((oy + y) * cv.w + ox + x) * 4
        cv.d.set(t.d.subarray(i, i + 4), o)
      }
  })
  return cv
}

async function main() {
  const args = process.argv.slice(2)
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null
  const sheetPath = args.includes('--sheet') ? args[args.indexOf('--sheet') + 1] : null
  mkdirSync(TRACE_DIR, { recursive: true })
  const tiles: Canvas[] = []
  for (const s of loadSamples()) {
    if (only && !only.some((o) => s.name.includes(o))) continue
    const img = decodeImage(s.file)
    const r = traceDoodleReport(img, s.spec.shape.box_2d, { keep: landmarkCentres(s.spec) })
    const cv = renderPreview(img, s.spec, r)
    writeFileSync(path.join(TRACE_DIR, `${s.name}.png`), encode(cv))
    tiles.push(cv)
    const pts = r.strokes.reduce((n, l) => n + l.length, 0)
    console.log(
      `${s.name.padEnd(22)} ${r.outline ? `outline ${String(r.outline.length).padStart(3)} pts` : 'outline  null  '}  strokes ${String(r.strokes.length).padStart(3)} (${String(pts).padStart(4)} pts)  fill ${r.fill.toFixed(2)}  solidity ${r.solidity.toFixed(2)}  ${r.ms.toFixed(1)} ms  ${r.reason}`,
    )
  }
  if (sheetPath && tiles.length) writeFileSync(sheetPath, encode(sheet(tiles, Math.min(5, tiles.length), 360)))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
