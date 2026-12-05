// The board, in the studio: the cat's saved build replayed with the app's own build figure (the outline draws, the
// parts drop in, the wires route) and its build console on the device screen, then the real board takes over.
// The build plays once when it comes on screen; "Build it again" plays it again.
import { useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { BuildConsole } from '@/components/brand/board-console'
import { BoardFigureView, type FigStage } from '@/components/brand/board-figure'
import { parseBoardCode } from '@/components/brand/board-geometry'
import { usePacedStage } from '@/components/brand/board-hooks'
import { Device, Engraved, Readout, Screen, Studio } from '@/components/brand/materials'
import { Button } from '@/components/ui/button'
import { SAMPLES } from '@/lib/samples'
import { cn } from '@/lib/utils'
import { buildAt, useInView, useRun, useRunClock } from './replay'

const FIG: Record<string, FigStage> = { code: 'code', parts: 'parts', route: 'route', retry: 'route', check: 'check', done: 'done' }
const HOLD_MS = 1200 // the finished drawing stays a moment before the 3D board takes over

export function BuildStudio({ className }: { className?: string }) {
  const cat = SAMPLES.find((s) => s.id === 'cat')
  const run = useRun('cat')
  const board = run?.board
  const [ref, seen] = useInView<HTMLDivElement>(0.35, true)
  const [round, setRound] = useState(0)
  const end = (board?.ms ?? 0) + HOLD_MS
  const ms = useRunClock(seen && Boolean(board), round, 1, end)
  const { entries, done } = buildAt(board, ms)
  const figure = useMemo(() => parseBoardCode(board?.code, run?.spec), [board?.code, run?.spec])
  const last = entries[entries.length - 1]
  const paced = usePacedStage(done ? 'done' : last ? FIG[last.id] : 'code', seen && board ? round : undefined)
  const showBoard = done && !paced.running && ms >= end
  const buildMs = Math.min(ms, board?.ms ?? 0)
  const readout = last && (
    <>
      {last.label}
      {!last.done && last.detail && ` · ${last.detail}`} · {(buildMs / 1000).toFixed(1)} s
    </>
  )
  const s = board?.stats

  return (
    <div ref={ref} className={cn('flex flex-col', className)}>
      <Studio className="flex min-h-0 flex-1 flex-col max-md:min-h-[640px]">
        <div className="relative h-[340px] shrink-0 md:h-auto md:min-h-[200px] md:flex-1">
          {figure && (
            <div className={cn('absolute inset-0 pt-4 transition-opacity duration-500', showBoard ? 'opacity-0' : 'opacity-100')} aria-hidden={showBoard}>
              <BoardFigureView figure={figure} stage={paced.stage} hint="Building your board" readout={readout} />
            </div>
          )}
          <div className={cn('absolute inset-0 grid grid-rows-[minmax(0,1fr)] place-items-center px-8 pt-10 pb-8 transition-opacity duration-500', showBoard ? 'opacity-100' : 'opacity-0')}>
            <img
              src="/hero-board.webp"
              alt="The cat drawing as a real circuit board: cut to the shape of the drawing, two red LED eyes, a button for a nose, the drawing printed on top"
              className="size-full max-w-[560px] object-contain drop-shadow-[0_28px_30px_rgb(23_23_23/0.28)]"
              loading="lazy"
            />
            <Engraved className="absolute top-5 left-5">Your board, in 3D</Engraved>
          </div>
          {cat && (
            <figure className="absolute top-4 right-4 flex items-center gap-3">
              <figcaption className="text-right text-xs leading-snug text-ink/60 max-sm:hidden">
                Made from
                <br />
                this drawing
              </figcaption>
              <img src={cat.url} alt="The cat drawing this board came from" className="mat-sheet size-16 rotate-[-3deg] p-1 mix-blend-multiply" />
            </figure>
          )}
        </div>

        <Device className="m-3 mt-0 flex flex-col gap-2.5 rounded-[18px] p-2.5 md:m-4 md:mt-0">
          <Screen className="grid grid-cols-[minmax(0,1fr)] gap-6 rounded-[9px] px-5 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:px-6">
            <BuildConsole entries={entries} code={board?.code} live={!done} className="min-h-[96px] min-w-0 grid-cols-[minmax(0,1fr)] content-start" />
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 max-sm:[&_.font-dots]:text-[32px] sm:grid-cols-4">
              <Readout value={(buildMs / 1000).toFixed(1)} unit="s" label="Build time" size="md" />
              <Readout value={done && s ? s.leds : '–'} label="Lights" size="md" />
              <Readout value={done && s ? s.currentMa : '–'} unit={done ? 'mA' : undefined} label="Current" size="md" />
              <Readout value={done && s ? `${Math.round(s.widthMm)}×${Math.round(s.heightMm)}` : '–'} unit={done ? 'mm' : undefined} label="Board size" size="md" />
            </div>
          </Screen>
          <div className="flex flex-wrap items-center justify-between gap-3 px-2 pb-0.5">
            <Engraved>Placed and routed with tscircuit · no AI in this half</Engraved>
            <Button variant="outline" onClick={() => setRound((r) => r + 1)} disabled={!board}>
              <RotateCcw /> Build it again
            </Button>
          </div>
        </Device>
      </Studio>
    </div>
  )
}
