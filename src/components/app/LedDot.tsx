import type { LedColor } from '../../../core/schema.js'
import { LED_HEX } from '@/lib/leds'
import { cn } from '@/lib/utils'

export function LedDot({ color, className }: { color: LedColor; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-2.5 shrink-0 rounded-full ring-1 ring-black/10', className)}
      style={{ backgroundColor: LED_HEX[color] }}
    />
  )
}
