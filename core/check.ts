// check_design: the agent calls this as a tool, and the app runs it after every design.
// Every error is one plain sentence that names the id at fault and the fix, so the agent can repair
// its draft from the messages alone. Rules: docs/PLAN.md "Validation" and "Hardware vocabulary".
import { designedBoard } from './compile.js'
import { insidePolygon, narrowestNeck, type Pt } from './outline.js'
import { designedArtLines, designedShape, invalidArt } from './shape.js'
import { uprightSpec } from './tilt.js'
import { IntentSpec, LIMITS, type Box2D, type Group } from './schema.js'

export type CheckResult = { ok: boolean; errors: string[]; warnings: string[] }

/** imageAspect: the photo's width / height, so the designed edge is drawn in the photo's true proportions. */
export type CheckOptions = { imageAspect?: number }

/** Designed edges: a part narrower than this (mm, on the 50 mm board) that splits the board in two is an error. */
export const MIN_NECK_MM = 12
/** A design part with less than this share inside the finished edge was lost (cut off, or not touching the rest). */
const PART_KEPT = 0.5

/** Coin-cell budget with every light on: LIMITS.maxLights x LIMITS.ledTargetMa (12 mA). */
export const BUDGET_MA = LIMITS.maxLights * LIMITS.ledTargetMa

/** Current drawn with every light on, in mA. */
export function currentMa(spec: Pick<IntentSpec, 'lights'>): number {
  return spec.lights.length * LIMITS.ledTargetMa
}

/** Centre of a [ymin, xmin, ymax, xmax] box, in the same 0 to 1000 space. */
export function boxCenter(box: Box2D): { x: number; y: number } {
  const [ymin, xmin, ymax, xmax] = box
  return { x: (xmin + xmax) / 2, y: (ymin + ymax) / 2 }
}

/** Whether a box's centre lies inside the board shape: the inscribed ellipse for a circle, the box for a rounded_rect. */
export function insideShape(spec: Pick<IntentSpec, 'shape'>, box: Box2D): boolean {
  const { x, y } = boxCenter(box)
  const [ymin, xmin, ymax, xmax] = spec.shape.box_2d
  if (spec.shape.kind === 'rounded_rect') return y >= ymin && y <= ymax && x >= xmin && x <= xmax
  const c = boxCenter(spec.shape.box_2d)
  const rx = (xmax - xmin) / 2
  const ry = (ymax - ymin) / 2
  if (rx <= 0 || ry <= 0) return false
  return ((x - c.x) / rx) ** 2 + ((y - c.y) / ry) ** 2 <= 1
}

/** Overlap area as a share of the smaller box (0 to 1). Empty boxes overlap nothing. */
export function overlapRatio(a: Box2D, b: Box2D): number {
  const area = (r: Box2D) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1])
  const smaller = Math.min(area(a), area(b))
  if (smaller <= 0) return 0
  const h = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
  const w = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
  return h > 0 && w > 0 ? (h * w) / smaller : 0
}

const MAX_CONTROL_OVERLAP = 0.3

const controlName = (g: Group) => (g.trigger === 'toggle' ? 'switch' : 'button')

function pathText(path: readonly PropertyKey[]): string {
  return path.reduce<string>((s, p) => (typeof p === 'number' ? `${s}[${p}]` : s ? `${s}.${String(p)}` : String(p)), '')
}

function countBy<T>(items: T[], key: (t: T) => string): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of items) m.set(key(t), (m.get(key(t)) ?? 0) + 1)
  return m
}

