// Board state, right card: the board in 3D / PCB / Schematic, with the facts as chips.
import { RotateCcw, TriangleAlert } from 'lucide-react'
import type { IntentSpec } from '../../../core/schema.js'
import { BoardView } from '@/board/BoardView'
import type { CircuitJson } from '@/board/build'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useElementSize } from '@/hooks/use-element-size'
import type { NapkinState } from '@/hooks/use-napkin'
import { LedDot } from './LedDot'

type Props = { state: NapkinState; onRebuild: () => void }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function BoardPanel({ state, onRebuild }: Props) {
  const { board, building, buildError, spec } = state
  const [areaRef, area] = useElementSize<HTMLDivElement>()

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div ref={areaRef} className="min-h-0 flex-1">
        {area.height > 0 && (
          <BoardView
            circuitJson={(board?.circuitJson as CircuitJson | undefined) ?? null}
            building={building}
            height={Math.max(200, area.height - 44)}
          />
        )}
      </div>

      {buildError ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <p className="text-sm">
            <span className="font-medium">The build failed.</span>{' '}
            <span className="text-muted-foreground break-words">{buildError}</span>
          </p>
          <Button variant="outline" size="sm" onClick={onRebuild}>
            <RotateCcw /> Try again
          </Button>
        </div>
      ) : (
        <Chips spec={spec} state={state} />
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

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <Badge variant="outline" className="gap-1.5 px-2 py-1 font-mono text-xs font-normal">
      {children}
    </Badge>
  )
}
