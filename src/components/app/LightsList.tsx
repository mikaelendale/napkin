// The lights as round keys on the aluminium, each with its LED inside, its name, and how it lights.
// Pressing a key opens the confirm-step editor above it.
import type { IntentSpec } from '../../../core/schema.js'
import { Engraved, LedLens } from '@/components/brand/materials'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { describeGroup, lightRows } from '@/lib/edit-spec'
import { cn } from '@/lib/utils'
import { LightEditor } from './LightEditor'

type Props = {
  spec: IntentSpec
  openFor?: string // landmark id whose editor is open from this list
  onOpenChange: (at: string | undefined) => void
  onEdit: (fn: (spec: IntentSpec) => IntentSpec) => void
  className?: string
}

export function LightsList({ spec, openFor, onOpenChange, onEdit, className }: Props) {
  const groups = new Map(spec.groups.map((g) => [g.id, g]))
  const rows = lightRows(spec)
  // 5 or 6 lights: smaller keys and no trigger line (the plan above says it), so the row still fits beside Build it.
  const many = rows.length > 4

  return (
    <div className={cn('grid min-w-0 gap-3', className)}>
      <Engraved>Press a light to change its colour{spec.groups.length > 1 ? ' or when it lights' : ''}</Engraved>
      <ul className={cn('flex flex-wrap', many ? 'gap-x-1.5 gap-y-3' : 'gap-x-4 gap-y-3')}>
        {rows.map((row) => {
          const g = groups.get(row.group)
          const how = g ? describeGroup(spec, g) : row.group
          const open = openFor === row.at
          return (
            <li key={row.at}>
              <Popover open={open} onOpenChange={(o) => onOpenChange(o ? row.at : undefined)}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-pressed={open}
                    aria-label={`${row.label}, ${row.color}, ${how}. Change it`}
                    className={cn('group flex flex-col items-center gap-2 outline-none', many ? 'w-14' : 'w-[84px]')}
                  >
                    <span
                      className={cn(
                        'key-alu grid place-items-center rounded-full transition-[transform,box-shadow] duration-100 group-active:translate-y-px',
                        many ? 'size-10' : 'size-12',
                        'group-focus-visible:ring-2 group-focus-visible:ring-blue/50 group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-alu-1',
                        open && 'translate-y-px ring-2 ring-blue ring-offset-2 ring-offset-alu-1',
                      )}
                    >
                      <LedLens color={row.color} size={many ? 15 : 18} />
                    </span>
                    <span className="grid gap-1 text-center">
                      <span className="text-xs leading-tight font-medium first-letter:uppercase">{row.label}</span>
                      {!many && <Engraved className="text-[9.5px] leading-tight tracking-[0.06em]">{how}</Engraved>}
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" align="center" sideOffset={8} className="w-64 p-4">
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
