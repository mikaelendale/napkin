// Confirm-step edits: change one light's colour or group, locally, no AI call. Pure functions.
import type { Group, IntentSpec, LedColor } from '../../core/schema.js'

export type LightRow = {
  at: string // landmark id (one light per landmark)
  label: string // landmark label, e.g. "left eye"
  color: LedColor
  group: string
}

/** One row per light, in spec order, with its landmark's label. */
export function lightRows(spec: IntentSpec): LightRow[] {
  const labels = new Map(spec.landmarks.map((l) => [l.id, l.label]))
  return spec.lights.map((l) => ({ at: l.at, label: labels.get(l.at) ?? l.at, color: l.color, group: l.group }))
}

export const GREEN_NOTE = 'Green on a coin cell is a yellow-green LED: true green needs more voltage than a coin cell gives.'
// Notes the agent writes when it swaps a colour the coin cell can't drive ("Pink needs more voltage ... so the eyes are red").
const SWAP_NOTE = /\b(pink|blue|white|purple|violet|cyan|magenta|voltage)\b/i

/**
 * Change one light's colour. A colour picked by hand replaces the agent's colour swap, so swap notes are dropped,
 * and the yellow-green note follows whether any light is still green.
 */
export function setLightColor(spec: IntentSpec, at: string, color: LedColor): IntentSpec {
  if (!spec.lights.some((l) => l.at === at)) return spec
  const lights = spec.lights.map((l) => (l.at === at ? { ...l, color } : l))
  const notes = spec.notes.filter((n) => !n.startsWith('Green on a coin cell') && !SWAP_NOTE.test(n))
  if (lights.some((l) => l.color === 'green')) notes.push(GREEN_NOTE)
  return { ...spec, lights, notes }
}

export function setLightGroup(spec: IntentSpec, at: string, group: string): IntentSpec {
  if (!spec.lights.some((l) => l.at === at) || !spec.groups.some((g) => g.id === group)) return spec
  return { ...spec, lights: spec.lights.map((l) => (l.at === at ? { ...l, group } : l)) }
}

/** How a group lights, in a few words: "always on", "press the nose", "flip the switch on the stem". */
export function describeGroup(spec: IntentSpec, group: Group): string {
  const where = spec.landmarks.find((l) => l.id === group.control_at)?.label ?? group.control_at ?? ''
  if (group.trigger === 'always') return 'always on'
  if (group.trigger === 'press') return `press the ${where}`.trim()
  return /\b(switch|lever|toggle)\b/i.test(where) ? `flip the ${where}`.trim() : `flip the switch on the ${where}`.trim()
}

/** True if the landmark holds a light (only lights open the confirm-step editor). */
export function hasLight(spec: IntentSpec, landmarkId: string): boolean {
  return spec.lights.some((l) => l.at === landmarkId)
}

/** Same design? Used to reuse a saved board when nothing was changed. */
export function sameSpec(a: IntentSpec | undefined, b: IntentSpec | undefined): boolean {
  return Boolean(a && b) && JSON.stringify(a) === JSON.stringify(b)
}
