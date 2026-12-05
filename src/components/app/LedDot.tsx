// A small LED dot for lists and chips: the same lens look as LedLens (brand/materials), sized by className.
import type { LedColor } from '../../../core/schema.js'
import { LED_HEX } from '@/lib/leds'
import { cn } from '@/lib/utils'

export function LedDot({ color, className }: { color: LedColor; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-2.5 shrink-0 rounded-full', className)}
      style={{
        backgroundColor: LED_HEX[color],
        backgroundImage: 'radial-gradient(circle at 35% 30%, rgb(255 255 255 / .8), transparent 40%)',
        boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / .18)',
      }}
    />
  )
}
