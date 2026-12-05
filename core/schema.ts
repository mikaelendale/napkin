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

/** A point on the photo: [y, x], each 0 to 1000, like box_2d. */
export const Point2D = z.array(z.number().min(0).max(1000)).length(2).describe('[y, x], 0 to 1000 like box_2d')

/**
 * The board the agent designs (core/shape.ts draws it). The edge is built from simple shapes on the photo that are
 * joined into one and rounded: a cat is a circle head and two triangle ears. The art is a few clean strokes printed
 * on the board. Flat objects (one `kind` and the fields that kind uses) keep the schema easy for Gemini.
 */
export const SHAPE_KINDS = ['ellipse', 'rect', 'polygon', 'spline'] as const
export const ShapePart = z.object({
  kind: z.enum(SHAPE_KINDS).describe('ellipse: fills box (a circle if the box is square on the photo); rect: box with corners rounded by round; polygon: straight sides through points (a triangle ear); spline: a smooth closed curve through points'),
  box: Box2D.optional().describe('ellipse and rect: [ymin, xmin, ymax, xmax]'),
  points: z.array(Point2D).max(24).optional().describe('polygon and spline: [y, x] points in order around the shape'),
  round: z.number().min(0).max(1).optional().describe('rect: 0 square corners, 1 fully round ends'),
})

export const ART_KINDS = ['circle', 'ellipse', 'arc', 'line', 'polyline', 'rect'] as const
export const ArtPart = z.object({
  kind: z.enum(ART_KINDS).describe('circle and ellipse: the outline of box; arc: part of that ellipse from `from` to `to`; line: two points; polyline: points, smooth curves them; rect: box outline with round corners'),
  box: Box2D.optional(),
  points: z.array(Point2D).max(16).optional(),
  from: z.number().optional().describe('arc start, degrees clockwise from 3 o\'clock (a smile: from 30 to 150)'),
  to: z.number().optional().describe('arc end, degrees'),
  smooth: z.boolean().optional().describe('polyline: draw a smooth curve through the points'),
  closed: z.boolean().optional().describe('polyline: join the last point to the first'),
  round: z.number().min(0).max(1).optional().describe('rect: corner rounding'),
  mirror: z.boolean().optional().describe('also draw it mirrored about mirror_x (one eye ring makes both)'),
})

export const BoardDesign = z.object({
  intent: z.string().describe('one line: the product, e.g. "cat badge: round head, two pointed ears, eyes that glow"'),
  mirror_x: z.number().min(0).max(1000).optional().describe("x of the product's vertical centre line: every part is also mirrored about it. Omit for lopsided products"),
  tilt: z
    .number()
    .min(-180)
    .max(180)
    .optional()
    .describe(
      'degrees the drawing is turned clockwise on the photo (a rocket leaning right: about 30). Then draw parts and art upright, centred where the drawing is; the board is made upright and its edge is turned onto the drawing. Omit when the drawing stands straight',
    ),
  fillet_mm: z.number().min(2.5).max(10).optional().describe('corner radius in mm after joining (default 3)'),
  parts: z.array(ShapePart).min(1).max(12).describe('the shapes that make the board edge, joined into one'),
  art: z.array(ArtPart).max(12).optional().describe('the printed line drawing: a few confident strokes'),
})

export const Unsupported = z.object({
  ask: z.string().describe('what the drawing asked for, e.g. "tail wags"'),
  reason: z.string().describe('one plain sentence why Napkin can not do it'),
})

/** One part of a real circuit, as built (read from the built circuit, not the model's word). */
export const CircuitPart = z.object({
  ref: z.string().describe('the part name in the code, e.g. R1'),
  kind: z.string().describe('plain words, e.g. "resistor"'),
  value: z.string().optional().describe('e.g. "1kΩ", "10µF", "red"'),
})

/**
 * A drawn schematic or wiring sketch, built as its real circuit: tscircuit code the agent wrote and checked with
 * build_circuit (designers/circuit.ts). When present, the app builds this code instead of the light-up template.
 */
export const CircuitSpec = z.object({
  title: z.string().describe('2 to 5 words, e.g. "LED with RC filter"'),
  summary: z.string().describe('one or two plain sentences: what the circuit does and how it is powered'),
  code: z.string().describe('the whole tscircuit module: export default () => (<board>…</board>)'),
  parts: z.array(CircuitPart).describe('the parts, as built'),
})

export const IntentSpec = z.object({
  theme: z.string().describe('short, e.g. "cat badge"'),
  shape: z.object({ kind: z.enum(SHAPES), box_2d: Box2D }),
  landmarks: z.array(Landmark),
  groups: z.array(Group),
  lights: z.array(Light),
  power_at: Id.optional().describe(
    'landmark id where the drawing shows a battery or cell; the coin cell goes on the back behind it. Omit when none is drawn',
  ),
  design: BoardDesign.optional().describe('the board you design: its edge from simple shapes, and its printed art'),
  circuit: CircuitSpec.optional().describe('set by build_circuit for a drawn schematic: never write it yourself'),
  notes: z.array(z.string()).describe('plain-English notes for the user, e.g. colour swaps'),
  unsupported: z.array(Unsupported),
})

export type Box2D = z.infer<typeof Box2D>
export type Landmark = z.infer<typeof Landmark>
export type Group = z.infer<typeof Group>
export type Light = z.infer<typeof Light>
export type ShapePart = z.infer<typeof ShapePart>
export type ArtPart = z.infer<typeof ArtPart>
export type BoardDesign = z.infer<typeof BoardDesign>
export type IntentSpec = z.infer<typeof IntentSpec>
export type CircuitSpec = z.infer<typeof CircuitSpec>
export type CircuitPart = z.infer<typeof CircuitPart>
export type LedColor = (typeof COLORS)[number]
export type Trigger = (typeof TRIGGERS)[number]

export const intentSpecJsonSchema = () => z.toJSONSchema(IntentSpec)
