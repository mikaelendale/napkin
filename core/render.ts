// A flat top-down picture of a compiled board, as SVG: what the agent looks at between design rounds (render_board),
// and the small round-by-round previews in the app. Green board, white printed art, the lights in their colours,
// buttons and switches, the coin cell on the back as a dashed circle, and a 10 mm scale bar. Beside it, optionally,
// the photo cropped to the design with the designed edge drawn over it in blue, so the two can be compared.
// No text anywhere: the picture is turned into a PNG where there may be no fonts (designers/render-png.ts).
// Pure: strings only, no DOM.
import { partRect, type Netlist, type Part, type Point } from './compile.js'
import type { Pt } from './outline.js'
import type { LedColor } from './schema.js'

export const LED_HEX: Record<LedColor, string> = { red: '#ff3b30', orange: '#ff8a00', yellow: '#ffd21f', green: '#a6e22e' }
const BOARD = '#1f6b46'
const BOARD_EDGE = '#0f3f28'
const SILK = '#f6f6f0'
const PAPER = '#ecebe6'
const BLUE = '#078aff'
/** Length of the scale bar, mm. */
export const SCALE_BAR_MM = 10

const f = (n: number) => (Math.round(n * 10) / 10).toString()
const pathOf = (pts: { x: number; y: number }[], close: boolean) =>
  pts.length < 2 ? '' : pts.map((p, i) => `${i ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join('') + (close ? 'Z' : '')

/** The board in a size x size square at (ox, oy). Board mm have y up; the picture's y goes down. */
function boardPanel(netlist: Netlist, size: number, ox = 0, oy = 0): string {
  const { board, parts } = netlist
  const xs = board.outline.map((p) => p.x)
  const ys = board.outline.map((p) => p.y)
  const bx0 = Math.min(...xs)
  const bx1 = Math.max(...xs)
  const by0 = Math.min(...ys)
  const by1 = Math.max(...ys)
  const margin = size * 0.07
  const bar = size * 0.08 // room under the board for the scale bar
  const k = Math.min((size - 2 * margin) / (bx1 - bx0), (size - 2 * margin - bar) / (by1 - by0))
  const cx = ox + size / 2 - ((bx0 + bx1) / 2) * k
  const cy = oy + (size - bar) / 2 + ((by0 + by1) / 2) * k
  const at = (p: Point) => ({ x: cx + p.x * k, y: cy - p.y * k })
  const rect = (p: Pick<Part, 'kind' | 'x' | 'y' | 'rotation'>) => {
    const r = partRect(p)
    return { x: cx + r.x0 * k, y: cy - r.y1 * k, w: (r.x1 - r.x0) * k, h: (r.y1 - r.y0) * k }
  }
  const out: string[] = []
  out.push(`<rect x="${f(ox)}" y="${f(oy)}" width="${f(size)}" height="${f(size)}" fill="${PAPER}"/>`)
  out.push(`<path d="${pathOf(board.outline.map(at), true)}" fill="${BOARD}" stroke="${BOARD_EDGE}" stroke-width="${f(Math.max(1.2, 0.25 * k))}" stroke-linejoin="round"/>`)

  // the back: coin cell and master switch, dashed (seen through the board)
  const dash = (opacity: number) =>
    `stroke="${SILK}" stroke-opacity="${opacity}" fill="none" stroke-width="${f(Math.max(1, 0.25 * k))}" stroke-dasharray="${f(1.2 * k)} ${f(0.9 * k)}"`
  for (const p of parts.filter((q) => q.layer === 'bottom')) {
    if (p.kind === 'battery') {
      const c = at(p)
      out.push(`<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(10 * k)}" ${dash(0.6)}/>`)
      const r = rect(p)
      out.push(`<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="${f(2 * k)}" ${dash(0.3)}/>`)
    } else if (p.kind === 'slide_switch') {
      const r = rect(p)
      out.push(`<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" ${dash(0.6)}/>`)
    }
  }

  // the printed art
  const silkW = Math.max(1.4, 0.2 * k)
  for (const line of netlist.silkscreen ?? [])
    out.push(`<path d="${pathOf(line.map(at), false)}" fill="none" stroke="${SILK}" stroke-width="${f(silkW)}" stroke-linecap="round" stroke-linejoin="round"/>`)

  // the front: lights, buttons, switches
  for (const p of parts.filter((q) => q.layer === 'top')) {
    const c = at(p)
    if (p.kind === 'led') {
      const hex = LED_HEX[p.props.color as LedColor] ?? LED_HEX.red
      out.push(`<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(2.6 * k)}" fill="${hex}" fill-opacity="0.35"/>`)
      out.push(`<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(1.3 * k)}" fill="${hex}" stroke="#ffffff" stroke-opacity="0.7" stroke-width="${f(Math.max(0.8, 0.15 * k))}"/>`)
    } else if (p.kind === 'pushbutton') {
      out.push(`<rect x="${f(c.x - 2.55 * k)}" y="${f(c.y - 2.55 * k)}" width="${f(5.1 * k)}" height="${f(5.1 * k)}" rx="${f(0.4 * k)}" fill="#222224"/>`)
      out.push(`<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(1.4 * k)}" fill="#dcdcd6"/>`)
    } else if (p.kind === 'slide_switch') {
      const r = rect(p)
      out.push(`<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h * 0.7)}" rx="${f(0.4 * k)}" fill="#222224"/>`)
      out.push(`<rect x="${f(c.x - 0.8 * k)}" y="${f(r.y + r.h * 0.55)}" width="${f(1.6 * k)}" height="${f(r.h * 0.4)}" fill="#a8a8a2"/>`)
    }
  }

  // 10 mm scale bar under the board, left-aligned with it
  const barY = oy + size - margin * 0.9 - bar * 0.3
  const barX = Math.max(ox + margin * 0.5, at({ x: bx0, y: 0 }).x)
  const barW = SCALE_BAR_MM * k
  const tick = Math.max(4, bar * 0.25)
  out.push(
    `<path d="M${f(barX)} ${f(barY - tick)}V${f(barY + tick)}M${f(barX)} ${f(barY)}H${f(barX + barW)}M${f(barX + barW)} ${f(barY - tick)}V${f(barY + tick)}" stroke="#2a2a28" stroke-width="2" fill="none"/>`,
  )
  return out.join('')
}

