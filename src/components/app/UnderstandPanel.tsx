// Understand state, right card: the live trace, then the plan in words, the lights to confirm, and "Build it".
import { useMemo } from 'react'
import { ArrowRight, TriangleAlert } from 'lucide-react'
import { checkDesign } from '../../../core/check.js'
import type { IntentSpec } from '../../../core/schema.js'
import { Button } from '@/components/ui/button'
import type { NapkinState } from '@/hooks/use-napkin'
import { AgentTrace } from './AgentTrace'
import { ErrorNote } from './ErrorNote'
import { LightsList } from './LightsList'
import { SummaryBlock } from './SummaryBlock'

type Props = {
  state: NapkinState
  onBuild: () => void
  onRetry: () => void
  onUpload: () => void
  editingFromList?: string
  onEditingChange: (at: string | undefined) => void
  onEdit: (fn: (spec: IntentSpec) => IntentSpec) => void
}

export function UnderstandPanel({ state, onBuild, onRetry, onUpload, editingFromList, onEditingChange, onEdit }: Props) {
  const { steps, thinking, spec, agentError, agentMs } = state
  const check = useMemo(() => (spec ? checkDesign(spec) : undefined), [spec])

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {(thinking || steps.length > 0) && (
        <AgentTrace steps={steps} thinking={thinking} className={spec || agentError ? 'max-h-40 shrink-0' : 'flex-1'} />
      )}

      {agentError && <ErrorNote error={agentError} onAction={onRetry} onUpload={onUpload} />}

      {spec && (
        <>
          <div className="border-t" />
          <div className="min-h-0 flex-1 space-y-4 overflow-auto pr-1">
            <SummaryBlock spec={spec} />
            {spec.lights.length > 0 && (
              <LightsList spec={spec} openFor={editingFromList} onOpenChange={onEditingChange} onEdit={onEdit} />
            )}
            {check && !check.ok && (
              <div role="alert" className="animate-in fade-in space-y-1.5 rounded-lg border p-3 duration-300">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <TriangleAlert className="size-4" /> Fix this before building
                </p>
                <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-xs">
                  {check.errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground font-mono text-xs">
              {agentMs !== undefined && `Read in ${(agentMs / 1000).toFixed(1)} s`}
            </span>
            <Button size="lg" onClick={onBuild} disabled={!check?.ok} autoFocus>
              Build it <ArrowRight />
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
