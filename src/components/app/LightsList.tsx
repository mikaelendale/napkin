// One row per light under the summary. Clicking a row opens the confirm-step editor.
import type { IntentSpec } from '../../../core/schema.js'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { describeGroup, lightRows } from '@/lib/edit-spec'
import { cn } from '@/lib/utils'
import { LedDot } from './LedDot'
import { LightEditor } from './LightEditor'

type Props = {
  spec: IntentSpec
  openFor?: string // landmark id whose editor is open from this list
  onOpenChange: (at: string | undefined) => void
  onEdit: (fn: (spec: IntentSpec) => IntentSpec) => void
}

export function LightsList({ spec, openFor, onOpenChange, onEdit }: Props) {
  const groups = new Map(spec.groups.map((g) => [g.id, g]))
  return (
    <div className="space-y-1.5">
      <p className="text-muted-foreground text-xs">Click a light to change its colour{spec.groups.length > 1 ? ' or when it lights' : ''}.</p>
      <ul className="divide-y rounded-lg border">
        {lightRows(spec).map((row) => {
          const g = groups.get(row.group)
          return (
            <li key={row.at}>
              <Popover open={openFor === row.at} onOpenChange={(o) => onOpenChange(o ? row.at : undefined)}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      'hover:bg-muted focus-visible:ring-ring/50 flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm transition-colors outline-none first:rounded-t-lg last:rounded-b-lg focus-visible:ring-[3px]',
                      openFor === row.at && 'bg-muted',
                    )}
                  >
                    <LedDot color={row.color} />
                    <span className="first-letter:uppercase">{row.label}</span>
                    <span className="text-muted-foreground ml-auto truncate text-xs">{g ? describeGroup(spec, g) : row.group}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent side="left" align="start" className="w-64 p-3">
                  <LightEditor spec={spec} at={row.at} onEdit={onEdit} />
                </PopoverContent>
              </Popover>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
