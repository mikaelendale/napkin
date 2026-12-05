// The swap point. Everything outside designers/ sees only this.
import type { ArtPart, Group, IntentSpec, Landmark, Light, ShapePart } from './schema.js'

export type DesignInput = {
  image?: string // data URL (image/jpeg or image/png), resized in the browser to <= 1280 px
  text?: string // a note, or a typed / spoken change
  current?: IntentSpec // present when changing an existing design
}

export type DesignEvent =
  | { type: 'step'; label: string } // "Loaded reading-doodles", "check_design: 1 error"
  /** A piece of the model's thinking (Gemini thought summary), in order. Append it to the pieces before it. */
  | { type: 'thought'; text: string }
  /**
   * The work log: a tool call or skill load starting ('start') and finishing ('end', same id).
   * summary is one plain line ("Checking the plan: 2 lights, 1 group" / "Plan passes every rule").
   * detail lists what failed, one plain line each, when ok is false.
   */
  | { type: 'tool'; id: string; name: string; phase: 'start' | 'end'; summary: string; ok?: boolean; detail?: string[] }
  /** The plan so far, while the model is still writing it. Each new draft replaces the last. */
  | { type: 'draft'; spec: DraftSpec }
  /**
   * A design round's picture: the board as it would be made from the plan so far (a PNG data URL, at most 60 KB).
   * Rounds count from 1; a later round replaces the earlier as "the latest". note: the design's one-line intent
   * (round 1) or what the agent saw wrong with the round before ("ears too small").
   */
  | { type: 'preview'; round: number; image: string; note?: string }
  | { type: 'done'; spec: IntentSpec; ms: number }
  | { type: 'error'; message: string }

/** A plan that is still being written: any field may be missing, and lists hold the items finished so far. */
export type DraftSpec = {
  theme?: string
  shape?: Partial<IntentSpec['shape']>
  landmarks?: Partial<Landmark>[]
  groups?: Partial<Group>[]
  lights?: Partial<Light>[]
  notes?: string[]
  unsupported?: Partial<IntentSpec['unsupported'][number]>[]
  /** The landmark where a drawn battery is (the coin cell goes behind it), once the model has written it. */
  power_at?: string
  /** The board the model is designing: the edge parts and art parts finished so far (core/shape.ts draws them). */
  design?: { intent?: string; parts: ShapePart[]; mirror_x?: number; tilt?: number; fillet_mm?: number; art?: ArtPart[] }
}

export interface Designer {
  run(input: DesignInput): AsyncIterable<DesignEvent>
}
