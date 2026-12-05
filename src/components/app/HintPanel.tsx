// Draw state, right card: how to draw one, and what Napkin can make.
import { COLORS } from '../../../core/schema.js'
import { Badge } from '@/components/ui/badge'
import { LedDot } from './LedDot'

const EXAMPLES = ['eyes glow red', 'press the nose', 'flip to light the heart']

export function HintPanel() {
  return (
    <div className="flex h-full flex-col gap-8">
      <div className="flex flex-1 flex-col justify-center space-y-5 pb-8">
        <p className="max-w-[22ch] text-4xl leading-tight font-medium">Draw a shape. Write what should light up and how. Use thick marker.</p>
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((e) => (
            <Badge key={e} variant="outline" className="px-2.5 py-1 font-mono text-sm font-normal">
              {e}
            </Badge>
          ))}
        </div>
      </div>

      <div className="space-y-3 border-t pt-6">
        <p className="text-muted-foreground text-sm">What you get: a real badge you can order</p>
        <ul className="space-y-2.5 text-sm">
          <li className="flex items-center gap-2.5">
            <span className="flex gap-1">
              {COLORS.map((c) => (
                <LedDot key={c} color={c} />
              ))}
            </span>
            Up to 6 lights in red, orange, yellow or green
          </li>
          <li>Always on, press to light, or flip to light</li>
          <li>A coin cell and an on/off switch on the back</li>
        </ul>
      </div>
    </div>
  )
}
