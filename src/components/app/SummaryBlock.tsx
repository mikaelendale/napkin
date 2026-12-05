// The plan in plain English, plus the agent's notes and what it couldn't do.
// onScreen: white headline on the black screen, everything else dim. Default: the same on paper, in ink.
// typing: the headline types in once (about a character a frame), then the details appear under it.
import type { IntentSpec } from '../../../core/schema.js'
import { summarize } from '../../../core/summary.js'
import { Engraved, LedLens } from '@/components/brand/materials'
import { Typed } from '@/components/brand/understand-console'
import { useTypewriter } from '@/components/brand/understand-console-lib'
import { cn } from '@/lib/utils'

type Props = { spec: IntentSpec; className?: string; compact?: boolean; onScreen?: boolean; typing?: boolean }

export function SummaryBlock({ spec, className, compact, onScreen, typing = false }: Props) {
  const s = summarize(spec)
  const shown = useTypewriter(s.headline, typing)
  const typed = shown >= s.headline.length
  const dim = onScreen ? 'text-screen-dim' : 'text-muted-foreground'
  return (
    <div className={cn('animate-in fade-in grid gap-3 duration-200 motion-reduce:animate-none', className)}>
      {spec.lights.length > 0 && (
        <span className="flex gap-1.5" aria-hidden>
          {spec.lights.map((l, i) => (
            <LedLens key={i} color={l.color} size={compact ? 10 : 12} />
          ))}
        </span>
      )}
      <p
        className={cn(
          'font-medium text-balance',
          compact ? 'text-sm leading-snug' : 'text-[22px] leading-[1.15] tracking-[-0.02em] md:text-[26px]',
          onScreen ? 'text-screen-fg' : 'text-ink',
        )}
      >
        <Typed text={s.headline} shown={shown} />
      </p>
      {typed && (s.lines.length > 0 || s.notes.length > 0) && (
        <div className={cn('animate-in fade-in grid max-w-[60ch] gap-1.5 duration-200 motion-reduce:animate-none', compact ? 'text-xs' : 'text-sm', dim)}>
          {s.lines.map((l, i) => (
            <p key={`l${i}`}>{l}</p>
          ))}
          {s.notes.map((n, i) => (
            <p key={`n${i}`}>{n}</p>
          ))}
        </div>
      )}
      {typed && s.unsupported.length > 0 && (
        <ul className={cn('animate-in fade-in grid max-w-[60ch] gap-1.5 duration-200 motion-reduce:animate-none', compact ? 'text-xs' : 'text-sm')}>
          {s.unsupported.map((u, i) => (
            <li key={i} className="flex items-baseline gap-2.5">
              <Engraved onScreen={onScreen} className={cn('shrink-0', !onScreen && 'text-ink/60')}>
                Can't do
              </Engraved>
              <span className={onScreen ? 'text-screen-fg/85' : 'text-ink/85'}>{u}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
