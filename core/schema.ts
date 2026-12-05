// IntentSpec: the only thing the agent produces and the only thing the rest of the app reads.
// Sent to Gemini as JSON Schema (z.toJSONSchema). See docs/PLAN.md, "IntentSpec and the template compiler".
import { z } from 'zod/v4'

export const COLORS = ['red', 'orange', 'yellow', 'green'] as const
export const TRIGGERS = ['always', 'press', 'toggle'] as const
export const SHAPES = ['circle', 'rounded_rect'] as const

export const LIMITS = {
  maxLights: 6,
  maxGroups: 2,
  ledTargetMa: 2,
  supplyVolts: 3.0, // CR2032
} as const

/** Gemini's native box: [ymin, xmin, ymax, xmax], each 0 to 1000. */
export const Box2D = z
  .array(z.number().min(0).max(1000))
  .length(4)
  .describe('[ymin, xmin, ymax, xmax] scaled 0 to 1000')

const Id = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/)
  .describe('snake_case id, e.g. left_eye')

export const Landmark = z.object({
  id: Id,
  label: z.string().describe('plain words, e.g. "left eye"'),
  box_2d: Box2D,
})

export const Group = z.object({
  id: Id,
  trigger: z.enum(TRIGGERS).describe('always on, press to light (button), or flip to light (slide switch)'),
  control_at: Id.optional().describe('landmark id where the button or switch goes; omit for "always"'),
})

export const Light = z.object({
  at: Id.describe('landmark id the LED sits on'),
  color: z.enum(COLORS),
  group: Id.describe('group id'),
})

export const Unsupported = z.object({
  ask: z.string().describe('what the drawing asked for, e.g. "tail wags"'),
  reason: z.string().describe('one plain sentence why Napkin can not do it'),
})

export const IntentSpec = z.object({
  theme: z.string().describe('short, e.g. "cat badge"'),
  shape: z.object({ kind: z.enum(SHAPES), box_2d: Box2D }),
  landmarks: z.array(Landmark),
  groups: z.array(Group),
  lights: z.array(Light),
  notes: z.array(z.string()).describe('plain-English notes for the user, e.g. colour swaps'),
  unsupported: z.array(Unsupported),
})

export type Box2D = z.infer<typeof Box2D>
export type Landmark = z.infer<typeof Landmark>
export type Group = z.infer<typeof Group>
export type Light = z.infer<typeof Light>
export type IntentSpec = z.infer<typeof IntentSpec>
export type LedColor = (typeof COLORS)[number]
export type Trigger = (typeof TRIGGERS)[number]

export const intentSpecJsonSchema = () => z.toJSONSchema(IntentSpec)
