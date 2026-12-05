// Understand state, right card: the live trace, then the plan in words and "Build it".
import { ArrowRight, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { NapkinState } from '@/hooks/use-napkin'
import { AgentTrace } from './AgentTrace'
import { SummaryBlock } from './SummaryBlock'

type Props = { state: NapkinState; onBuild: () => void; onRetry: () => void }

export function UnderstandPanel({ state, onBuild, onRetry }: Props) {
  const { steps, thinking, spec, agentError, agentMs } = state
  return (
    <div className="flex h-full min-h-0 flex-col gap-5">
      <AgentTrace steps={steps} thinking={thinking} className={spec ? 'max-h-48 shrink-0' : 'flex-1'} />

      {agentError && (
        <div className="animate-in fade-in space-y-3 rounded-lg border p-4 duration-300">
          <p className="text-sm font-medium">The agent couldn't finish this one.</p>
          <p className="text-muted-foreground text-sm break-words">{agentError}</p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RotateCcw /> Try again
          </Button>
        </div>
      )}

      {spec && (
        <>
          <div className="border-t" />
          <SummaryBlock spec={spec} className="min-h-0 flex-1 overflow-auto" />
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground font-mono text-xs">
              {agentMs !== undefined && `Read in ${(agentMs / 1000).toFixed(1)} s`}
            </span>
            <Button size="lg" onClick={onBuild} autoFocus>
              Build it <ArrowRight />
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
