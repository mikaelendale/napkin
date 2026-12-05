// The points the traced outline must keep inside: centres of the landmarks that hold a part. Shared by the browser
// (src/lib/trace-photo.ts) and the Node scripts (scripts/read-image.ts), so both trace the same way.
import type { IntentSpec } from '../../core/schema.js'

/** Centres of the landmarks that hold a light, a button or a switch, in box space (0 to 1000, y down). */
export function partCentres(spec: IntentSpec): { x: number; y: number }[] {
  const used = new Set([...spec.lights.map((l) => l.at), ...spec.groups.flatMap((g) => (g.control_at ? [g.control_at] : []))])
  return spec.landmarks
    .filter((l) => used.has(l.id))
    .map(({ box_2d: [ymin, xmin, ymax, xmax] }) => ({ x: (xmin + xmax) / 2, y: (ymin + ymax) / 2 }))
}
