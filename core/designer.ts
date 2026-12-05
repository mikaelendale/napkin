// The swap point. Everything outside designers/ sees only this.
import type { IntentSpec } from './schema.js'

export type DesignInput = {
  image?: string // data URL (image/jpeg or image/png), resized in the browser to <= 1280 px
  text?: string // a note, or a typed / spoken change
  current?: IntentSpec // present when changing an existing design
}

export type DesignEvent =
  | { type: 'step'; label: string } // "Loaded reading-doodles", "check_design: 1 error"
  | { type: 'done'; spec: IntentSpec; ms: number }
  | { type: 'error'; message: string }

export interface Designer {
  run(input: DesignInput): AsyncIterable<DesignEvent>
}
