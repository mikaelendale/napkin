// check_design: the agent calls this as a tool, and the app runs it after every design.
// Every error is one plain sentence that names the id at fault and the fix, so the agent can repair
// its draft from the messages alone. Rules: docs/PLAN.md "Validation" and "Hardware vocabulary".
import { IntentSpec, LIMITS, type Box2D, type Group } from './schema.js'

export type CheckResult = { ok: boolean; errors: string[]; warnings: string[] }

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

export function checkDesign(input: unknown): CheckResult {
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

  const spec = parsed.data
  const errors: string[] = []
  const warnings: string[] = []
  const landmarks = new Map(spec.landmarks.map((l) => [l.id, l] as const))
  const groups = new Map(spec.groups.map((g) => [g.id, g] as const))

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
    } else if (!insideShape(spec, lm.box_2d)) {
      errors.push(`Landmark "${lm.id}" has a light but sits outside the board shape. Move its box inside shape.box_2d or make the shape bigger.`)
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
    if (!insideShape(spec, ctrl.box_2d)) {
      errors.push(`Landmark "${ctrl.id}" holds the ${what} for group "${g.id}" but sits outside the board shape. Move its box inside shape.box_2d or make the shape bigger.`)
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

  // Warnings
  const lightGroups = new Set(spec.lights.map((l) => l.group))
  for (const g of spec.groups) {
    if (!lightGroups.has(g.id)) warnings.push(`Group "${g.id}" has no lights. Add lights to it or remove it.`)
    if (g.trigger === 'always') warnings.push(`Group "${g.id}" is always on, so it drains the coin cell faster than a press or switch group.`)
  }
  const badBox = (b: Box2D) => b[0] >= b[2] || b[1] >= b[3]
  if (badBox(spec.shape.box_2d)) warnings.push('The shape box is empty or upside down: ymin must be less than ymax and xmin less than xmax.')
  const used = new Set([...lightAts, ...spec.groups.flatMap((g) => (g.control_at ? [g.control_at] : []))])
  for (const l of spec.landmarks) {
    if (badBox(l.box_2d)) warnings.push(`The box for landmark "${l.id}" is empty or upside down: ymin must be less than ymax and xmin less than xmax.`)
    if (!used.has(l.id)) warnings.push(`Landmark "${l.id}" isn't used by any light or control.`)
  }

  return { ok: errors.length === 0, errors, warnings }
}
