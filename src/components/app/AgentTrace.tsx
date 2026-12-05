// The agent's steps as they stream in: where the judges watch Gemini think.
// On the screen (onScreen): mono lines with a time column, the newest line bright, older lines dim, and while the
// agent works a "Thinking" line with a blinking caret, so the motion says what it is. On paper: the same in ink.
// Scrolls inside its own box (never the page) and keeps the newest line in view.
import { useEffect, useRef } from 'react'
import type { Step } from '@/hooks/use-napkin'
import { cn } from '@/lib/utils'

type Props = { steps: Step[]; thinking: boolean; className?: string; dense?: boolean; onScreen?: boolean }

export function AgentTrace({ steps, thinking, className, dense, onScreen }: Props) {
  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = boxRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [steps.length, thinking])

  const tone = onScreen
    ? { bright: 'text-screen-fg', dim: 'text-screen-dim', time: 'text-screen-dim/70' }
    : { bright: 'text-ink', dim: 'text-muted-foreground', time: 'text-muted-foreground/70' }
  const last = steps.length - 1

  return (
    <div
      ref={boxRef}
      className={cn(
        'min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        // Older lines fade out at the top edge once the list scrolls (the padding keeps the first line clear of it).
        dense ? '[mask-image:linear-gradient(to_bottom,transparent,black_4px)]' : '[mask-image:linear-gradient(to_bottom,transparent,black_12px)]',
        className,
      )}
    >
      <ol className={cn('grid font-mono', dense ? 'gap-1 pt-1 text-xs' : 'gap-2 pt-3 text-[13px] leading-snug')} aria-live="polite">
        {steps.map((s, i) => (
          <li key={i} className="animate-in fade-in slide-in-from-bottom-1 flex gap-3 duration-300">
            <span className={cn('shrink-0 text-right tabular-nums', dense ? 'w-8' : 'w-9', tone.time)}>{(s.at / 1000).toFixed(1)}</span>
            <span className={cn('min-w-0 flex-1 break-words', i === last && !thinking ? tone.bright : tone.dim)}>{s.label}</span>
          </li>
        ))}
        {thinking && (
          <li className={cn('animate-in fade-in flex gap-3 duration-300', tone.bright)}>
            <span className={cn('shrink-0', dense ? 'w-8' : 'w-9')} />
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              {steps.length === 0 ? 'Sending the photo' : 'Thinking'}
              <span aria-hidden className="animate-caret-blink inline-block h-[1.1em] w-[0.55em] bg-blue" />
            </span>
          </li>
        )}
      </ol>
    </div>
  )
}
