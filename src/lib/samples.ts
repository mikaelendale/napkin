// The pre-shot doodles behind "Try a sample". Swap in the real marker-on-card photos when they exist.
import cat from '../../samples/test-cat.png'
import pumpkin from '../../samples/test-pumpkin.png'
import robot from '../../samples/test-robot.png'

export type Sample = { id: string; label: string; note: string; url: string }

export const SAMPLES: Sample[] = [
  { id: 'cat', label: 'Cat', note: 'eyes glow pink, press nose', url: cat },
  { id: 'robot', label: 'Robot', note: 'eyes always on, antenna on press', url: robot },
  { id: 'pumpkin', label: 'Pumpkin', note: '8 lights, blink', url: pumpkin },
]
