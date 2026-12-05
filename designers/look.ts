// look_closer: the agent zooms into part of the photo (small handwriting, a value next to a resistor, a symbol it
// isn't sure of) and gets that region back as a bigger picture. Drawn with resvg: the photo inside an SVG whose
// viewBox is the region, so no image library is needed.
import type { Box2D } from '../core/schema.js'
import { svgToPng, toBase64 } from './render-png.js'

/** Zooms one design may take. */
export const MAX_LOOKS = 4
/** The zoomed picture's long side, px. */
const OUT_PX = 896

const f = (n: number) => (Math.round(n * 100) / 100).toString()

/**
 * The region of the photo in `box` (0 to 1000 on each axis, like box_2d), padded 6% and scaled so its long side is
 * OUT_PX. aspect = photo width / height. PNG base64, or undefined if it can't be drawn.
 */
export async function cropPhoto(image: string, aspect: number, box: Box2D): Promise<string | undefined> {
  const [ymin, xmin, ymax, xmax] = box.map((n) => Math.max(0, Math.min(1000, n)))
  if (!(ymax > ymin && xmax > xmin)) return undefined
  // Photo units: width 1000 * aspect, height 1000, so a square region stays square.
  const pad = 0.06 * Math.max(ymax - ymin, xmax - xmin)
  const x0 = Math.max(0, xmin - pad) * aspect
  const y0 = Math.max(0, ymin - pad)
  const w = (Math.min(1000, xmax + pad) * aspect) - x0
  const h = Math.min(1000, ymax + pad) - y0
  const scale = OUT_PX / Math.max(w, h)
  const dataUrl = image.startsWith('data:') ? image : `data:image/jpeg;base64,${image}`
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${f(w * scale)}" height="${f(h * scale)}" viewBox="${f(x0)} ${f(y0)} ${f(w)} ${f(h)}">` +
    `<image x="0" y="0" width="${f(1000 * aspect)}" height="1000" preserveAspectRatio="none" xlink:href="${dataUrl}" href="${dataUrl}"/></svg>`
  const png = await svgToPng(svg)
  return png ? toBase64(png) : undefined
}
