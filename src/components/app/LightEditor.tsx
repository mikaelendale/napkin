// Confirm step: change one light's colour or the group it belongs to. Local edit, no AI call.
// Shown in a popover on paper (from the photo) or above the light keys (from the device).
// Colours are round LED keys, all lit so each reads as itself; groups are aluminium keys. The chosen one is pressed and
// ringed in blue.
import { Check } from 'lucide-react'
import { COLORS, type IntentSpec, type LedColor } from '../../../core/schema.js'
import { Engraved, LedLens } from '@/components/brand/materials'
import { describeGroup, setLightColor, setLightGroup } from '@/lib/edit-spec'
import { cn } from '@/lib/utils'

type Props = { spec: IntentSpec; at: string; onEdit: (fn: (spec: IntentSpec) => IntentSpec) => void }

const NAMES: Record<LedColor, string> = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green' }

export function LightEditor({ spec, at, onEdit }: Props) {
  const light = spec.lights.find((l) => l.at === at)
  if (!light) return null
  const label = spec.landmarks.find((l) => l.id === at)?.label ?? at

  return (
    <div className="grid gap-4 text-sm">
      <p className="font-medium first-letter:uppercase">{label}</p>

      <div className="grid gap-2.5">
        <Engraved>Colour</Engraved>
        <div className="grid grid-cols-4 gap-1">
          {COLORS.map((c) => {
            const on = light.color === c
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                onClick={() => onEdit((s) => setLightColor(s, at, c))}
                className="group flex flex-col items-center gap-1.5 rounded-[8px] py-1 text-xs outline-none"
              >
                <span
                  className={cn(
                    'key-alu grid size-10 place-items-center rounded-full transition-[transform,box-shadow] duration-100 group-active:translate-y-px',
                    'group-focus-visible:ring-2 group-focus-visible:ring-blue/50 group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-popover',
                    on && 'translate-y-px ring-2 ring-blue ring-offset-2 ring-offset-popover',
                  )}
                >
                  <LedLens color={c} size={16} />
                </span>
                <span className={on ? 'font-medium text-ink' : 'text-muted-foreground'}>{NAMES[c]}</span>
              </button>
            )
          })}
        </div>
        {light.color === 'green' && (
          <p className="text-muted-foreground text-xs leading-relaxed">Green is a yellow-green part: true green needs more than a coin cell gives.</p>
        )}
      </div>

      {spec.groups.length > 1 && (
        <div className="grid gap-2.5">
          <Engraved>Lights when</Engraved>
          <div className="grid gap-1.5">
            {spec.groups.map((g) => {
              const on = light.group === g.id
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onEdit((s) => setLightGroup(s, at, g.id))}
                  className={cn(
                    'key-alu flex min-h-9 w-full items-center justify-between gap-2 rounded-[8px] px-3 py-1.5 text-left leading-snug transition-[transform,box-shadow] duration-100 outline-none',
                    'focus-visible:ring-2 focus-visible:ring-blue/50 focus-visible:ring-offset-1 focus-visible:ring-offset-popover',
                    on && 'font-medium',
                  )}
                >
                  <span className="first-letter:uppercase">{describeGroup(spec, g)}</span>
                  {on && <Check className="size-3.5 shrink-0 text-blue" />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
