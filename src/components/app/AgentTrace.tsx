// The agent's steps as they stream in: where the judges watch Gemini think.
import { useEffect, useRef } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { Step } from '@/hooks/use-napkin'
import { cn } from '@/lib/utils'

type Props = { steps: Step[]; thinking: boolean; className?: string; dense?: boolean }

export function AgentTrace({ steps, thinking, className, dense }: Props) {
  const endRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [steps.length, thinking])

  return (
    <ScrollArea className={cn('min-h-0', className)}>
      <ol className={cn('font-mono', dense ? 'space-y-1 text-xs' : 'space-y-2 text-sm')}>
        {steps.map((s, i) => (
          <li key={i} className="animate-in fade-in flex items-start gap-2.5 duration-300">
            <Check className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 break-words">{s.label}</span>
            <span className="text-muted-foreground shrink-0 tabular-nums">{(s.at / 1000).toFixed(1)} s</span>
          </li>
        ))}
        {thinking && (
          <li ref={endRef} className="text-muted-foreground animate-in fade-in flex items-center gap-2.5 duration-300">
            <Loader2 className="size-3.5 shrink-0 animate-spin" />
            <span>{steps.length === 0 ? 'Sending the photo' : 'Thinking'}</span>
          </li>
        )}
        {!thinking && <li ref={endRef} aria-hidden />}
      </ol>
    </ScrollArea>
  )
}
