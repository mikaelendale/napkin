// check_design: the agent calls this as a tool, and the app runs it after every design.
// TODO (Phase 1, Agent A). Rules from docs/PLAN.md "Validation":
//  - schema (IntentSpec.safeParse)
//  - at most LIMITS.maxLights lights and LIMITS.maxGroups groups
//  - every light's group exists; every `at` / `control_at` names a landmark inside the shape
//  - press / toggle groups have a control_at; always groups don't
//  - controls don't sit on lights
//  - total current (lights x LIMITS.ledTargetMa) under the budget
import { IntentSpec } from './schema.js'

export type CheckResult = { ok: boolean; errors: string[]; warnings: string[] }

export function checkDesign(input: unknown): CheckResult {
  const parsed = IntentSpec.safeParse(input)
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`), warnings: [] }
  }
  return { ok: true, errors: [], warnings: ['rules not written yet'] }
}
