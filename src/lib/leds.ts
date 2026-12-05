// LED dot colours: the only colour in the UI besides the board itself.
import type { LedColor } from '../../core/schema.js'

export const LED_HEX: Record<LedColor, string> = {
  red: '#e5484d',
  orange: '#f76b15',
  yellow: '#ffc53d',
  green: '#8bc34a', // yellow-green, like the real 575 nm part
}
