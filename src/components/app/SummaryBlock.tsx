// The plan in plain English, plus the agent's notes and what it couldn't do.
import { Ban, Info } from 'lucide-react'
import type { IntentSpec } from '../../../core/schema.js'
import { summarize } from '../../../core/summary.js'
import { cn } from '@/lib/utils'
import { LedDot } from './LedDot'

export function SummaryBlock({ spec, className, compact }: { spec: IntentSpec; className?: string; compact?: boolean }) {
  const s = summarize(spec)
  return (
    <div className={cn('animate-in fade-in space-y-3 duration-500', className)}>
      <div className="flex items-start gap-3">
        <span className="mt-1.5 flex shrink-0 gap-1">
          {spec.lights.map((l, i) => (
            <LedDot key={i} color={l.color} />
          ))}
        </span>
        <p className={cn('font-medium', compact ? 'text-sm' : 'text-lg leading-snug')}>{s.headline}</p>
      </div>
      {s.lines.length > 0 && (
        <ul className="text-muted-foreground space-y-1 text-sm">
          {s.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
      {(s.notes.length > 0 || s.unsupported.length > 0) && (
        <ul className="space-y-1.5 text-sm">
          {s.notes.map((n, i) => (
            <li key={`n${i}`} className="flex gap-2">
              <Info className="text-muted-foreground mt-0.5 size-4 shrink-0" />
              <span>{n}</span>
            </li>
          ))}
          {s.unsupported.map((u, i) => (
            <li key={`u${i}`} className="flex gap-2">
              <Ban className="text-muted-foreground mt-0.5 size-4 shrink-0" />
              <span>{u}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
