// Shapes of samples/scorecard/*.expected.json (the back of each card) and samples/scorecard/results.json.
// Written by scripts/scorecard.ts, read by the /scorecard page. Types only.
import type { Box2D, IntentSpec, LedColor, Trigger } from '../../core/schema.js'

export type Range = [number, number] // [min, max], inclusive

/** One place on the drawing where lights must go. */
export type ExpectedFeature = {
  id: string
  label: string // "left eye"
  box: Box2D | null // the true box on the synthetic drawing, 0 to 1000; ignored for a real photo
  count: Range // lights that must sit inside it
  color: LedColor | 'any'
  trigger: Trigger
  keywords: string[] // matched against the agent's landmark labels on a real photo
}

/** Where a button or switch must go, if the card says. */
export type ExpectedControl = {
  trigger: 'press' | 'toggle'
  label: string
  box: Box2D | null // null: anywhere
  keywords: string[]
}

export type Expected = {
  n: number
  name: string
  tests: string // what this doodle tests (the plan's table)
  card: string // what is written on the card
  back: string // the intended design, in words: the back of the card
  features: ExpectedFeature[]
  total: Range
  controls: ExpectedControl[]
  noLightIn: { label: string; box: Box2D }[] // places that must stay dark (initials)
  unsupported: { label: string; pattern: string }[] // asks that must be named in spec.unsupported (regex, case-insensitive)
  notesMention: { label: string; pattern: string }[] // notes that must be there (documented swaps and caps)
  synthetic: { image: string; sha256: string }
  placementByEye: boolean | null // a real photo's Placement, judged by eye on /scorecard
}

export type CheckName = 'intent' | 'placement' | 'honesty' | 'board'

/** pass null = not judged yet (a real photo whose placement nobody has looked at). */
export type Verdict = { pass: boolean | null; reason: string }

export type ScoreRow = {
  n: number
  name: string
  image: string // file name in samples/scorecard/
  real: boolean // a real photo (true) or the synthetic drawing (false)
  card: string
  back: string
  tests: string
  checks: Record<CheckName, Verdict>
  pass: boolean // all four passed
  spec: IntentSpec | null
  steps: string[]
  designer: string
  model: string
  at: string // ISO time of the design run
  agentMs: number
  buildMs: number
  totalMs: number
  tries: number
  board: { widthMm: number; heightMm: number } | null
  /** Board cut to the traced drawing? If not, why. Missing on rows saved before tracing. */
  cut?: { used: boolean; reason?: string } | null
  traceMs?: number
  failure: string | null
}

export type ScorecardResults = {
  at: string
  designer: string
  model: string
  passed: number
  total: number
  headline: string // "N of 10 doodles became the board I meant"
  rows: ScoreRow[]
}
