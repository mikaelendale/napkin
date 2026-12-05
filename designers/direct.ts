// DESIGNER=direct: the fallback. One @google/genai structured-output call with the same instructions
// and skill text, then checkDesign in code, one retry carrying the errors. Emits the same events.
// TODO (Phase 1, if Mastra misses the 10:45 time box). Working pattern: scripts/smoke-direct.ts.
import type { Designer, DesignEvent } from '../core/designer.js'

export const directDesigner: Designer = {
  // eslint-disable-next-line require-yield
  async *run(): AsyncIterable<DesignEvent> {
    throw new Error('direct designer not written yet')
  },
}
