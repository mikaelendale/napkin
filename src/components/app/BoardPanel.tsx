// Board step, right side: the studio (docs/DESIGN.md). The 3D board stands on the grey sweep; the view switch and
// the two look switches sit along the top; a device strip is docked at the bottom with the facts on its screen
// (time, lights, current, size), the plan in a sentence, the chat behind "Show chat", and under the screen the
// "Change it" box, the mic, and the one blue key: Download files.
// While the board builds, the studio draws it as a live hairline figure and the screen is the builder's console
// (stages, the code rolling past, a timer), then the 3D board takes over and the readouts count up once.
// During a change the old board stays on screen, dimmed, and the screen shows the chat with the agent's work on the
// newest turn (ChatThread), then the build. The chat is saved with the session, so it is all still there on reload.
// "Cut to drawing" and "Print drawing" rebuild the same plan without an AI call.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, TriangleAlert } from 'lucide-react'
import { compile } from '../../../core/compile.js'
import type { IntentSpec } from '../../../core/schema.js'
import { summarize } from '../../../core/summary.js'
import { BoardView } from '@/board/BoardView'
import type { CircuitJson } from '@/board/build'
import { BuildConsole } from '@/components/brand/board-console'
import { BoardFigureView } from '@/components/brand/board-figure'
import { parseBoardCode } from '@/components/brand/board-geometry'
import { entryFor, useArrival, useBuildTimeline, useClock, usePacedStage } from '@/components/brand/board-hooks'
import { BoardSwitch } from '@/components/brand/board-switch'
import { Mascot } from '@/components/brand/Mascot'
import { Device, Engraved, LedLens, Readout, Screen, Studio } from '@/components/brand/materials'
import type { BuildEntry, Look, NapkinState } from '@/hooks/use-napkin'
import { cn } from '@/lib/utils'
import { ChangeIt } from './ChangeIt'
import { ChatThread } from './ChatThread'
import { DownloadButton } from './DownloadButton'
import { ErrorNote } from './ErrorNote'

type Props = {
  state: NapkinState
  /** Doodle to board (or the last change's own time) in ms; undefined while a change runs. */
  totalMs?: number
  onRebuild: () => void
  onChange: (text: string) => void
  onLook: (change: Partial<Look>) => void
}

/** "cat badge" -> "napkin-cat-badge" */
const fileStem = (theme?: string) =>
  ['napkin', ...(theme ?? 'badge').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)].join('-').slice(0, 60)

type Timeline = ReturnType<typeof useBuildTimeline>