export function checkDesign(input: unknown, opts: CheckOptions = {}): CheckResult {
  const parsed = IntentSpec.safeParse(input)
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => {
      const where = pathText(i.path)
      return where
        ? `Field "${where}" is invalid: ${i.message}. Fix it to match the IntentSpec schema.`
        : `The design is invalid: ${i.message}. Fix it to match the IntentSpec schema.`
    })
    return { ok: false, errors, warnings: [] }
  }

  // A design drawn upright over a turned drawing is checked in its upright frame (core/tilt.ts).
  const spec = uprightSpec(parsed.data, opts.imageAspect ?? 1)
  const errors: string[] = []
  const warnings: string[] = []
  // A real circuit (a drawn schematic) was built and checked by build_circuit; the light-up rules don't apply.
  if (spec.circuit) {
    if (!/<board[\s>]/.test(spec.circuit.code)) errors.push('circuit.code has no <board>. Build it with build_circuit.')
    if (spec.lights.length || spec.groups.length) errors.push('A circuit has no lights or groups of its own: leave lights and groups empty.')
    return { ok: errors.length === 0, errors, warnings }
  }
  const landmarks = new Map(spec.landmarks.map((l) => [l.id, l] as const))
  const groups = new Map(spec.groups.map((g) => [g.id, g] as const))
  // With a designed edge, "on the board" means inside it; otherwise inside the plan's shape.
  const curve = designedShape(spec.design, opts.imageAspect ?? 1)?.photo ?? null
  const onBoard = (box: Box2D) => (curve ? insidePolygon(boxCenter(box), curve) : insideShape(spec, box))
  const offBoard = curve ? 'sits outside the designed board' : 'sits outside the board shape'
  const moveIn = curve ? 'Move its box onto the product, or grow the design parts to take it in.' : 'Move its box inside shape.box_2d or make the shape bigger.'

  // Limits
  if (spec.lights.length > LIMITS.maxLights) {
    const extra = spec.lights.length - LIMITS.maxLights
    errors.push(
      `There are ${spec.lights.length} lights, but a coin cell runs at most ${LIMITS.maxLights}. Remove ${extra} light${extra > 1 ? 's' : ''} and add a note saying which were dropped.`,
    )
  }
  if (spec.groups.length > LIMITS.maxGroups) {
    errors.push(
      `There are ${spec.groups.length} groups, but the most is ${LIMITS.maxGroups}. Merge groups so there are at most ${LIMITS.maxGroups}, and add a note.`,
    )
  }
  const ma = currentMa(spec)
  if (ma > BUDGET_MA) {
    errors.push(`The lights draw ${ma} mA with everything on, over the ${BUDGET_MA} mA coin-cell budget. Remove lights until it's ${BUDGET_MA} mA or less.`)
  }

  // Unique ids
  for (const [id, n] of countBy(spec.landmarks, (l) => l.id)) {
    if (n > 1) errors.push(`Landmark id "${id}" is used ${n} times. Give each landmark its own id.`)
  }
  for (const [id, n] of countBy(spec.groups, (g) => g.id)) {
    if (n > 1) errors.push(`Group id "${id}" is used ${n} times. Give each group its own id.`)
  }

  // Lights
  for (const light of spec.lights) {
    if (!groups.has(light.group)) {
      errors.push(`Light at "${light.at}" belongs to group "${light.group}", which doesn't exist. Add the group or put the light in an existing group.`)
    }
    const lm = landmarks.get(light.at)
    if (!lm) {
      errors.push(`Light at "${light.at}" points to landmark "${light.at}", which doesn't exist. Add the landmark or move the light.`)
    } else if (!onBoard(lm.box_2d)) {
      errors.push(`Landmark "${lm.id}" has a light but ${offBoard}. ${moveIn}`)
    }
  }
  for (const [at, n] of countBy(spec.lights, (l) => l.at)) {
    if (n > 1) errors.push(`${n} lights sit on landmark "${at}". Use one light per landmark, or add a separate landmark for each light.`)
  }

  // Groups and their controls
  const lightAts = new Set(spec.lights.map((l) => l.at))
  const controlOwners = new Map<string, string[]>()
  for (const g of spec.groups) {
    if (g.trigger === 'always') {
      if (g.control_at !== undefined) {
        errors.push(`Group "${g.id}" is always on, so it can't have a control. Remove its control_at, or change its trigger to "press" or "toggle".`)
      }
      continue
    }
    const what = controlName(g)
    if (g.control_at === undefined) {
      errors.push(`Group "${g.id}" is "${g.trigger}" but has no control_at. Set control_at to the landmark where its ${what} goes.`)
      continue
    }
    controlOwners.set(g.control_at, [...(controlOwners.get(g.control_at) ?? []), g.id])
    const ctrl = landmarks.get(g.control_at)
    if (!ctrl) {
      errors.push(`Group "${g.id}" puts its ${what} on landmark "${g.control_at}", which doesn't exist. Add the landmark or pick an existing one.`)
      continue
    }
    if (!onBoard(ctrl.box_2d)) {
      errors.push(`Landmark "${ctrl.id}" holds the ${what} for group "${g.id}" but ${offBoard}. ${moveIn}`)
    }
    if (lightAts.has(ctrl.id)) {
      errors.push(`The ${what} for group "${g.id}" sits on landmark "${ctrl.id}", which also has a light. Put the ${what} on a landmark without a light.`)
      continue
    }
    for (const light of spec.lights) {
      const lm = landmarks.get(light.at)
      if (lm && overlapRatio(ctrl.box_2d, lm.box_2d) > MAX_CONTROL_OVERLAP) {
        errors.push(`The ${what} for group "${g.id}" at "${ctrl.id}" covers the light at "${lm.id}". Move the ${what} to a landmark that doesn't overlap a light.`)
      }
    }
  }
  for (const [lm, owners] of controlOwners) {
    if (owners.length > 1) {
      const who = owners.map((o) => `"${o}"`).join(' and ')
      errors.push(`Groups ${who} ${owners.length === 2 ? 'both' : 'all'} put their control on "${lm}". Give each group its own control landmark.`)
    }
  }

  // The drawn battery: the coin cell goes on the back behind it
  if (spec.power_at !== undefined) {
    const at = spec.power_at
    const lm = landmarks.get(at)
    if (!lm) {
      errors.push(`power_at points to landmark "${at}", which doesn't exist. Add a landmark on the drawn battery or remove power_at.`)
    } else {
      if (!onBoard(lm.box_2d)) {
        errors.push(`Landmark "${at}" marks the battery but ${offBoard}. ${curve ? 'Point power_at at a battery on the product' : 'Move its box inside shape.box_2d'}, or remove power_at.`)
      }
      if (lightAts.has(at)) {
        errors.push(`Landmark "${at}" marks the battery but also has a light. Give the light its own landmark.`)
      }
      for (const g of spec.groups) {
        if (g.control_at === at) {
          errors.push(`Landmark "${at}" marks the battery but also holds the ${controlName(g)} for group "${g.id}". Give the battery and the ${controlName(g)} their own landmarks.`)
        }
      }
    }
  }

  // The designed board: its edge and its art
  if (spec.design) designErrors(spec, curve, opts, errors, warnings)

  // Warnings
  const lightGroups = new Set(spec.lights.map((l) => l.group))
  for (const g of spec.groups) {
    if (!lightGroups.has(g.id)) warnings.push(`Group "${g.id}" has no lights. Add lights to it or remove it.`)
    if (g.trigger === 'always') warnings.push(`Group "${g.id}" is always on, so it drains the coin cell faster than a press or switch group.`)
  }
  const badBox = (b: Box2D) => b[0] >= b[2] || b[1] >= b[3]
  if (badBox(spec.shape.box_2d)) warnings.push('The shape box is empty or upside down: ymin must be less than ymax and xmin less than xmax.')
  const used = new Set([
    ...lightAts,
    ...spec.groups.flatMap((g) => (g.control_at ? [g.control_at] : [])),
    ...(spec.power_at ? [spec.power_at] : []),
  ])
  for (const l of spec.landmarks) {
    if (badBox(l.box_2d)) warnings.push(`The box for landmark "${l.id}" is empty or upside down: ymin must be less than ymax and xmin less than xmax.`)
    if (!used.has(l.id)) warnings.push(`Landmark "${l.id}" isn't used by any light, control or battery.`)
  }

  return { ok: errors.length === 0, errors, warnings }
}

