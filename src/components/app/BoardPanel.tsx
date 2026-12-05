// Board state, right card: the board in 3D / PCB / Schematic, the facts as chips, Download files, and "Change it".
// During a change the old board stays on screen, dimmed, until the new one is ready.
// Two toggles, "Cut to drawing" and "Print drawing", rebuild the same plan without an AI call.
import { TriangleAlert } from 'lucide-react'
import type { IntentSpec } from '../../../core/schema.js'
import { BoardView } from '@/board/BoardView'
import type { CircuitJson } from '@/board/build'
import { Badge } from '@/components/ui/badge'
import { useElementSize } from '@/hooks/use-element-size'
import type { Look, NapkinState } from '@/hooks/use-napkin'
import { cn } from '@/lib/utils'
import { ChangeIt } from './ChangeIt'
import { DownloadButton } from './DownloadButton'
import { ErrorNote } from './ErrorNote'
import { LedDot } from './LedDot'

type Props = {
  state: NapkinState
  onRebuild: () => void
  onChange: (text: string) => void
  onLook: (change: Partial<Look>) => void
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "cat badge" -> "napkin-cat-badge" */
const fileStem = (theme?: string) =>
  ['napkin', ...(theme ?? 'badge').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)].join('-').slice(0, 60)

export function BoardPanel({ state, onRebuild, onChange, onLook }: Props) {
  const { board, building, buildError, spec, change, changeError, look, restyling } = state
  const [areaRef, area] = useElementSize<HTMLDivElement>()
  const changing = Boolean(change) || Boolean(restyling)
  // Only when the cut was asked for: the board fell back to the plan's shape, and says why.
  const cutNote = board?.look?.cutToDrawing && board.cut && !board.cut.used ? board.cut.reason : undefined

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div ref={areaRef} className="relative min-h-0 flex-1">
        {area.height > 0 && (
          <div className={cn('transition-opacity duration-500', changing && 'pointer-events-none opacity-40')}>
            <BoardView
              circuitJson={(board?.circuitJson as CircuitJson | undefined) ?? null}
              building={building}
              height={Math.max(200, area.height - 44)}
            />
          </div>
        )}
        {changing && (
          <span className="bg-background/90 text-muted-foreground animate-in fade-in absolute top-12 right-3 rounded-md border px-2 py-1 text-xs duration-300">
            Rebuilding
          </span>
        )}
      </div>

      {buildError ? (
        <ErrorNote error={buildError} onAction={onRebuild} className="p-3" />
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Chips spec={spec} state={state} />
            {board && (
              <DownloadButton
                circuitJson={board.circuitJson}
                code={board.code ?? ''}
                name={fileStem(spec?.theme)}
                disabled={building || changing || board.circuitJson.length === 0}
              />
            )}
          </div>
          {board && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Toggle
                label="Cut to drawing"
                on={look.cutToDrawing}
                disabled={building || changing}
                onChange={(on) => onLook({ cutToDrawing: on })}
              />
              <Toggle
                label="Print drawing"
                on={look.printDrawing}
                disabled={building || changing}
                onChange={(on) => onLook({ printDrawing: on })}
              />
              {cutNote && <p className="text-muted-foreground text-xs">{cutNote}</p>}
            </div>
          )}
        </div>
      )}

      {board && !buildError && (
        <ChangeIt
          busy={Boolean(change)}
          phase={change?.phase}
          pending={change?.text}
          error={changeError}
          onSubmit={onChange}
          disabled={building || Boolean(restyling)}
        />
      )}

      {board && board.errors.length > 0 && (
        <ul className="text-muted-foreground max-h-20 space-y-1 overflow-auto text-xs">
          {board.errors.map((e, i) => (
            <li key={i} className="flex gap-1.5">
              <TriangleAlert className="mt-px size-3.5 shrink-0" />
              <span className="break-words">{e}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Chips({ spec, state }: { spec?: IntentSpec; state: NapkinState }) {
  const { board, building } = state
  if (!board) {
    return (
      <p className="text-muted-foreground font-mono text-xs">{building ? 'Placing parts and routing the board…' : ''}</p>
    )
  }
  const { stats, errors, tries } = board
  return (
    <div className="animate-in fade-in flex flex-wrap items-center gap-2 duration-300">
      <Chip>
        <span className="flex gap-0.5">
          {spec?.lights.map((l, i) => (
            <LedDot key={i} color={l.color} className="size-2" />
          ))}
        </span>
        {plural(stats.leds, 'LED')}
      </Chip>
      <Chip>{plural(stats.groups, 'group')}</Chip>
      <Chip>{stats.currentMa} mA</Chip>
      <Chip>
        {Math.round(stats.widthMm)} × {Math.round(stats.heightMm)} mm
      </Chip>
      <Chip>{plural(errors.length, 'error')}</Chip>
      {tries > 1 && <Chip>Scaled up to fit</Chip>}
    </div>
  )
}

/** A small grey switch with its label. */
function Toggle({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex items-center gap-1.5 rounded-md text-xs outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
    >
      <span
        aria-hidden
        className={cn(
          'relative inline-flex h-3.5 w-6 shrink-0 rounded-full transition-colors duration-150',
          on ? 'bg-foreground' : 'bg-foreground/20',
        )}
      >
        <span
          className={cn(
            'bg-background absolute top-0.5 size-2.5 rounded-full transition-transform duration-150',
            on ? 'translate-x-3' : 'translate-x-0.5',
          )}
        />
      </span>
      {label}
    </button>
  )
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <Badge variant="outline" className="gap-1.5 px-2 py-1 font-mono text-xs font-normal">
      {children}
    </Badge>
  )
}
