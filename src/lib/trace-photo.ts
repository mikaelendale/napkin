// The doodle's own lines, for the board: the photo is decoded once (canvas, at most 1280 px on the long side) and
// kept; once the agent has fitted its shape box, core/trace.ts traces the drawing inside it. The result cuts the
// board to the drawing's outline and goes on the silkscreen. Cached per photo, so the toggles and "Change it" reuse it.
import type { IntentSpec } from '../../core/schema.js'
import { traceDoodle, type RGBAImage } from '../../core/trace.js'
import { partCentres } from './part-centres'
import type { Photo } from './photo'

type Pt = { x: number; y: number }
/** What the compiler takes (CompileOptions.drawing), and what saved runs keep. */
export type Drawing = { outline: Pt[] | null; strokes: Pt[][] }

const MAX_SIDE = 1280
const KEEP = 4 // photos kept decoded (a sample, an upload, a replay...)
const pixels = new Map<string, Promise<RGBAImage>>() // key: the photo's src

/** The photo's pixels, decoded once. Starts the decode if it isn't running yet. */
export function photoPixels(photo: Pick<Photo, 'src'>): Promise<RGBAImage> {
  let p = pixels.get(photo.src)
  if (!p) {
    p = decode(photo.src)
    p.catch(() => pixels.delete(photo.src))
    pixels.set(photo.src, p)
    while (pixels.size > KEEP) pixels.delete(pixels.keys().next().value!)
  }
  return p
}

async function decode(src: string): Promise<RGBAImage> {
  const img = new Image()
  img.src = src
  await img.decode()
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const width = Math.max(1, Math.round(img.naturalWidth * k))
  const height = Math.max(1, Math.round(img.naturalHeight * k))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('No 2D canvas in this browser.')
  // White under transparent pixels, so a PNG doodle on a clear background reads as ink on paper.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(img, 0, 0, width, height)
  return { width, height, data: ctx.getImageData(0, 0, width, height).data }
}

/** Trace the doodle inside the agent's shape box. Also recorded as the performance measure "napkin:trace". */
export async function traceDrawing(photo: Pick<Photo, 'src'>, spec: IntentSpec): Promise<Drawing> {
  const t0 = performance.now()
  const img = await photoPixels(photo)
  const t1 = performance.now()
  const { outline, strokes } = traceDoodle(img, spec.shape.box_2d, { keep: partCentres(spec) })
  const t2 = performance.now()
  performance.measure('napkin:decode-wait', { start: t0, end: t1 })
  performance.measure('napkin:trace', { start: t1, end: t2 })
  return { outline, strokes }
}
