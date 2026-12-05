import type { Designer } from '../core/designer.js'
import { directDesigner } from './direct.js'
import { fakeDesigner } from './fake.js'
import { mastraDesigner } from './mastra.js'

export { MODEL } from './shared.js'

export type DesignerName = 'fake' | 'mastra' | 'direct'

export function designerName(): DesignerName {
  const name = process.env.DESIGNER ?? 'fake'
  return name === 'mastra' || name === 'direct' ? name : 'fake'
}

export function pickDesigner(name: DesignerName = designerName()): Designer {
  switch (name) {
    case 'mastra':
      return mastraDesigner
    case 'direct':
      return directDesigner
    default:
      return fakeDesigner
  }
}
