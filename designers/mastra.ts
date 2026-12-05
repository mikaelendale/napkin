// DESIGNER=mastra: one Mastra Agent on google/gemini-4-hydrogen, 3 inline skills, 1 tool (check_design).
// TODO (Phase 1, Agent A, time box 10:00 to 10:45). Working pattern: scripts/smoke-mastra.ts.
// Settings from docs/PLAN.md: structuredOutput { schema: IntentSpec, jsonPromptInjection: 'auto' }, maxSteps 6,
// stream with fullStream and map tool-call / tool-result / step-finish to { type: 'step' } events.
import type { Designer, DesignEvent } from '../core/designer.js'

export const mastraDesigner: Designer = {
  // eslint-disable-next-line require-yield
  async *run(): AsyncIterable<DesignEvent> {
    throw new Error('mastra designer not written yet')
  },
}
