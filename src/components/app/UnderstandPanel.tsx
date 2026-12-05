// Understand step, right side: the Napkin device (docs/DESIGN.md "Screen").
// The screen is a live console that reads top to bottom: the work log with the agent's thinking typing out where it
// happened (folded to one line once it answers), then the plan landing row by row. The plan in words, typed in, is
// pinned to the foot of the screen and the log scrolls above it. A dot-matrix timer runs in the header.
// Under the screen, on the aluminium: one round key per light (press to change it) and Build it.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, TriangleAlert } from 'lucide-react'
import { checkDesign } from '../../../core/check.js'
import type { DraftSpec } from '../../../core/designer.js'
import type { IntentSpec } from '../../../core/schema.js'
import { Mascot } from '@/components/brand/Mascot'
import { Device, Readout, Screen } from '@/components/brand/materials'
import { PlanForming, WorkLog } from '@/components/brand/understand-console'
import { draftRows, planBeats, useReveal } from '@/components/brand/understand-console-lib'
import { Button } from '@/components/ui/button'
import type { NapkinState } from '@/hooks/use-napkin'
import { cn } from '@/lib/utils'
import { ErrorNote } from './ErrorNote'
import { LightsList } from './LightsList'
import { DesignRounds } from './DesignRounds'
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
  const { steps, thinking, spec, agentError, agentMs, note, draft, agentStartedAt, clockSpeed } = state
  const thought = state.thought ?? { text: '' }
  const tools = state.tools ?? []
  const rounds = state.rounds ?? []
  // A round is being drawn while render_board runs: show its empty tile so the wait has a place.
  const drawingRound = thinking && tools.some((t) => (t.name === 'render_board' || t.name === 'build_circuit') && t.running) ? rounds.length + 1 : undefined
  const speed = clockSpeed ?? 1
  // Against the photo's own proportions, as the server checks it: a design drawn on a wide photo is wider than it looks
  // in 0 to 1000 coordinates.
  const aspect = state.photo?.width && state.photo.height ? state.photo.width / state.photo.height : undefined
  const check = useMemo(() => (spec ? checkDesign(spec, { imageAspect: aspect }) : undefined), [spec, aspect])
  const hasThought = Boolean(thought.text.trim())
  const heard = steps.length > 0 || tools.length > 0 || hasThought || Boolean(draft)
  // The agent's own clock: time since it started, at the replay's speed when a saved run plays back.
  const clock = useElapsed(thinking, agentStartedAt, speed)
  const shownMs = thinking ? (clock ?? 0) : (agentMs ?? (heard ? clock : undefined))
  const ready = Boolean(spec) && !thinking

  // The plan in the log: the draft while the agent writes it, then the finished plan. It lands a row at a time.
  const plan: DraftSpec | undefined = thinking ? draft : spec
  const planRows = useMemo(() => (plan ? draftRows(plan) : []), [plan])
  const { shown, settled } = useReveal(planBeats(planRows), thinking, agentStartedAt)

  // The plan's headline types in when it arrives live (not when the panel opens on a finished plan, nor after edits).
  const [wasThinking, setWasThinking] = useState(thinking)
  const [typeHeadline, setTypeHeadline] = useState(false)
  if (wasThinking !== thinking) {
    setWasThinking(thinking)
    setTypeHeadline(wasThinking && !thinking)
  }

  // Put the keyboard on Build it once the plan is ready (without scrolling the page on phones).
  const buildRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (ready && check?.ok) buildRef.current?.focus({ preventScroll: true })
  }, [ready, check?.ok])

  const thinkingNow = thinking && hasThought && thought.endedAt === undefined
  const runningTool = tools.some((t) => t.running)
  // Say what is happening, and only that: no made-up progress in the quiet stretches.
  const status = !thinking
    ? spec
      ? 'Read your drawing'
      : agentError
        ? "Couldn't read your drawing"
        : 'Waiting for a photo'
    : thinkingNow
      ? 'Thinking'
      : draft
        ? 'Writing the plan'
        : 'Reading your drawing'
  // The quiet stretches (the photo on its way, the model looking before it says anything): a still-working row.
  const waiting = thinking && !thinkingNow && !runningTool && !draft ? (heard ? 'Looking at the drawing' : 'Sending the photo') : undefined
  const hasLog = heard || Boolean(waiting)
  const summary = spec && !thinking && settled

  return (
    <Device className="flex min-h-[560px] flex-col gap-3 md:min-h-0">
      <Screen className="flex min-h-0 flex-1 flex-col gap-3 p-5 md:p-7 md:pb-6">
        <div className="flex shrink-0 items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <Mascot size={30} mood={thinking ? 'reading' : spec ? 'done' : 'idle'} />
            <div className="min-w-0">
              <p className="text-[15px] leading-tight" aria-live="polite">
                {status}
              </p>
              {note && <p className="animate-in fade-in mt-0.5 truncate text-xs text-screen-dim duration-300">{note}</p>}
            </div>
          </div>
          {shownMs !== undefined && (
            <Readout value={(shownMs / 1000).toFixed(1)} unit="s" label="Reading time" size="md" className="shrink-0 items-end" />
          )}
        </div>

        <Console>
          {hasLog && <WorkLog steps={steps} tools={tools} thought={thought} live={thinking} speed={speed} startedAt={agentStartedAt} waiting={waiting} />}

          {(rounds.length > 0 || drawingRound) && <DesignRounds rounds={rounds} drawing={drawingRound} />}

          {plan && <PlanForming plan={plan} shown={shown} live={thinking} />}

          {agentError && (
            <ErrorNote
              error={agentError}
              onAction={onRetry}
              onUpload={onUpload}
              onScreen
              // With nothing else on screen the failure sits in the middle; else below the log.
              className={hasLog ? 'border-t border-white/10 pt-5' : 'my-auto'}
            />
          )}
        </Console>

        {/* The answer, pinned to the foot of the screen; the log scrolls above it. */}
        {summary && (
          <div className="grid shrink-0 gap-4 border-t border-white/10 pt-5">
            <SummaryBlock spec={spec} onScreen typing={typeHeadline} />
            {check && !check.ok && (
              <div role="alert" className="animate-in fade-in grid gap-1.5 duration-200">
                <p className="flex items-center gap-2 text-sm font-medium text-screen-fg">
                  <TriangleAlert className="size-4 shrink-0" /> Fix this before building
                </p>
                <ul className="list-disc space-y-1 pl-6 text-xs text-screen-dim">
                  {check.errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Screen>

      {!agentError && (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-4 px-1.5 pt-1.5 pb-1">
          {spec && spec.lights.length > 0 ? (
            <LightsList spec={spec} openFor={editingFromList} onOpenChange={onEditingChange} onEdit={onEdit} />
          ) : (
            <span />
          )}
          <Button ref={buildRef} size="lg" className="ml-auto px-7" onClick={onBuild} disabled={!ready || !check?.ok}>
            Build it <ArrowRight />
          </Button>
        </div>
      )}
    </Device>
  )
}

const atBottom = (b: HTMLElement) => b.scrollTop + b.clientHeight >= b.scrollHeight - 24

/**
 * The screen's scrolling column. It stays pinned to the newest line as the agent writes, unless you scroll up to read;
 * scrolling back to the bottom pins it again. Older lines fade at the top edge.
 */
function Console({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  useEffect(() => {
    const box = boxRef.current
    const inner = innerRef.current
    if (!box || !inner) return
    const ro = new ResizeObserver(() => {
      if (pinned.current) box.scrollTop = box.scrollHeight
    })
    ro.observe(inner)
    ro.observe(box) // the box shrinks when the answer pins under it
    return () => ro.disconnect()
  }, [])
  return (
    <div
      ref={boxRef}
      // Only your own scrolling lets go of the bottom: a scroll the layout causes (a row folding, the answer pinning
      // under the log) must not, or the log would stop following. Reaching the bottom again holds it there.
      onScroll={(e) => {
        if (atBottom(e.currentTarget)) pinned.current = true
      }}
      onWheel={(e) => {
        if (e.deltaY < 0) pinned.current = false
      }}
      onTouchStart={() => (pinned.current = false)}
      onTouchEnd={(e) => {
        const b = e.currentTarget
        requestAnimationFrame(() => (pinned.current = atBottom(b)))
      }}
      className={cn(
        '-mx-1 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        '[mask-image:linear-gradient(to_bottom,transparent,black_14px,black_calc(100%-6px),transparent)]',
      )}
    >
      <div ref={innerRef} className="flex min-h-full flex-col gap-5 pt-3.5 pb-1.5">
        {children}
      </div>
    </div>
  )
}

/**
 * The agent's clock while it works, ticking every 100 ms: time since it started, times the replay's speed (a saved run
 * plays back faster, and its clock reads the run's own times). Undefined before it starts.
 */
function useElapsed(running: boolean, startedAt: number | undefined, speed: number): number | undefined {
  const [t, setT] = useState<{ startedAt?: number; ms: number }>({ ms: 0 })
  useEffect(() => {
    if (!running || startedAt === undefined) return
    const tick = () => setT({ startedAt, ms: Math.max(0, performance.now() - startedAt) * speed })
    const frame = requestAnimationFrame(tick)
    const timer = window.setInterval(tick, 100)
    return () => {
      cancelAnimationFrame(frame)
      window.clearInterval(timer)
    }
  }, [running, startedAt, speed])
  return startedAt !== undefined && t.startedAt === startedAt ? t.ms : undefined
}
