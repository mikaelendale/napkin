import type { Designer } from '../core/designer.js'
import { directDesigner } from './direct.js'
import { fakeDesigner } from './fake.js'
import { mastraDesigner } from './mastra.js'

export const MODEL = process.env.GEMINI_MODEL ?? 'gemini-4-hydrogen'

export function pickDesigner(): Designer {
  switch (process.env.DESIGNER ?? 'fake') {
    case 'mastra':
      return mastraDesigner
    case 'direct':
      return directDesigner
    default:
      return fakeDesigner
  }
}