export type PhotoPanel = {
  /** The photo as a data URL (JPEG or PNG). */
  dataUrl: string
  /** Photo width / height. */
  aspect: number
  /** The designed edge and art in photo coords (0-1000), drawn over the photo in blue. */
  edge?: Pt[]
  art?: Pt[][]
  /** The part of the photo to show, [ymin, xmin, ymax, xmax]; defaults to the edge's box plus a margin. */
  crop?: number[]
}

/** The photo cropped to the design, in a size x size square at (ox, oy), with the designed edge in blue. */
function photoPanel(photo: PhotoPanel, size: number, ox: number): string {
  const a = photo.aspect
  let [ymin, xmin, ymax, xmax] = photo.crop ?? [0, 0, 1000, 1000]
  if (!photo.crop && photo.edge?.length) {
    ymin = Math.min(...photo.edge.map((p) => p.y))
    ymax = Math.max(...photo.edge.map((p) => p.y))
    xmin = Math.min(...photo.edge.map((p) => p.x))
    xmax = Math.max(...photo.edge.map((p) => p.x))
  }
  // square space (x times aspect), a 12% margin, made square
  let x0 = xmin * a
  let x1 = xmax * a
  let y0 = ymin
  let y1 = ymax
  const side = Math.max(x1 - x0, y1 - y0) * 1.24
  const mx = (x0 + x1) / 2
  const my = (y0 + y1) / 2
  x0 = mx - side / 2
  x1 = mx + side / 2
  y0 = my - side / 2
  y1 = my + side / 2
  const s = size / side
  const at = (p: Pt) => ({ x: ox + (p.x * a - x0) * s, y: (p.y - y0) * s })
  const out: string[] = [`<rect x="${f(ox)}" y="0" width="${f(size)}" height="${f(size)}" fill="#ffffff"/>`]
  out.push(`<svg x="${f(ox)}" y="0" width="${f(size)}" height="${f(size)}" viewBox="${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)}" preserveAspectRatio="none">`)
  out.push(`<image href="${photo.dataUrl}" x="0" y="0" width="${f(1000 * a)}" height="1000" preserveAspectRatio="none"/>`)
  out.push(`</svg>`)
  if (photo.edge?.length) out.push(`<path d="${pathOf(photo.edge.map(at), true)}" fill="${BLUE}" fill-opacity="0.06" stroke="${BLUE}" stroke-width="2.5" stroke-linejoin="round"/>`)
  for (const line of photo.art ?? []) out.push(`<path d="${pathOf(line.map(at), false)}" fill="none" stroke="${BLUE}" stroke-opacity="0.75" stroke-width="1.6" stroke-linecap="round"/>`)
  return out.join('')
}

/** The board alone, size x size px. */
export function boardSvg(netlist: Netlist, size = 320): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${boardPanel(netlist, size)}</svg>`
}

/** The photo with the designed edge (left) and the board (right), each size x size px, with a gap between. */
export function roundSvg(netlist: Netlist, photo: PhotoPanel | undefined, size = 448): string {
  if (!photo) return boardSvg(netlist, size)
  const gap = Math.round(size * 0.03)
  const w = 2 * size + gap
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${size}" viewBox="0 0 ${w} ${size}"><rect width="${w}" height="${size}" fill="#ffffff"/>${photoPanel(photo, size, 0)}${boardPanel(netlist, size, size + gap, 0)}</svg>`
}
