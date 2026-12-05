// A drawing that is turned or slanted on the photo (a rocket leaning across the page) still makes an upright board.
// The agent draws the design's parts and art upright, centred where the drawing is, and says how far the drawing is
// turned (design.tilt, degrees clockwise). The board is made from the upright parts; the landmarks, which sit on
// the drawn features, are turned back into that upright frame for placing the parts; and the edge and art shown over
// the photo are turned onto the drawing. Rotation is in true proportions (x times the photo's aspect), about the
// centre of the design's parts. Pure.
import type { Pt } from './outline.js'
import type { BoardDesign, Box2D, IntentSpec } from './schema.js'

/** Tilts smaller than this, in degrees, are treated as none. */
const MIN_TILT = 1

/** The design's tilt in degrees (clockwise on the photo), or 0. */
export function tiltOf(design: Pick<BoardDesign, 'tilt'> | undefined): number {
  const t = design?.tilt
  return typeof t === 'number' && Number.isFinite(t) && Math.abs(t) >= MIN_TILT ? t : 0
}

/** The centre of the design's parts as given (their boxes and points), in photo coords 0 to 1000. */
export function designPivot(design: Pick<BoardDesign, 'parts'> | undefined): Pt | undefined {
  const xs: number[] = []
  const ys: number[] = []
  for (const part of design?.parts ?? []) {
    if (part.box?.length === 4) {
      ys.push(part.box[0], part.box[2])
      xs.push(part.box[1], part.box[3])
    }
    for (const p of part.points ?? [])
      if (p.length === 2) {
        ys.push(p[0])
        xs.push(p[1])
      }
  }
  if (!xs.length) return undefined
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
}

/** A photo point (0 to 1000, y down) turned `deg` clockwise about `pivot`, in the photo's true proportions. */
export function turn(p: Pt, deg: number, pivot: Pt, aspect: number): Pt {
  const a = (deg * Math.PI) / 180
  const dx = (p.x - pivot.x) * aspect
  const dy = p.y - pivot.y
  return { x: pivot.x + (dx * Math.cos(a) - dy * Math.sin(a)) / aspect, y: pivot.y + dx * Math.sin(a) + dy * Math.cos(a) }
}

/** Points of the upright design (its edge, its art) turned onto the drawing on the photo. Unchanged without a tilt. */
export function onPhoto(points: Pt[], design: Pick<BoardDesign, 'parts' | 'tilt'> | undefined, aspect = 1): Pt[] {
  const t = tiltOf(design)
  const pivot = t ? designPivot(design) : undefined
  return pivot ? points.map((p) => turn(p, t, pivot, aspect)) : points
}

const clamp = (v: number) => Math.min(1000, Math.max(0, v))

/** A box turned about the pivot: its centre moves, its size stays (a landmark marks a spot, not an outline). */
function turnBox(box: Box2D, deg: number, pivot: Pt, aspect: number): Box2D {
  const [ymin, xmin, ymax, xmax] = box
  const c = turn({ x: (xmin + xmax) / 2, y: (ymin + ymax) / 2 }, deg, pivot, aspect)
  const hw = (xmax - xmin) / 2
  const hh = (ymax - ymin) / 2
  return [clamp(c.y - hh), clamp(c.x - hw), clamp(c.y + hh), clamp(c.x + hw)]
}

/**
 * The spec in the design's upright frame: the landmarks and the shape box turned back by the tilt, and the tilt
 * dropped (so calling it again changes nothing). The same object when the design has no tilt.
 */
export function uprightSpec(spec: IntentSpec, aspect = 1): IntentSpec {
  const t = tiltOf(spec.design)
  const pivot = t ? designPivot(spec.design) : undefined
  if (!pivot || !spec.design) return spec
  const { tilt: _tilt, ...design } = spec.design
  return {
    ...spec,
    shape: { ...spec.shape, box_2d: turnBox(spec.shape.box_2d, -t, pivot, aspect) },
    landmarks: spec.landmarks.map((l) => ({ ...l, box_2d: turnBox(l.box_2d, -t, pivot, aspect) })),
    design,
  }
}