export function BoardPanel({ state, totalMs, onRebuild, onChange, onLook }: Props) {
  const { board, building, buildError, spec, change, changeError, look, restyling, photo } = state
  const changing = Boolean(change) || Boolean(restyling)
  const rebuilding = Boolean(board) && (changing || building)
  // Only when the cut was asked for: the board fell back to the plan's shape, and says why.
  const cutNote = board?.look?.cutToDrawing && board.cut && !board.cut.used ? board.cut.reason : undefined
  const noBoard = !board || board.circuitJson.length === 0

  // The code being built: the builder's own, else the finished board's, else the plan compiled here (plain shape).
  const fallbackCode = useMemo(() => {
    if (state.buildCode || board?.code || !spec || !building) return undefined
    try {
      return compile(spec, { imageAspect: photo ? photo.width / photo.height : 1 }).code
    } catch {
      return undefined
    }
  }, [state.buildCode, board?.code, spec, building, photo])
  const code = state.buildCode ?? (building && !board ? fallbackCode : (board?.code ?? fallbackCode))
  const figure = useMemo(() => parseBoardCode(code, spec), [code, spec])
  const counts = { lines: code?.split('\n').length, parts: figure?.parts.length, wires: code?.match(/<trace /g)?.length }

  const live = building || Boolean(restyling) || change !== undefined
  const clock = useClock(live)
  const tl = useBuildTimeline(state, counts, clock)
  const now = clock.now

  // The first build is drawn as a figure, paced so each stage finishes drawing; the 3D board waits for its last
  // stage ("hold"), then takes over. Once the build is over the figure heads for its finished pose.
  const drawing = building && !board && !buildError && Boolean(figure)
  const paced = usePacedStage(board && !building ? 'done' : tl.stage, drawing ? (state.buildStartedAt ?? clock.start) : undefined)
  const hold = paced.running && Boolean(board) && !building
  const busy = building || changing || hold

  const row = paced.running ? (entryFor(tl.entries, paced.stage) ?? tl.current) : tl.current
  const readout = row && (
    <>
      {row.label}
      {!row.done && row.detail && ` · ${row.detail}`} · {(tl.elapsed / 1000).toFixed(1)} s
    </>
  )

  return (
    <Studio className="flex min-h-0 flex-col max-md:min-h-[560px]">
      <BoardView
        circuitJson={hold ? null : ((board?.circuitJson as CircuitJson | undefined) ?? null)}
        building={(building || hold) && !buildError}
        dimmed={rebuilding}
        className="h-[360px] shrink-0 md:h-auto md:min-h-[120px] md:flex-1"
        buildFigure={figure && <BoardFigureView figure={figure} stage={paced.stage} hint="Building your board" readout={readout} />}
        loadingFigure={figure && <BoardFigureView figure={figure} stage="done" still hint="Opening the 3D view" />}
        aside={
          board &&
          !hold &&
          // A drawn circuit is built as drawn: no outline to cut to, no drawing to print.
          !spec?.circuit && (
            <div className="flex flex-col items-end gap-1">
              <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
                <BoardSwitch
                  label="Cut to drawing"
                  on={look.cutToDrawing}
                  disabled={busy}
                  onChange={(on) => onLook({ cutToDrawing: on })}
                />
                <BoardSwitch
                  label="Print drawing"
                  on={look.printDrawing}
                  disabled={busy}
                  onChange={(on) => onLook({ printDrawing: on })}
                />
              </div>
              {cutNote && <p className="animate-in fade-in max-w-[40ch] text-right text-xs text-ink/60 duration-300">{cutNote}</p>}
            </div>
          )
        }
      >
        {rebuilding && (
          <span
            role="status"
            className="key-alu animate-in fade-in absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium duration-300"
          >
            <span className="size-1.5 animate-pulse rounded-full bg-blue" />
            {change?.phase === 'agent' ? 'Reading your change' : 'Rebuilding the board'}
          </span>
        )}
        {buildError && (
          <div className="absolute inset-0 grid place-items-center p-6">
            <ErrorNote error={buildError} onAction={onRebuild} className="mat-sheet max-w-sm border-0 p-5" />
          </div>
        )}
      </BoardView>

      <Device className="m-3 mt-1 flex shrink-0 flex-col gap-2.5 rounded-[18px] p-2.5 md:m-4 md:mt-1">
        <BoardScreen state={state} spec={spec} totalMs={totalMs} tl={tl} code={code} now={now} hold={hold} />
        <div className="flex flex-col gap-2 px-0.5 sm:flex-row sm:items-start">
          <ChangeIt
            className="flex-1"
            busy={Boolean(change)}
            phase={change?.phase}
            pending={change?.text}
            error={changeError}
            onSubmit={onChange}
            disabled={building || hold || Boolean(restyling) || noBoard || Boolean(buildError)}
          />
          <DownloadButton
            className="max-sm:w-full"
            circuitJson={board?.circuitJson ?? []}
            code={board?.code ?? ''}
            name={fileStem(spec?.theme)}
            disabled={busy || noBoard}
          />
        </div>
      </Device>
    </Studio>
  )
}

type ScreenProps = { state: NapkinState; spec?: IntentSpec; totalMs?: number; tl: Timeline; code?: string; now: number; hold: boolean }

/** The device's screen: the builder's console while it works, then the facts, the plan and the steps on demand. */
function BoardScreen({ state, spec, totalMs, tl, code, now, hold }: ScreenProps) {
  const { board, change } = state
  const agentAtWork = change?.phase === 'agent'
  const working = tl.live || agentAtWork || hold

  return (
    <Screen className="flex flex-col gap-4 rounded-[9px] px-5 pt-5 pb-4">
      {working ? (
        <WorkView state={state} tl={tl} code={code} now={now} />
      ) : (
        <DoneView state={state} spec={spec} totalMs={totalMs} key={board ? 'board' : 'none'} />
      )}
    </Screen>
  )
}

/** While the builder (or a change's agent) works: a live timer beside the console. */
function WorkView({ state, tl, code, now }: { state: NapkinState; tl: Timeline; code?: string; now: number }) {
  const { change } = state
  const agentAtWork = change?.phase === 'agent'
  const agentMs = agentAtWork && state.agentStartedAt !== undefined ? Math.max(0, now - state.agentStartedAt) : undefined
  const ms = agentAtWork ? agentMs : tl.elapsed
  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(8.5rem,auto)_1fr]">
      <div className="flex items-start gap-3 sm:flex-col">
        <Readout
          value={ms !== undefined ? (ms / 1000).toFixed(1) : '--.-'}
          unit="s"
          label={agentAtWork ? 'Reading your change' : change ? 'Rebuilding' : 'Building'}
          className="max-sm:[&_.font-dots]:text-[34px]"
        />
        <Mascot size={26} mood="reading" className="max-sm:ml-auto sm:mt-1" />
      </div>
      {/* A fixed height, newest rows at the bottom like a terminal, so the studio above never jumps while it builds. */}
      <div className="flex h-[132px] min-w-0 flex-col justify-end overflow-hidden">
        {agentAtWork ? (
          // The conversation, pinned to its newest turn: your change, then the agent's thinking and work as they stream.
          <ChatThread state={state} className="h-full" />
        ) : (
          <BuildConsole
            entries={tl.entries}
            code={code}
            live={tl.live}
            roll={tl.live && (tl.stage === 'code' || tl.stage === 'parts')}
          />
        )}
      </div>
    </div>
  )
}

