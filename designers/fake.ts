// DESIGNER=fake: replays fixtures/cat.json with fake steps, no AI call. For UI work.
import type { Designer, DesignEvent } from '../core/designer.js'
import { IntentSpec } from '../core/schema.js'
import cat from '../fixtures/cat.json' with { type: 'json' }

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export const fakeDesigner: Designer = {
  async *run(input): AsyncIterable<DesignEvent> {
    const t0 = Date.now()
    for (const label of ['Reading the doodle', 'Loaded reading-doodles', 'Found 3 landmarks', 'check_design: ok']) {
      await wait(400)
      yield { type: 'step', label }
    }
    const spec = IntentSpec.parse(input.current ?? cat)
    yield { type: 'done', spec, ms: Date.now() - t0 }
  },
}
