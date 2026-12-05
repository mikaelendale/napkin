// Node's version of src/lib/trace-photo.ts: decode a PNG or JPEG into RGBA pixels for core/trace.ts, the way the
// browser does: at most 1280 px on the long side (area-averaged), with white under transparent pixels.
import { readFileSync } from 'node:fs'
import jpeg from 'jpeg-js'
import { PNG } from 'pngjs'
import type { IntentSpec } from '../core/schema.js'
import type { RGBAImage } from '../core/trace.js'
import { partCentres } from '../src/lib/part-centres.js'

const MAX_SIDE = 1280

type Pt = { x: number; y: number }
export type Drawing = { outline: Pt[] | null; strokes: Pt[][] }

export function readImage(file: string): RGBAImage {
  const bytes = readFileSync(file)
  let img: RGBAImage
  if (bytes.readUInt32BE(0) === 0x89504e47) {
    const png = PNG.sync.read(bytes)
    img = { width: png.width, height: png.height, data: png.data }
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const jpg = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 })
    img = { width: jpg.width, height: jpg.height, data: jpg.data }
  } else {
    throw new Error(`${file}: not a PNG or JPEG`)
  }
  return onWhite(shrink(img))
}

/** Area-average down to MAX_SIDE on the long side (no-op when already small enough). */
function shrink(img: RGBAImage): RGBAImage {
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height))
  if (k === 1) return img
  const width = Math.max(1, Math.round(img.width * k))
  const height = Math.max(1, Math.round(img.height * k))
  const sum = new Float64Array(width * height * 4)
  const count = new Float64Array(width * height)
  const { data } = img
  for (let y = 0; y < img.height; y++) {
    const ty = Math.min(height - 1, Math.floor((y * height) / img.height))
    for (let x = 0; x < img.width; x++) {
      const tx = Math.min(width - 1, Math.floor((x * width) / img.width))
      const t = ty * width + tx
      const s = (y * img.width + x) * 4
      sum[t * 4] += data[s]
      sum[t * 4 + 1] += data[s + 1]
      sum[t * 4 + 2] += data[s + 2]
      sum[t * 4 + 3] += data[s + 3]
      count[t]++
    }
  }
  const out = new Uint8ClampedArray(width * height * 4)
  for (let t = 0; t < width * height; t++) for (let c = 0; c < 4; c++) out[t * 4 + c] = sum[t * 4 + c] / count[t]
  return { width, height, data: out }
}

/** Composite over white, alpha to 255 (what the browser canvas gives after fillRect('#fff') + drawImage). */
function onWhite(img: RGBAImage): RGBAImage {
  const data = new Uint8ClampedArray(img.data)
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255
    if (a === 1) continue
    data[i] = data[i] * a + 255 * (1 - a)
    data[i + 1] = data[i + 1] * a + 255 * (1 - a)
    data[i + 2] = data[i + 2] * a + 255 * (1 - a)
    data[i + 3] = 255
  }
  return { ...img, data }
}

/** Decode and trace a photo file inside the agent's shape box, as the browser does. Undefined (and a warning) if tracing throws. */
export async function traceFile(file: string, spec: IntentSpec): Promise<{ drawing?: Drawing; decodeMs: number; traceMs: number }> {
  const { traceDoodle } = await import('../core/trace.js')
  const t0 = performance.now()
  const img = readImage(file)
  const t1 = performance.now()
  try {
    const { outline, strokes } = traceDoodle(img, spec.shape.box_2d, { keep: partCentres(spec) })
    return { drawing: { outline, strokes }, decodeMs: Math.round(t1 - t0), traceMs: Math.round(performance.now() - t1) }
  } catch (err) {
    console.warn(`  trace failed for ${file}: ${err instanceof Error ? err.message : err}`)
    return { decodeMs: Math.round(t1 - t0), traceMs: Math.round(performance.now() - t1) }
  }
}