/** Built: readouts count up once, the plan in a sentence, "Built in N s", and the chat behind a key. */
function DoneView({ state, spec, totalMs }: { state: NapkinState; spec?: IntentSpec; totalMs?: number }) {
  const { board, lastChange, note, buildLog, chat } = state
  // Behind a key: open, the drawer takes room from the 3D board (at 1280x720 it would shrink it to a thumbnail).
  const [showSteps, setShowSteps] = useState(false)
  // The chat is last in the drawer: open it at the bottom, on the newest turn.
  const drawerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = drawerRef.current
    if (showSteps && box) box.scrollTop = box.scrollHeight
  }, [showSteps, chat.length])
  const p = useArrival(board)
  const summary = spec ? summarize(spec) : undefined
  const stats = board?.stats
  const errors = board?.errors ?? []
  const circuit = spec?.circuit
  // The group sentences (the last line is the coin-cell line); a circuit's one line is its parts list.
  const details = summary ? (circuit ? summary.lines : summary.lines.slice(0, -1)) : []
  const log: BuildEntry[] = board?.log ?? buildLog
  const quiet = [...(summary?.notes ?? []), ...(summary?.unsupported ?? [])]
  if (board && board.tries > 1) quiet.push('Scaled up so the parts fit.')
  if (note) quiet.push(note)

  const count = (v: number) => Math.round(v * p)
  return (
    <>
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 max-sm:[&_.font-dots]:text-[34px] sm:flex sm:items-end sm:justify-between">
        <Readout
          value={totalMs !== undefined ? ((totalMs * p) / 1000).toFixed(1) : '--.-'}
          unit="s"
          label={lastChange ? 'Changed in' : 'Doodle to board'}
        />
        {circuit ? (
          <Readout value={count(circuit.parts.length)} label={circuit.parts.length === 1 ? 'Part' : 'Parts'} />
        ) : (
          <>
            <Readout value={stats ? count(stats.leds) : '-'} label={stats?.leds === 1 ? 'Light' : 'Lights'} />
            <Readout value={stats ? count(stats.currentMa) : '-'} unit="mA" label="Current" />
          </>
        )}
        <Readout
          value={stats ? `${count(stats.widthMm)}×${count(stats.heightMm)}` : '--×--'}
          unit="mm"
          label="Board size"
        />
        {errors.length > 0 && <Readout value={errors.length} label={errors.length === 1 ? 'Error' : 'Errors'} />}
      </div>

      {summary && (
        <div className="flex items-start gap-x-4 gap-y-3 border-t border-white/10 pt-3.5 max-sm:flex-col">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex items-start gap-2.5 text-sm leading-snug font-medium">
              <span className="mt-[3px] flex shrink-0 gap-1">
                {spec!.lights.map((l, i) => (
                  <LedLens key={i} color={l.color} size={11} />
                ))}
              </span>
              <span className="min-w-0">{summary.headline}</span>
            </p>
            {quiet.map((n, i) => (
              <p key={i} className="line-clamp-2 text-xs leading-snug text-screen-dim">
                {n}
              </p>
            ))}
            {board && (
              <p className="flex items-center gap-1.5 font-mono text-[11.5px] text-screen-dim">
                <Check className="size-3" /> Built in {(board.ms / 1000).toFixed(1)} s
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowSteps((v) => !v)}
            aria-expanded={showSteps}
            className="key-ink flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-blue/70"
          >
            {showSteps ? 'Hide chat' : 'Show chat'}
            <ChevronDown className={cn('size-3.5 transition-transform duration-200', showSteps && 'rotate-180')} />
          </button>
        </div>
      )}

      {showSteps && (
        <div
          ref={drawerRef}
          className="animate-in fade-in slide-in-from-top-1 grid max-h-[min(11rem,24svh)] gap-3 overflow-y-auto border-t border-white/10 pt-3 duration-300 [scrollbar-width:thin]"
        >
          {details.length > 0 && (
            <ul className="space-y-0.5 text-xs text-screen-fg/85">
              {details.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
          {log.length > 0 && (
            <div className="grid gap-1.5">
              <Engraved onScreen>Building the board</Engraved>
              <BuildConsole entries={log.map((e) => ({ ...e, done: true }))} live={false} />
            </div>
          )}
          {errors.length > 0 && (
            <ul className="space-y-1 text-xs text-screen-dim">
              {errors.map((e, i) => (
                <li key={i} className="flex gap-1.5">
                  <TriangleAlert className="mt-px size-3.5 shrink-0" />
                  <span className="break-words">{e}</span>
                </li>
              ))}
            </ul>
          )}
          {chat.length > 0 && (
            <div className="grid gap-2.5 border-t border-white/10 pt-3">
              <Engraved onScreen>Chat</Engraved>
              <ChatThread state={state} />
            </div>
          )}
        </div>
      )}
      {!summary && <Engraved onScreen>Waiting for the plan</Engraved>}
    </>
  )
}
