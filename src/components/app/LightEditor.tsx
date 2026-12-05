// Confirm step: change one light's colour or the group it belongs to. Local edit, no AI call.
import { Check } from 'lucide-react'
import { COLORS, type IntentSpec, type LedColor } from '../../../core/schema.js'
import { describeGroup, setLightColor, setLightGroup } from '@/lib/edit-spec'
import { cn } from '@/lib/utils'
import { LedDot } from './LedDot'

type Props = { spec: IntentSpec; at: string; onEdit: (fn: (spec: IntentSpec) => IntentSpec) => void }

const NAMES: Record<LedColor, string> = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green' }

export function LightEditor({ spec, at, onEdit }: Props) {
  const light = spec.lights.find((l) => l.at === at)
  if (!light) return null
  const label = spec.landmarks.find((l) => l.id === at)?.label ?? at

  return (
    <div className="space-y-3 text-sm">
      <p className="font-medium first-letter:uppercase">{label}</p>

      <div className="space-y-1.5">
        <p className="text-muted-foreground text-xs">Colour</p>
        <div className="grid grid-cols-4 gap-1.5">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={light.color === c}
              onClick={() => onEdit((s) => setLightColor(s, at, c))}
              className={cn(
                'hover:bg-muted focus-visible:ring-ring/50 flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs transition-colors outline-none focus-visible:ring-[3px]',
                light.color === c ? 'border-foreground' : 'border-border',
              )}
            >
              <LedDot color={c} className="size-3" />
              {NAMES[c]}
            </button>
          ))}
        </div>
        {light.color === 'green' && (
          <p className="text-muted-foreground text-xs">Green is a yellow-green part: true green needs more than a coin cell gives.</p>
        )}
      </div>

      {spec.groups.length > 1 && (
        <div className="space-y-1.5">
          <p className="text-muted-foreground text-xs">Lights when</p>
          <div className="space-y-1">
            {spec.groups.map((g) => {
              const on = light.group === g.id
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onEdit((s) => setLightGroup(s, at, g.id))}
                  className={cn(
                    'hover:bg-muted focus-visible:ring-ring/50 flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left transition-colors outline-none focus-visible:ring-[3px]',
                    on ? 'border-foreground' : 'border-border',
                  )}
                >
                  <span className="first-letter:uppercase">{describeGroup(spec, g)}</span>
                  {on && <Check className="size-3.5 shrink-0" />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