/** "[y, x]" of a photo point, as the agent writes them. */
const at = (p: Pt) => `[${Math.round(p.y)}, ${Math.round(p.x)}]`

/** The designed board: every part drawn and joined, no thin necks, room for the parts, art on the board. */
function designErrors(spec: IntentSpec, curve: Pt[] | null, opts: CheckOptions, errors: string[], warnings: string[]) {
  const design = spec.design!
  const shape = designedShape(design, opts.imageAspect ?? 1)
  for (const bad of shape?.invalid ?? []) errors.push(`design.parts[${bad.index}] (${design.parts[bad.index].kind}) ${bad.why}.`)
  for (const bad of invalidArt(design)) errors.push(`design.art[${bad.index}] (${design.art![bad.index].kind}) ${bad.why}.`)
  if (!shape || !curve) {
    errors.push('The design parts make no board. Give at least one ellipse or rect with a real box.')
    return
  }
  const lost = shape.partsKept.flatMap((k, i) => (k < PART_KEPT && !shape.invalid.some((b) => b.index === i) ? [i] : []))
  for (const i of lost) {
    errors.push(
      `design.parts[${i}] (${design.parts[i].kind}) is lost from the board: it doesn't overlap the main body, or it is thinner than ${(2 * shape.filletMm).toFixed(0)} mm so the rounding removes it. Overlap it with the body and make it wider.`,
    )
  }
  if (shape.pieces > 1 && !lost.length) errors.push('The design parts make separate pieces. Overlap every part with the main body so the board is one piece.')
  const board = designedBoard(spec, opts.imageAspect ?? 1)
  if (!board) return
  const neck = narrowestNeck(board.mm, MIN_NECK_MM)
  if (neck) {
    errors.push(
      `The board is only ${neck.width.toFixed(0)} mm wide between ${at(board.photo[neck.i])} and ${at(board.photo[neck.j])}. Keep it at least ${MIN_NECK_MM} mm wide there: widen the part or overlap the parts more.`,
    )
  }
  if (!board.fits) {
    errors.push(
      `The coin cell holder (32 x 22 mm) and the parts don't fit on the board (${board.why?.toLowerCase() ?? 'no room'}). Give the product a bigger, rounder main body.`,
    )
  }
  designedArtLines(design, opts.imageAspect ?? 1).forEach((line, i) => {
    const out = line.filter((p) => !insidePolygon(p, curve)).length
    if (out > 0.2 * line.length) warnings.push(`Art line ${i + 1} runs off the board, so that part of it isn't printed. Keep the art inside the edge.`)
  })
}
